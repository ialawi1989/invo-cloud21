import type { ViewRow } from '../../create-entry/utils/create-entry-flow';
import { makeLineKey } from '../../create-entry/utils/create-entry-rules';
import type { StatementLine as EntryLine } from '../../create-entry/models/create-entry.types';
import { fromMinor } from './match-overlay.money';
import { CsvRow, LedgerLine, StatementLine, ledgerSideFor } from '../models/match-overlay.types';

// ────────────────────────────────────────────────────────────────────
// Bank-fee matching: a statement line and a ledger row that agree except for what the BANK KEPT.
//
// The bank always keeps money, so the fee is the difference in the bank's favour:
//   - statement Credit / ledger Debit (money arriving): the statement is LOWER than the ledger, e.g. statement Credit 99.500
//     against ledger Debit 100.000 is a fee of 0.500;
//   - statement Debit / ledger Credit (money leaving): the statement is HIGHER than the ledger, e.g. statement Debit 100.500
//     against ledger Credit 100.000 is a fee of 0.500.
// The reverse in either direction is NOT a fee (the bank would have given money back).
//
// Pure and deterministic: the candidates are ranked by nearest date, then the smallest fee, then the keys, and each row is
// used once, whatever order the rows arrive in. Money is integer minor units.
// ────────────────────────────────────────────────────────────────────

/** A hard stop on the candidate pairs looked at in one run (the ranking is by position, so the cut is deterministic). */
export const FEE_PAIR_CAP = 20000;

export interface FeePair {
  statement: StatementLine;
  ledger: LedgerLine;
  /** What the bank kept, in minor units (> 0). */
  fee: number;
  /** Whole days between the two dates. */
  days: number;
}

export interface FeeSearch {
  statement: readonly StatementLine[];
  ledger: readonly LedgerLine[];
  /** The rows the engine and the user's manual state left unmatched (the only ones a fee pass may touch). */
  freeStatement: ReadonlySet<CsvRow>;
  freeLedger: ReadonlySet<CsvRow>;
  /** The bank fee tolerance in minor units. 0 (or less) turns the pass off. */
  tolerance: number;
  /** The run's amount+date window in days. */
  windowDays: number;
  days: (a: string | null, b: string | null) => number | null;
  cap?: number;
}

/** The first index whose `minor` is at least `value` in a list sorted by `minor`. */
function lowerBound(list: readonly LedgerLine[], value: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (list[mid].minor < value) lo = mid + 1; else hi = mid;
  }
  return lo;
}

export function findFeePairs(q: FeeSearch): FeePair[] {
  if (!(q.tolerance > 0)) return [];
  const window = Math.max(0, Math.floor(q.windowDays) || 0);
  const cap = q.cap ?? FEE_PAIR_CAP;

  // Ledger rows a fee pass may use: free, with a size and a date, and never one that belongs to another period.
  const bySide: Record<'credit' | 'debit', LedgerLine[]> = { credit: [], debit: [] };
  for (const l of q.ledger) {
    if (q.freeLedger.has(l.row) && l.minor > 0 && !l.taggedElsewhere && l.dateIso) bySide[l.side].push(l);
  }
  for (const side of ['credit', 'debit'] as const) bySide[side].sort((a, b) => a.minor - b.minor || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  const found: FeePair[] = [];
  outer:
  for (const s of q.statement) {
    // No side means no direction: it is never fee-matched. Neither is a line with no amount or no readable date.
    if (!q.freeStatement.has(s.row) || s.side === null || s.minor <= 0 || !s.dateIso) continue;
    const candidates = bySide[ledgerSideFor(s.side)];
    const incoming = s.side === 'credit';
    // incoming: ledger = statement + fee; outgoing: ledger = statement - fee. The fee is always 1..tolerance.
    const lo = incoming ? s.minor + 1 : Math.max(1, s.minor - q.tolerance);
    const hi = incoming ? s.minor + q.tolerance : s.minor - 1;
    for (let i = lowerBound(candidates, lo); i < candidates.length && candidates[i].minor <= hi; i++) {
      const l = candidates[i];
      const d = q.days(s.dateIso, l.dateIso);
      if (d === null || d > window) continue;
      found.push({ statement: s, ledger: l, fee: incoming ? l.minor - s.minor : s.minor - l.minor, days: d });
      if (found.length >= cap) break outer;
    }
  }

  // Nearest date, then the smallest fee, then the keys; every row is used once.
  found.sort((a, b) =>
    a.days - b.days || a.fee - b.fee
    || (a.statement.key < b.statement.key ? -1 : a.statement.key > b.statement.key ? 1 : 0)
    || (a.ledger.key < b.ledger.key ? -1 : a.ledger.key > b.ledger.key ? 1 : 0));
  const usedS = new Set<string>();
  const usedL = new Set<string>();
  const out: FeePair[] = [];
  for (const p of found) {
    if (usedS.has(p.statement.key) || usedL.has(p.ledger.key)) continue;
    usedS.add(p.statement.key);
    usedL.add(p.ledger.key);
    out.push(p);
  }
  return out;
}

// ─── The fee as a Create entry line ─────────────────────────────────────

/** A fee group as the second Create entry flow sees it. */
export interface FeeRow {
  groupId: string;
  line: EntryLine;
}

/**
 * The line "Create fee entry" opens the existing dialog with: the fee as the amount, the statement's date and reference, and a
 * description that says what it is. A bank charge always leaves the account (direction `out`: a ledger Credit on the bank).
 */
export function feeLine(statement: StatementLine, fee: number, afterDecimal: number, descriptionPrefix: string): EntryLine {
  const amount = fromMinor(fee, afterDecimal);
  const date = statement.dateIso ?? '';
  const description = `${descriptionPrefix}${statement.description || statement.reference}`.trim();
  return {
    key: makeLineKey(date, 'out', amount, statement.reference, description),
    date, amount, direction: 'out', reference: statement.reference, description,
  };
}

/** The part of a Create entry flow the row action uses. */
export interface FeeFlowLike {
  view(): ViewRow<FeeRow>[];
  busy(): boolean;
  createOne(v: ViewRow<FeeRow>): Promise<void>;
  check(v: ViewRow<FeeRow>): Promise<void>;
}
