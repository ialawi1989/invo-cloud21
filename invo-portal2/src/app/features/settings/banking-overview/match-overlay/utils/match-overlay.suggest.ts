import { LedgerLine, Side, StatementLine, ledgerSideFor } from '../models/match-overlay.types';

// ────────────────────────────────────────────────────────────────────
// Suggested groups: ONE statement line against 2..4 ledger rows (1:n), or 2..4 statement lines against ONE ledger row (n:1),
// whose amounts add up. Pure and deterministic. It only SUGGESTS: nothing here changes a match.
//
// Which rows may take part: rows the engine, the user's manual state, the vetoes and the bank-fee pass left free, with a size,
// a Credit/Debit side and a readable date, and never a ledger row that belongs to another period. All members of a group are on
// one side and the other end is on the mirrored side (statement Credit with ledger Debit, statement Debit with ledger Credit).
//
// The sum is exact in integer minor units, or within the amount tolerance of the run when one is set. The bank-fee tolerance
// does not apply here: a fee difference is the bank-fee pass's concern.
//
// HARD CAPS keep the search bounded. A cap that cut the search is reported, so the screen can say so.
// ────────────────────────────────────────────────────────────────────

/** Members on the "many" side: 2 to 4. */
export const SUGGEST_MIN_MEMBERS = 2;
export const SUGGEST_MAX_MEMBERS = 4;
/** Candidates tried per anchor (the nearest by date, within the run's date window). */
export const SUGGEST_MAX_CANDIDATES = 40;
/** Search steps per run, shared between the two shapes and the rounds. */
export const SUGGEST_MAX_NODES = 10000;
/** Suggestions shown. */
export const SUGGEST_MAX_SHOWN = 50;
/** The best groups kept per anchor and round. */
const KEEP_PER_ANCHOR = 3;
/** An anchor that lost a row to a better group gets another try with the taken rows blocked, this many times at most. */
const MAX_ROUNDS = 3;

export interface SuggestLimits {
  members?: number;
  candidates?: number;
  nodes?: number;
  shown?: number;
}

export interface SuggestSearch {
  statement: readonly StatementLine[];
  ledger: readonly LedgerLine[];
  /** Keys of the rows that are free (unmatched, not vetoed). */
  freeStatement: ReadonlySet<string>;
  freeLedger: ReadonlySet<string>;
  /** The amount tolerance in minor units (0 = exact). */
  tolerance: number;
  /** The run's amount+date window in days. */
  windowDays: number;
  /** Suggestion ids the user dismissed. */
  dismissed: ReadonlySet<string>;
  limits?: SuggestLimits;
}

export interface Suggestion {
  /** Same shape as a group id: the sorted member keys. */
  id: string;
  shape: '1:n' | 'n:1';
  statement: string[];
  ledger: string[];
  statementTotal: number;
  ledgerTotal: number;
  /** Statement total minus ledger total (0 = they agree). */
  difference: number;
  /** Days between the earliest and the latest date of all members. */
  spreadDays: number;
  statementSide: Side;
  ledgerSide: Side;
}

export interface SuggestResult {
  suggestions: Suggestion[];
  truncated: {
    /** The step limit stopped the search: some groups may be missing. */
    nodes: boolean;
    /** An anchor had more candidates than the limit: only the nearest were tried. */
    candidates: boolean;
    /** More groups were found than are shown. */
    shown: boolean;
  };
  /** Search steps used (for tests and for the performance report). */
  nodes: number;
}

const suggestionId = (statement: readonly string[], ledger: readonly string[]): string =>
  `g:${[...statement].sort().join(',')}>${[...ledger].sort().join(',')}`;

/** A row of the search: the day number is used to find the date window quickly. */
interface Member {
  key: string;
  minor: number;
  day: number;
  side: Side;
}

const dayNumber = (iso: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000) : null;
};

const cmpKey = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

interface Combo {
  anchor: Member;
  members: Member[];
  spread: number;
}

/** The first index whose `day` is at least `value` in a list sorted by day. */
function lowerBoundDay(list: readonly Member[], value: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (list[mid].day < value) lo = mid + 1; else hi = mid;
  }
  return lo;
}

const toMembers = (lines: readonly { key: string; minor: number; dateIso: string | null; side: Side | null }[], free: ReadonlySet<string>): Member[] => {
  const out: Member[] = [];
  for (const l of lines) {
    if (!free.has(l.key) || l.minor <= 0 || l.side === null || !l.dateIso) continue;
    const day = dayNumber(l.dateIso);
    if (day === null) continue;
    out.push({ key: l.key, minor: l.minor, day, side: l.side });
  }
  return out;
};

/** Sorted by day, then key: the order the date window is read from. */
const byDay = (a: Member, b: Member) => a.day - b.day || cmpKey(a.key, b.key);

const comboKeys = (c: Combo) => [c.anchor.key, ...c.members.map(m => m.key)].sort().join(',');

/** Smallest date spread, then the fewest members, then the keys. */
function compareCombos(a: Combo, b: Combo): number {
  return a.spread - b.spread || a.members.length - b.members.length || cmpKey(comboKeys(a), comboKeys(b));
}

export function findSuggestions(q: SuggestSearch): SuggestResult {
  const maxMembers = q.limits?.members ?? SUGGEST_MAX_MEMBERS;
  const maxCandidates = q.limits?.candidates ?? SUGGEST_MAX_CANDIDATES;
  const maxNodes = q.limits?.nodes ?? SUGGEST_MAX_NODES;
  const maxShown = q.limits?.shown ?? SUGGEST_MAX_SHOWN;
  const window = Math.max(0, Math.floor(q.windowDays) || 0);
  const tol = Math.max(0, Math.floor(q.tolerance) || 0);
  const truncated = { nodes: false, candidates: false, shown: false };

  // Candidate lists per side, in date order.
  const stmt = toMembers(q.statement, q.freeStatement);
  const ledg = toMembers(q.ledger.filter(l => !l.taggedElsewhere), q.freeLedger);
  const stmtBySide: Record<Side, Member[]> = { credit: [], debit: [] };
  const ledgBySide: Record<Side, Member[]> = { credit: [], debit: [] };
  for (const s of stmt) stmtBySide[s.side].push(s);
  for (const l of ledg) ledgBySide[l.side].push(l);
  for (const side of ['credit', 'debit'] as const) { stmtBySide[side].sort(byDay); ledgBySide[side].sort(byDay); }

  /**
   * One shape: every anchor against the candidates of the mirrored side. Returns the best few groups per anchor and the
   * steps it used. `blockedPool` holds keys of rows already taken by a better group (they are not candidates any more).
   */
  function run(
    anchors: readonly Member[], poolOf: (anchor: Member) => Member[], blockedPool: ReadonlySet<string>, budget: number,
  ): { combos: Combo[]; nodes: number; withCombos: Set<string> } {
    const combos: Combo[] = [];
    const withCombos = new Set<string>();
    let nodes = 0;
    const ordered = [...anchors].sort((a, b) => cmpKey(a.key, b.key));      // a fixed order: the budget is spent the same way every time
    for (const anchor of ordered) {
      if (nodes >= budget) { truncated.nodes = true; break; }
      nodes++;
      const target = anchor.minor;
      const list = poolOf(anchor);
      const near: { m: Member; days: number }[] = [];
      for (let i = lowerBoundDay(list, anchor.day - window); i < list.length && list[i].day <= anchor.day + window; i++) {
        // A row bigger than the target (plus tolerance) can never be part of a sum that reaches it.
        if (list[i].minor <= target + tol && !blockedPool.has(list[i].key)) near.push({ m: list[i], days: Math.abs(list[i].day - anchor.day) });
      }
      if (near.length < SUGGEST_MIN_MEMBERS) continue;
      let chosen = near;
      if (near.length > maxCandidates) {
        truncated.candidates = true;
        chosen = [...near].sort((a, b) => a.days - b.days || Math.abs(a.m.minor - target) - Math.abs(b.m.minor - target) || cmpKey(a.m.key, b.m.key)).slice(0, maxCandidates);
      }
      const cands = chosen.map(c => c.m).sort((a, b) => a.minor - b.minor || cmpKey(a.key, b.key));   // ascending: a sum that is too big ends the loop
      // top[r]: the sum of the r biggest candidates. It bounds what a branch can still reach.
      const top: number[] = [0];
      for (let r = 1; r <= maxMembers && r <= cands.length; r++) top.push(top[r - 1] + cands[cands.length - r].minor);

      const best: Combo[] = [];
      const pick: Member[] = [];
      let stopped = false;
      const dfs = (start: number, sum: number) => {
        for (let i = start; i < cands.length; i++) {
          if (nodes >= budget) { stopped = true; truncated.nodes = true; return; }
          nodes++;
          const s = sum + cands[i].minor;
          if (s > target + tol) break;
          pick.push(cands[i]);
          if (pick.length >= SUGGEST_MIN_MEMBERS && Math.abs(target - s) <= tol) {
            const days = [anchor.day, ...pick.map(p => p.day)];
            best.push({ anchor, members: [...pick], spread: Math.max(...days) - Math.min(...days) });
            best.sort(compareCombos);
            if (best.length > KEEP_PER_ANCHOR) best.length = KEEP_PER_ANCHOR;
          }
          const room = maxMembers - pick.length;
          // Only go deeper when the biggest rows still left could reach the target.
          if (room > 0 && s + top[Math.min(room, cands.length - i - 1)] >= target - tol) {
            dfs(i + 1, s);
            if (stopped) { pick.pop(); return; }
          }
          pick.pop();
        }
      };
      dfs(0, 0);
      if (best.length) withCombos.add(anchor.key);
      combos.push(...best);
      if (stopped) break;
    }
    return { combos, nodes, withCombos };
  }

  const describe = (c: Combo, shape: '1:n' | 'n:1'): Suggestion => {
    const manyTotal = c.members.reduce((s, m) => s + m.minor, 0);
    const stmtKeys = shape === '1:n' ? [c.anchor.key] : c.members.map(m => m.key);
    const ledgKeys = shape === '1:n' ? c.members.map(m => m.key) : [c.anchor.key];
    const statementTotal = shape === '1:n' ? c.anchor.minor : manyTotal;
    const ledgerTotal = shape === '1:n' ? manyTotal : c.anchor.minor;
    return {
      id: suggestionId(stmtKeys, ledgKeys), shape, statement: stmtKeys, ledger: ledgKeys,
      statementTotal, ledgerTotal, difference: statementTotal - ledgerTotal, spreadDays: c.spread,
      statementSide: shape === '1:n' ? c.anchor.side : c.members[0].side,
      ledgerSide: shape === '1:n' ? c.members[0].side : c.anchor.side,
    };
  };

  // Rounds: the best groups first; an anchor that lost a row to a better group tries again without the taken rows.
  const takenStmt = new Set<string>();
  const takenLedg = new Set<string>();
  const picked: { s: Suggestion; members: number }[] = [];
  let pendingS: Member[] = stmt;
  let pendingL: Member[] = ledg;
  let used = 0;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const left = maxNodes - used;
    if (left <= 0 && round > 0) break;
    const oneBudget = Math.floor(left / 2);
    // 1:n: each statement line (the anchor) against ledger rows of the mirrored side. n:1: each ledger row against statement lines.
    const oneToMany = run(pendingS, a => ledgBySide[ledgerSideFor(a.side)], takenLedg, oneBudget);
    const manyToOne = run(pendingL, a => stmtBySide[ledgerSideFor(a.side)], takenStmt, left - oneBudget);
    used += oneToMany.nodes + manyToOne.nodes;

    const ranked = [
      ...oneToMany.combos.map(combo => ({ combo, shape: '1:n' as const })),
      ...manyToOne.combos.map(combo => ({ combo, shape: 'n:1' as const })),
    ].map(x => ({ ...x, s: describe(x.combo, x.shape) }))
      .filter(x => !q.dismissed.has(x.s.id))
      .sort((a, b) => compareCombos(a.combo, b.combo) || cmpKey(a.shape, b.shape));

    let progress = 0;
    const seen = new Set<string>();
    for (const x of ranked) {
      if (seen.has(x.s.id)) continue;
      if (x.s.statement.some(k => takenStmt.has(k)) || x.s.ledger.some(k => takenLedg.has(k))) continue;
      x.s.statement.forEach(k => takenStmt.add(k));
      x.s.ledger.forEach(k => takenLedg.add(k));
      seen.add(x.s.id);
      picked.push({ s: x.s, members: x.combo.members.length });
      progress++;
    }
    if (!progress) break;
    // Only anchors that had a group but lost every one of them to a better group are worth another round.
    const retryS = new Set([...oneToMany.withCombos].filter(k => !takenStmt.has(k)));
    const retryL = new Set([...manyToOne.withCombos].filter(k => !takenLedg.has(k)));
    pendingS = pendingS.filter(m => retryS.has(m.key));
    pendingL = pendingL.filter(m => retryL.has(m.key));
    if (!pendingS.length && !pendingL.length) break;
  }

  // One list, in the order the user should read it.
  const final = picked
    .sort((a, b) => a.s.spreadDays - b.s.spreadDays || a.members - b.members
      || cmpKey([...a.s.statement, ...a.s.ledger].sort().join(','), [...b.s.statement, ...b.s.ledger].sort().join(',')))
    .map(p => p.s);
  if (final.length > maxShown) { truncated.shown = true; final.length = maxShown; }
  return { suggestions: final, truncated, nodes: used };
}
