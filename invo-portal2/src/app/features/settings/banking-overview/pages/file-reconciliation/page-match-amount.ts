import { CsvRow, normalizeAmount } from './file-reconciliation-engine';

/**
 * The file page matches a statement line against the ledger by amount. Its ledger side is always UNSIGNED (`Math.abs` of
 * Debit or Credit), so the statement side has to be unsigned too:
 *   - separate Debit / Credit columns: the page already builds one absolute amount column;
 *   - a single amount column with no negatives: already unsigned (the direction toggle in "Create entry" gives the side);
 *   - a single amount column WITH negatives (-1.500 for money out): the sign made it never equal the unsigned ledger amount.
 * These helpers fix only the last case, and only for the rows handed to `reconcile()`; the engine is untouched.
 */
export type AmountLayout = 'split' | 'single-unsigned' | 'single-signed';

/** Which of the three layouts a statement has. */
export function amountLayout(mode: 'single' | 'split', rows: readonly CsvRow[], amountCol: string | null): AmountLayout {
  if (mode === 'split') return 'split';
  return hasNegativeAmounts(rows, amountCol) ? 'single-signed' : 'single-unsigned';
}

/** True when the single amount column carries at least one negative value. */
export function hasNegativeAmounts(rows: readonly CsvRow[], amountCol: string | null): boolean {
  return !!amountCol && rows.some(r => normalizeAmount(r[amountCol]) < 0);
}

/** The same rows with `target` holding the absolute value of `sourceCol`. The original cells are not changed. */
export function withAbsoluteAmount(rows: readonly CsvRow[], sourceCol: string, target: string): CsvRow[] {
  return rows.map(r => ({ ...r, [target]: String(Math.abs(normalizeAmount(r[sourceCol]))) }));
}
