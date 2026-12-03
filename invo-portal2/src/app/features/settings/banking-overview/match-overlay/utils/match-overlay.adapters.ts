import { CsvRow, normalizeAmount } from '../../pages/file-reconciliation/utils/file-reconciliation-engine';
import { serverDateToIso } from '../../create-entry/utils/statement-date';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { keyStatementRows } from './match-overlay';
import { toMinor } from './match-overlay.money';
import { LedgerLine, Side, StatementLine } from '../models/match-overlay.types';

// ────────────────────────────────────────────────────────────────────
// What each host knows, turned into the overlay's neutral lines. Pure functions: the hosts only collect their own fields.
//
// The page and the modal give the engine different amounts: the page compares UNSIGNED sizes (the side is lost in the
// engine's input), the modal compares signed ones. The side is therefore read from where each host still has it.
// ────────────────────────────────────────────────────────────────────

const ISO = /^\d{4}-\d{2}-\d{2}/;
const isoOrNull = (v: unknown): string | null => { const s = String(v ?? '').trim(); return ISO.test(s) ? s.slice(0, 10) : null; };

/** The ledger row's side and size: the Debit when it has one, else the Credit (as the page's own books rows do). */
export function ledgerSideAndMinor(t: ReconciliationTransaction, afterDecimal: number): { side: Side; minor: number } {
  const debit = toMinor(t.Debit || 0, afterDecimal);
  return debit > 0 ? { side: 'debit', minor: debit } : { side: 'credit', minor: toMinor(t.Credit || 0, afterDecimal) };
}

export function ledgerLines(
  rows: readonly CsvRow[], idKey: string, books: readonly ReconciliationTransaction[], afterDecimal: number,
): LedgerLine[] {
  const byId = new Map(books.map(b => [b.id, b] as const));
  const out: LedgerLine[] = [];
  for (const row of rows) {
    const tx = byId.get(row[idKey]);
    if (!tx) continue;                                       // a row we cannot trace to the ledger cannot be matched by hand
    const { side, minor } = ledgerSideAndMinor(tx, afterDecimal);
    out.push({
      key: tx.id, row, side, minor,
      dateIso: tx.date ? serverDateToIso(tx.date) || null : null,
      reference: tx.referenceNumber || tx.reference || '',
      description: [tx.reference, tx.transactionDetails].filter(Boolean).join(' · '),
      taggedElsewhere: tx.reconcile === true,
    });
  }
  return out;
}

// ─── The file page ──────────────────────────────────────────────────────

export interface PageStatementArgs {
  /** The rows handed to the engine (date column already `yyyy-MM-dd`; split amounts already collapsed). */
  rows: readonly CsvRow[];
  amountMode: 'single' | 'split';
  debitCol: string | null;
  creditCol: string | null;
  /** The file's own amount column (not the engine's synthetic one). */
  amountCol: string | null;
  dateCol: string | null;
  referenceCol: string | null;
  afterDecimal: number;
}

/**
 * Side from where the page still has it:
 *   - split Debit / Credit columns: the bigger of the two names the side (a statement Credit or Debit);
 *   - one column that carries negatives: a negative is a statement Debit and a positive a statement Credit;
 *   - one column of unsigned amounts: no side (null).
 */
export function pageStatementLines(a: PageStatementArgs): StatementLine[] {
  const keys = keyStatementRows(a.rows);
  const signed = a.amountMode === 'single' && !!a.amountCol && a.rows.some(r => normalizeAmount(r[a.amountCol!]) < 0);
  const used = new Set([a.debitCol, a.creditCol, a.amountCol, a.dateCol, a.referenceCol, '__amount'].filter((x): x is string => !!x));
  return a.rows.map((row, i) => {
    let side: Side | null = null;
    let minor = 0;
    if (a.amountMode === 'split') {
      const debit = a.debitCol ? toMinor(row[a.debitCol] ?? '0', a.afterDecimal) : 0;
      const credit = a.creditCol ? toMinor(row[a.creditCol] ?? '0', a.afterDecimal) : 0;
      minor = Math.abs(credit - debit);
      side = credit > debit ? 'credit' : debit > credit ? 'debit' : null;
    } else if (a.amountCol) {
      const v = normalizeAmount(row[a.amountCol]);
      minor = toMinor(v, a.afterDecimal);
      side = signed ? (v < 0 ? 'debit' : v > 0 ? 'credit' : null) : null;
    }
    const description = Object.keys(row).filter(k => !used.has(k) && !k.startsWith('__')).map(k => (row[k] ?? '').trim()).filter(Boolean).join(' · ').slice(0, 90);
    return {
      key: keys[i], row, side, minor,
      dateIso: a.dateCol ? isoOrNull(row[a.dateCol]) : null,
      reference: a.referenceCol ? (row[a.referenceCol] ?? '').trim() : '',
      description,
    };
  });
}

// ─── The reconcile modal ────────────────────────────────────────────────

/**
 * The modal's lines carry a SIGNED `Amount` when the file has a side (a statement Credit is positive, a Debit negative) and an
 * unsigned one when it has not (`signed` false: the side is then null).
 */
export function modalStatementLines(rows: readonly CsvRow[], signed: boolean, afterDecimal: number): StatementLine[] {
  const keys = keyStatementRows(rows);
  return rows.map((row, i) => {
    const v = normalizeAmount(row['Amount']);
    return {
      key: keys[i], row,
      side: signed ? (v < 0 ? 'debit' : v > 0 ? 'credit' : null) : null,
      minor: toMinor(v, afterDecimal),
      dateIso: isoOrNull(row['Date']),
      reference: (row['Reference'] ?? '').trim(),
      description: (row['Description'] ?? '').trim(),
    };
  });
}
