import { signal } from '@angular/core';

import {
  Candidate, CsvRow, GroupOrigin, LedgerLine, MatchGroup, MatchOutcome, MatchRequest, MatchedPair, OverlayInfo, OverlayInput, ReconciliationResult,
  Side, StatementLine, ledgerSideFor,
} from '../models/match-overlay.types';
import { fromMinor, sumMinor, toMinor } from './match-overlay.money';
import { FeeFlowLike, FeeRow, feeLine, findFeePairs } from './match-overlay.fee';
import { SuggestResult, findSuggestions } from './match-overlay.suggest';

// ────────────────────────────────────────────────────────────────────
// MatchOverlay: manual match / unmatch on top of the matching engine's OUTPUT.
//
// The engine (file-reconciliation-engine.ts) is not touched. A host hands over what the engine returned plus a description of
// both sides of the match (`OverlayInput`), and gets back an ordinary `ReconciliationResult`, so everything that already reads
// the result (the tables, Create entry's "Not in books" list, Save as in-progress, the modal's apply-to-form) keeps working
// and now sees the FINAL matches:
//
//   - a manual group of 1:1, 1:n or n:1 becomes one `MatchedPair` per statement-ledger link (a 1:3 group is 3 pairs that share
//     the same statement row), which `matchedLedgerRows` de-duplicates by ledger id;
//   - manual has priority: rows a user claimed are taken OUT of the engine's input and the engine is run again for the rest;
//   - "unmatch" returns both sides to unmatched and keeps them out of auto-matching (a veto) until "Reset manual changes";
//   - the state is keyed by stable row keys, so it survives re-running the match in the same session.
//
// Sides: a statement Credit pairs with a ledger Debit, and a statement Debit with a ledger Credit. Money is integer minor units.
// ────────────────────────────────────────────────────────────────────

/** A cheap, stable fingerprint of one statement line (FNV-1a over its sorted cells). */
export function fingerprint(row: CsvRow): string {
  const text = Object.keys(row).sort().map(k => `${k}\u0001${row[k] ?? ''}`).join('\u0002');
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

/** Keys for statement rows: the fingerprint plus the occurrence number, so two identical lines never share a key. */
export function keyStatementRows(rows: readonly CsvRow[]): string[] {
  const seen = new Map<string, number>();
  return rows.map(r => {
    const fp = fingerprint(r);
    const n = (seen.get(fp) ?? 0) + 1;
    seen.set(fp, n);
    return `${fp}#${n}`;
  });
}

/** Whole days between two `yyyy-MM-dd` dates (absolute); null when either is not a date. */
export function daysBetween(a: string | null, b: string | null): number | null {
  const pa = a ? /^(\d{4})-(\d{2})-(\d{2})/.exec(a) : null;
  const pb = b ? /^(\d{4})-(\d{2})-(\d{2})/.exec(b) : null;
  if (!pa || !pb) return null;
  const da = Date.UTC(+pa[1], +pa[2] - 1, +pa[3]);
  const db = Date.UTC(+pb[1], +pb[2] - 1, +pb[3]);
  return Math.abs(Math.round((da - db) / 86400000));
}

export const groupId = (statement: readonly string[], ledger: readonly string[]): string =>
  `g:${[...statement].sort().join(',')}>${[...ledger].sort().join(',')}`;

function describe(sl: readonly StatementLine[], ll: readonly LedgerLine[], origin: GroupOrigin, matchedBy: MatchGroup['matchedBy'], unsigned: boolean, fee = 0): MatchGroup {
  const statementTotal = sumMinor(sl.map(s => s.minor));
  const ledgerTotal = sumMinor(ll.map(l => l.minor));
  return {
    id: groupId(sl.map(s => s.key), ll.map(l => l.key)),
    origin,
    shape: sl.length === 1 && ll.length === 1 ? '1:1' : sl.length === 1 ? '1:n' : 'n:1',
    statement: sl.map(s => s.key),
    ledger: ll.map(l => l.key),
    statementTotal,
    ledgerTotal,
    difference: statementTotal - ledgerTotal,
    statementSide: sl[0]?.side ?? null,
    ledgerSide: ll[0].side,
    fee,
    matchedBy,
    sideMismatch: sl.some(s => s.side !== null && ll.some(l => l.side !== ledgerSideFor(s.side as Side))),
    taggedElsewhere: ll.some(l => l.taggedElsewhere),
    unsigned,
  };
}

interface ManualGroup { statement: string[]; ledger: string[]; unsigned: boolean; suggested?: boolean }

interface State {
  scope: object | null;
  manual: ManualGroup[];
  vetoStatement: string[];
  vetoLedger: string[];
}
const NO_IDS: readonly string[] = [];
const EMPTY_STATE: State ={ scope: null, manual: [], vetoStatement: [], vetoLedger: [] };

interface Last {
  engine: ReconciliationResult;
  input: OverlayInput;
  result: ReconciliationResult;
  sKey: Map<string, StatementLine>;
  lKey: Map<string, LedgerLine>;
  sRow: Map<CsvRow, StatementLine>;
  lRow: Map<CsvRow, LedgerLine>;
  /** Rows the user unmatched: never offered as suggestion candidates. */
  vetoS: ReadonlySet<string>;
  vetoL: ReadonlySet<string>;
}

export interface MatchOverlayOptions {
  /** Called with the new final result after the user changes something (the page stores results in a signal; the modal recomputes). */
  publish?: (result: ReconciliationResult) => void;
}

export class MatchOverlay {
  private state = signal<State>(EMPTY_STATE);
  private last: Last | null = null;
  private meta = new WeakMap<MatchedPair, MatchGroup>();
  private infos = new WeakMap<ReconciliationResult, OverlayInfo>();
  private suggested = new WeakMap<ReconciliationResult, { dismissed: readonly string[]; value: SuggestResult }>();
  /** Suggestion ids the user dismissed in this session, for this file. Cleared by {@link reset}. */
  private dismissedState = signal<{ scope: object | null; ids: readonly string[] }>({ scope: null, ids: [] });

  /** The bank fee tolerance in major units (what the user types), session only. 0 = the bank-fee pass is off. */
  readonly feeTolerance = signal(0);

  /** The second Create entry flow, over fee rows: "Create fee entry" uses it. Attached by the host. */
  feeFlow: FeeFlowLike | null = null;

  constructor(private opts: MatchOverlayOptions = {}) {}

  attachFeeFlow<T extends FeeFlowLike | null>(flow: T): T {
    this.feeFlow = flow;
    return flow;
  }

  setFeeTolerance(value: unknown): void {
    const n = typeof value === 'number' ? value : parseFloat(String(value ?? ''));
    this.feeTolerance.set(Number.isFinite(n) && n > 0 ? n : 0);
    this.publish();
  }

  /** The fee groups of `result` as lines for the second Create entry flow. `prefix` starts the description ("Bank fee: "). */
  feeRows(result: ReconciliationResult | null | undefined, prefix: string): FeeRow[] {
    const out: FeeRow[] = [];
    for (const g of this.info(result)?.groups ?? []) {
      if (g.origin !== 'fee') continue;
      const s = this.statementLine(g.statement[0]);
      if (s) out.push({ groupId: g.id, line: feeLine(s, g.fee, this.afterDecimal, prefix) });
    }
    return out;
  }

  private effective(scope: object): State {
    const s = this.state();
    return s.scope === scope ? s : EMPTY_STATE;
  }

  // ─── The result ───────────────────────────────────────────────────────

  /**
   * The final result: the engine's, with the user's manual groups and unmatches applied. Pure apart from remembering what it was
   * given (the next user action recomputes from it). With nothing manual it returns the engine's own object.
   */
  apply(engine: ReconciliationResult, input: OverlayInput): ReconciliationResult {
    const sKey = new Map(input.statement.map(s => [s.key, s] as const));
    const lKey = new Map(input.ledger.map(l => [l.key, l] as const));
    const sRow = new Map(input.statement.map(s => [s.row, s] as const));
    const lRow = new Map(input.ledger.map(l => [l.row, l] as const));
    const remember = (result: ReconciliationResult, vetoS: ReadonlySet<string> = new Set(), vetoL: ReadonlySet<string> = new Set()) => {
      this.last = { engine, input, result, sKey, lKey, sRow, lRow, vetoS, vetoL };
      return result;
    };

    if (input.idle) {
      this.infos.set(engine, { idle: true, groups: [], manualGroups: 0, stale: 0, vetoed: 0, mismatched: 0, feeGroups: 0, dismissed: 0, unsigned: false });
      return remember(engine);
    }

    const st = this.effective(input.scope);
    const claimedS = new Set<string>();
    const claimedL = new Set<string>();
    const live: ManualGroup[] = [];
    let stale = 0;
    for (const g of st.manual) {
      const ok = g.statement.every(k => sKey.has(k) && !claimedS.has(k)) && g.ledger.every(k => lKey.has(k) && !claimedL.has(k));
      if (!ok) { stale++; continue; }
      live.push(g);
      g.statement.forEach(k => claimedS.add(k));
      g.ledger.forEach(k => claimedL.add(k));
    }
    const vetoS = st.vetoStatement.filter(k => sKey.has(k) && !claimedS.has(k));
    const vetoL = st.vetoLedger.filter(k => lKey.has(k) && !claimedL.has(k));
    vetoS.forEach(k => claimedS.add(k));
    vetoL.forEach(k => claimedL.add(k));

    const auto = claimedS.size || claimedL.size
      ? input.rerun(input.statement.filter(s => !claimedS.has(s.key)).map(s => s.row), input.ledger.filter(l => !claimedL.has(l.key)).map(l => l.row))
      : engine;

    // Bank fees: only rows the engine and the user's manual state left free, and only when a tolerance was set.
    const fees = findFeePairs({
      statement: input.statement, ledger: input.ledger,
      freeStatement: new Set(auto.unmatchedFile1), freeLedger: new Set(auto.unmatchedFile2),
      tolerance: toMinor(this.feeTolerance(), input.afterDecimal), windowDays: input.dateWindow ?? 0, days: daysBetween,
    });

    const matched: MatchedPair[] = [];
    for (const g of live) {
      const sl = g.statement.map(k => sKey.get(k)!);
      const ll = g.ledger.map(k => lKey.get(k)!);
      const group = describe(sl, ll, g.suggested ? 'suggestion' : 'manual', null, g.unsigned);
      for (const s of sl) for (const l of ll) {
        // The engine's `MatchedBy` has no "manual": the group meta (not this field) says where a pair came from.
        const pair: MatchedPair = { file1: s.row, file2: l.row, matchedBy: 'amount-date' };
        this.meta.set(pair, group);
        matched.push(pair);
      }
    }
    for (const p of auto.matched) {
      const s = sRow.get(p.file1);
      const l = lRow.get(p.file2);
      if (s && l) this.meta.set(p, describe([s], [l], 'engine', p.matchedBy, false));
      matched.push(p);
    }
    for (const f of fees) {
      const pair: MatchedPair = { file1: f.statement.row, file2: f.ledger.row, matchedBy: 'amount-date' };
      this.meta.set(pair, describe([f.statement], [f.ledger], 'fee', null, false, f.fee));
      matched.push(pair);
    }

    let result: ReconciliationResult;
    if (!live.length && !vetoS.length && !vetoL.length && !fees.length) {
      result = engine;                                   // nothing manual: the engine's own object, untouched
    } else {
      const used1 = new Set(matched.map(p => p.file1));
      const used2 = new Set(matched.map(p => p.file2));
      result = {
        matched,
        unmatchedFile1: input.statement.map(s => s.row).filter(r => !used1.has(r)),
        unmatchedFile2: input.ledger.map(l => l.row).filter(r => !used2.has(r)),
      };
    }

    const groups: MatchGroup[] = [];
    const seen = new Set<string>();
    for (const p of result.matched) {
      const g = this.meta.get(p);
      if (g && !seen.has(g.id)) { seen.add(g.id); groups.push(g); }
    }
    this.infos.set(result, {
      idle: false,
      groups,
      manualGroups: live.length,
      stale,
      vetoed: vetoS.length + vetoL.length,
      mismatched: groups.filter(g => g.sideMismatch).length,
      feeGroups: groups.filter(g => g.origin === 'fee').length,
      // Read here so a host that recomputes from signals (the modal) recomputes when a card is dismissed.
      dismissed: this.dismissedIds(input.scope).length,
      unsigned: input.statement.some(s => s.side === null && s.minor > 0),
    });
    return remember(result, new Set(vetoS), new Set(vetoL));
  }

  /** What the overlay did to `result` (null when the result is not one of its own). */
  info(result: ReconciliationResult | null | undefined): OverlayInfo | null {
    return result ? this.infos.get(result) ?? null : null;
  }

  groupOf(pair: MatchedPair): MatchGroup | null {
    return this.meta.get(pair) ?? null;
  }

  statementLine(key: string): StatementLine | null { return this.last?.sKey.get(key) ?? null; }
  ledgerLine(key: string): LedgerLine | null { return this.last?.lKey.get(key) ?? null; }
  statementKeyOf(row: CsvRow): string | null { return this.last?.sRow.get(row)?.key ?? null; }
  ledgerKeyOf(row: CsvRow): string | null { return this.last?.lRow.get(row)?.key ?? null; }
  get afterDecimal(): number { return this.last?.input.afterDecimal ?? 3; }

  /** Is this row currently unmatched, with a size, so a manual match can start from it? */
  canStartFrom(kind: 'statement' | 'ledger', key: string): boolean {
    const ctx = this.last;
    if (!ctx || ctx.input.idle) return false;
    if (kind === 'statement') {
      const s = ctx.sKey.get(key);
      return !!s && s.minor > 0 && ctx.result.unmatchedFile1.includes(s.row);
    }
    const l = ctx.lKey.get(key);
    return !!l && l.minor > 0 && ctx.result.unmatchedFile2.includes(l.row);
  }

  // ─── Manual match ─────────────────────────────────────────────────────

  /** Checks a request against what is on screen. Pure: nothing changes. */
  check(req: MatchRequest, origin: GroupOrigin = 'manual'): MatchOutcome {
    const ctx = this.last;
    if (!ctx || ctx.input.idle) return { ok: false, reason: 'NO_RESULT' };
    if (!req.statement.length || !req.ledger.length) return { ok: false, reason: 'EMPTY' };
    if (req.statement.length > 1 && req.ledger.length > 1) return { ok: false, reason: 'MANY_TO_MANY' };
    const sl = req.statement.map(k => ctx.sKey.get(k));
    const ll = req.ledger.map(k => ctx.lKey.get(k));
    if (sl.some(x => !x) || ll.some(x => !x) || new Set(req.statement).size !== req.statement.length || new Set(req.ledger).size !== req.ledger.length) {
      return { ok: false, reason: 'UNKNOWN_ROW' };
    }
    const s = sl as StatementLine[];
    const l = ll as LedgerLine[];
    const free1 = new Set(ctx.result.unmatchedFile1);
    const free2 = new Set(ctx.result.unmatchedFile2);
    if (s.some(x => !free1.has(x.row)) || l.some(x => !free2.has(x.row))) return { ok: false, reason: 'ALREADY_MATCHED' };
    if (s.some(x => x.minor <= 0) || l.some(x => x.minor <= 0)) return { ok: false, reason: 'ZERO_AMOUNT' };

    const sSides = new Set(s.map(x => x.side));
    if (sSides.size > 1) return { ok: false, reason: 'MIXED_STATEMENT_SIDES' };
    const lSides = new Set(l.map(x => x.side));
    if (lSides.size > 1) return { ok: false, reason: 'MIXED_LEDGER_SIDES' };

    const side = s[0].side;
    const unsigned = side === null;
    if (side !== null && l[0].side !== ledgerSideFor(side)) return { ok: false, reason: 'SIDES_DO_NOT_MIRROR' };
    if (unsigned && !req.confirmUnsigned) return { ok: false, reason: 'NEEDS_UNSIGNED_CONFIRM' };
    if (l.some(x => x.taggedElsewhere) && !req.confirmTagged) return { ok: false, reason: 'NEEDS_TAGGED_CONFIRM' };
    return { ok: true, group: describe(s, l, origin, null, unsigned) };
  }

  /** Makes the match, if it is allowed. The rows leave both unmatched lists and the host is told. */
  match(req: MatchRequest, opts: { suggested?: boolean } = {}): MatchOutcome {
    const outcome = this.check(req, opts.suggested ? 'suggestion' : 'manual');
    if (!outcome.ok || !this.last) return outcome;
    const scope = this.last.input.scope;
    const cur = this.effective(scope);
    this.state.set({
      scope,
      manual: [...cur.manual, { statement: [...req.statement], ledger: [...req.ledger], unsigned: outcome.group.unsigned, ...(opts.suggested ? { suggested: true } : {}) }],
      // A manual choice overrides an earlier "keep out of auto-matching".
      vetoStatement: cur.vetoStatement.filter(k => !req.statement.includes(k)),
      vetoLedger: cur.vetoLedger.filter(k => !req.ledger.includes(k)),
    });
    this.publish();
    return outcome;
  }

  /** Dissolves a group: both sides go back to unmatched and stay out of auto-matching until {@link reset}. */
  unmatch(id: string): boolean {
    const ctx = this.last;
    const group = this.info(ctx?.result)?.groups.find(g => g.id === id);
    if (!ctx || !group) return false;
    const cur = this.effective(ctx.input.scope);
    this.state.set({
      scope: ctx.input.scope,
      manual: cur.manual.filter(g => groupId(g.statement, g.ledger) !== id),
      vetoStatement: [...new Set([...cur.vetoStatement, ...group.statement])],
      vetoLedger: [...new Set([...cur.vetoLedger, ...group.ledger])],
    });
    this.publish();
    return true;
  }

  /** Forgets every manual match and unmatch: the engine's own result comes back. */
  reset(): void {
    const scope = this.last?.input.scope ?? null;
    this.state.set({ scope, manual: [], vetoStatement: [], vetoLedger: [] });
    this.dismissedState.set({ scope, ids: [] });
    this.publish();
  }

  // ─── Suggested groups (2D) ────────────────────────────────────────────

  private dismissedIds(scope: object | null): readonly string[] {
    const d = this.dismissedState();
    return d.scope === scope ? d.ids : NO_IDS;
  }

  /**
   * Suggested groups for `result` (the one the overlay last produced): 1:n and n:1 over the rows still unmatched. Only a SUGGESTION:
   * nothing is applied until {@link acceptSuggestion}. Empty while idle or for a result that is not the current one.
   */
  suggestions(result: ReconciliationResult | null | undefined): SuggestResult {
    const none: SuggestResult = { suggestions: [], truncated: { nodes: false, candidates: false, shown: false }, nodes: 0 };
    const ctx = this.last;
    if (!result || !ctx || ctx.result !== result || ctx.input.idle) return none;
    const dismissed = this.dismissedIds(ctx.input.scope);
    const hit = this.suggested.get(result);
    if (hit && hit.dismissed === dismissed) return hit.value;
    const freeStatement = new Set<string>();
    const freeLedger = new Set<string>();
    for (const r of result.unmatchedFile1) { const s = ctx.sRow.get(r); if (s && !ctx.vetoS.has(s.key)) freeStatement.add(s.key); }
    for (const r of result.unmatchedFile2) { const l = ctx.lRow.get(r); if (l && !ctx.vetoL.has(l.key)) freeLedger.add(l.key); }
    const value = findSuggestions({
      statement: ctx.input.statement, ledger: ctx.input.ledger, freeStatement, freeLedger,
      tolerance: toMinor(ctx.input.amountTolerance ?? 0, ctx.input.afterDecimal), windowDays: ctx.input.dateWindow ?? 0,
      dismissed: new Set(dismissed),
    });
    this.suggested.set(result, { dismissed, value });
    return value;
  }

  /** Hides a suggestion until "Reset manual changes". */
  dismissSuggestion(id: string): void {
    const ctx = this.last;
    if (!ctx) return;
    const cur = this.dismissedIds(ctx.input.scope);
    if (cur.includes(id)) return;
    this.dismissedState.set({ scope: ctx.input.scope, ids: [...cur, id] });
    this.publish();
  }

  /**
   * Turns a suggestion into a normal group through {@link match}. Refused with 'STALE' when the card is no longer among the current
   * suggestions (a row was matched meanwhile, the file or the tolerance changed).
   */
  acceptSuggestion(id: string): MatchOutcome {
    const ctx = this.last;
    const s = ctx ? this.suggestions(ctx.result).suggestions.find(x => x.id === id) : undefined;
    if (!s) return { ok: false, reason: 'STALE' };
    return this.match({ statement: [...s.statement], ledger: [...s.ledger] }, { suggested: true });
  }

  private publish(): void {
    if (this.last && this.opts.publish) this.opts.publish(this.apply(this.last.engine, this.last.input));
  }

  // ─── The picker ───────────────────────────────────────────────────────

  /**
   * The rows a user may pair with the anchors: unmatched, with a size, on the mirrored side. Nearest date first, then the
   * closest amount, then by key (so the order is the same every time). `search` filters on reference, description, date and amount.
   */
  candidates(kind: 'ledger' | 'statement', anchorKeys: readonly string[], search = ''): Candidate[] {
    const ctx = this.last;
    if (!ctx || ctx.input.idle) return [];
    const text = search.trim().toLowerCase();
    const dec = ctx.input.afterDecimal;
    const matches = (c: Candidate) => !text || [c.reference, c.description, c.dateIso ?? '', String(fromMinor(c.minor, dec))].some(v => v.toLowerCase().includes(text));

    if (kind === 'ledger') {
      const anchors = anchorKeys.map(k => ctx.sKey.get(k)).filter((x): x is StatementLine => !!x);
      const sides = new Set(anchors.map(a => a.side));
      const want = sides.size === 1 && anchors[0].side !== null ? ledgerSideFor(anchors[0].side) : null;
      const free = new Set(ctx.result.unmatchedFile2);
      return rank(
        ctx.input.ledger.filter(l => free.has(l.row) && l.minor > 0 && (want === null || l.side === want)).map(l => ({
          key: l.key, dateIso: l.dateIso, reference: l.reference, description: l.description, minor: l.minor, side: l.side as Side | null,
          taggedElsewhere: l.taggedElsewhere, days: anchors.length ? daysBetween(anchors[0].dateIso, l.dateIso) : null,
        })).filter(matches),
        anchors.length ? sumMinor(anchors.map(a => a.minor)) : 0,
      );
    }
    const anchors = anchorKeys.map(k => ctx.lKey.get(k)).filter((x): x is LedgerLine => !!x);
    const want = anchors.length === 1 ? ledgerSideFor(anchors[0].side) : null;     // the statement side that mirrors the ledger row
    const free = new Set(ctx.result.unmatchedFile1);
    return rank(
      ctx.input.statement.filter(s => free.has(s.row) && s.minor > 0 && (want === null || s.side === null || s.side === want)).map(s => ({
        key: s.key, dateIso: s.dateIso, reference: s.reference, description: s.description, minor: s.minor, side: s.side,
        taggedElsewhere: false, days: anchors.length ? daysBetween(anchors[0].dateIso, s.dateIso) : null,
      })).filter(matches),
      anchors.length ? sumMinor(anchors.map(a => a.minor)) : 0,
    );
  }
}

/** Nearest date first (unreadable dates last), then the amount closest to the anchor's, then the key. */
function rank(list: Candidate[], anchorMinor: number): Candidate[] {
  return list.sort((a, b) => {
    const da = a.days ?? Number.MAX_SAFE_INTEGER;
    const db = b.days ?? Number.MAX_SAFE_INTEGER;
    if (da !== db) return da - db;
    const ma = Math.abs(a.minor - anchorMinor);
    const mb = Math.abs(b.minor - anchorMinor);
    if (ma !== mb) return ma - mb;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
}
