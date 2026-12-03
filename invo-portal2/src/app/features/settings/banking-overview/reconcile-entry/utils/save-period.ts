import { serverDateToIso } from '../../create-entry/utils/statement-date';
import { MatchedPair } from '../../pages/file-reconciliation/utils/file-reconciliation-engine';
import { ReconciliationTransaction, SaveReconciliationPayload } from '../../services/banking-overview.types';

// ────────────────────────────────────────────────────────────────────
// "Save as in-progress reconciliation": the matches of the file page become a NEW in-progress period. Pure functions only.
//
// What the backend does with the rows (read, not run): `setReconciliationId` is a blind
// `UPDATE <table> SET "reconciliationId" = $1 WHERE id = $2`. It checks neither the row's date nor whether it already belongs to
// another period, so a row sent here is attached, and a row of another period is taken from it. That is why already-reconciled
// rows are never sent, and rows outside the period are only sent when the user lets them stay.
// ────────────────────────────────────────────────────────────────────

/** Key the page puts on the books rows it hands to the engine, so a match can be traced back to its ledger row. */
export const BOOKS_ID_KEY = '__id';

export interface MatchedRows {
  rows: ReconciliationTransaction[];
  /** Matched pairs whose ledger row could not be found (should be 0). */
  unresolved: number;
}

/** The ledger rows behind the matched pairs, each once, in match order. */
export function matchedLedgerRows(pairs: readonly MatchedPair[], books: readonly ReconciliationTransaction[]): MatchedRows {
  const byId = new Map(books.map(b => [b.id, b] as const));
  const seen = new Set<string>();
  const rows: ReconciliationTransaction[] = [];
  let unresolved = 0;
  for (const p of pairs) {
    const id = p.file2[BOOKS_ID_KEY];
    const row = id ? byId.get(id) : undefined;
    if (!row) { unresolved++; continue; }
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    rows.push(row);
  }
  return { rows, unresolved };
}

export interface RowSplit {
  /** Unreconciled rows dated inside [from, to]. */
  inside: ReconciliationTransaction[];
  /** Unreconciled rows dated outside [from, to] (or with no readable date). */
  outside: ReconciliationTransaction[];
  /** Rows that already belong to a reconciliation period: never sent. */
  reconciled: ReconciliationTransaction[];
}

export function splitRows(rows: readonly ReconciliationTransaction[], from: string, to: string): RowSplit {
  const out: RowSplit = { inside: [], outside: [], reconciled: [] };
  for (const r of rows) {
    if (r.reconcile) { out.reconciled.push(r); continue; }
    const d = serverDateToIso(r.date);
    (d && d >= from && d <= to ? out.inside : out.outside).push(r);
  }
  return out;
}

/** The rows that go in the payload: the inside ones, plus the outside ones unless the user chose to leave them out. */
export function rowsToSend(split: RowSplit, leaveOutside: boolean): ReconciliationTransaction[] {
  return leaveOutside ? split.inside : [...split.inside, ...split.outside];
}

/** True when the loaded ledger range does not cover the whole period: matches near its edges may be missing. */
export function rangeMissesPeriod(range: { from: string; to: string } | null | undefined, from: string, to: string): boolean {
  return !!range && !!from && !!to && (range.from > from || range.to < to);
}

/** `Σ Debit − Σ Credit` of the rows: what the server stores as the period's `total` (opening balance excluded). */
export function tickedTotal(rows: readonly ReconciliationTransaction[]): number {
  return rows.reduce((s, r) => s + Math.abs(Number(r.Debit) || 0) - Math.abs(Number(r.Credit) || 0), 0);
}

export interface SaveInput {
  accountId: string;
  from: string;
  to: string;
  closingBalance: number | null;
  rows: readonly ReconciliationTransaction[];
}

export type SaveError = 'NO_FROM' | 'NO_TO' | 'TO_BEFORE_FROM' | 'CLOSING_NOT_POSITIVE' | 'NO_ROWS';

/** The form's own rules (`to >= from`, closing balance above 0) plus the backend's empty-list rule. */
export function validateSave(i: SaveInput): SaveError[] {
  const errors: SaveError[] = [];
  if (!i.from) errors.push('NO_FROM');
  if (!i.to) errors.push('NO_TO');
  else if (i.from && i.to < i.from) errors.push('TO_BEFORE_FROM');
  if (!(Number(i.closingBalance) > 0)) errors.push('CLOSING_NOT_POSITIVE');
  if (!i.rows.length) errors.push('NO_ROWS');
  return errors;
}

/** Exactly what the reconciliation form sends for a draft: ticked ledger rows only, `status: 'in-progress'`, no id. */
export function buildSavePayload(i: SaveInput): SaveReconciliationPayload {
  return {
    id: '',
    accountId: i.accountId,
    from: i.from,
    to: i.to,
    closingBalance: Number(i.closingBalance),
    status: 'in-progress',
    attachment: [],
    transactions: i.rows.map(r => ({ ...r, reconcile: true })),
  };
}

/** The newest date of a statement's lines (`yyyy-MM-dd`), '' when there is none: the default end of the period. */
export function lastStatementDate(dates: readonly string[]): string {
  return dates.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().pop() ?? '';
}
