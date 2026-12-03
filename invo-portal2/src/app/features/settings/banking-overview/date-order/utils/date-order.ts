import { CsvRow } from '../../pages/file-reconciliation/utils/file-reconciliation-engine';
import { DateOrder, detectDateOrder, parseStatementDate } from '../../create-entry/utils/statement-date';

// ────────────────────────────────────────────────────────────────────
// "Date order" of a statement's date column: day first (05/11/2026 = 5 November) or month first (= 11 May).
//
// One decision per statement column, made once and shared by everything that reads the dates: matching, Create entry,
// Record payment and Save as in-progress. Pure, no Angular, and no `new Date(string)`: every parse goes through
// statement-date.ts. Nothing here touches the matching engine; it only hands the engine dates that are already `yyyy-MM-dd`.
// ────────────────────────────────────────────────────────────────────

/** What the user picked. `auto` means "decide from the whole column". */
export type DateOrderChoice = 'auto' | 'dmy' | 'mdy';

export interface DateOrderInfo {
  /** The order to apply: the user's choice, else what the column proves, else null. */
  order: DateOrder | null;
  /** What Auto found on its own (null when the column cannot tell). Shown next to the control. */
  inferred: DateOrder | null;
  /** The column mixes day-first and month-first proof (a broken file). */
  conflict: boolean;
  /** No choice yet and the column cannot tell: amount + date matching must wait, reference matching still works. */
  needsChoice: boolean;
  /** The control is not shown: no column picked, or an MT940 statement (its dates are fixed YYMMDD). */
  hidden: boolean;
}

export const NO_DATE_ORDER: DateOrderInfo = { order: null, inferred: null, conflict: false, needsChoice: false, hidden: true };

/**
 * Decides the order for one date column, from the WHOLE column (one `13/11/2026` proves day-first for every `05/11/2026`).
 * A choice of day first / month first always wins over Auto. An MT940 statement is never ambiguous.
 */
export function resolveDateOrder(values: readonly unknown[], choice: DateOrderChoice, isMt940: boolean): DateOrderInfo {
  const found = detectDateOrder(values);
  if (isMt940) return { order: found.order, inferred: found.order, conflict: false, needsChoice: false, hidden: true };
  if (choice === 'dmy' || choice === 'mdy') {
    return { order: choice, inferred: found.order, conflict: found.conflict, needsChoice: false, hidden: false };
  }
  return { order: found.order, inferred: found.order, conflict: found.conflict, needsChoice: found.order === null && found.ambiguous, hidden: false };
}

/** One cell as `yyyy-MM-dd`, or null when it is not a date or is still ambiguous (no order to settle it). */
export function statementDateIso(value: unknown, order: DateOrder | null): string | null {
  const p = parseStatementDate(value, order);
  return p && p.iso ? p.iso : null;
}

export interface DateNormalisation {
  /** The rows, with the date column rewritten as `yyyy-MM-dd` where it could be read. Untouched rows are the SAME objects. */
  rows: CsvRow[];
  /** Cells that were rewritten. */
  converted: number;
  /** Non-blank cells that could not be read (or are still ambiguous): left exactly as they were. */
  unreadable: number;
}

/**
 * Rewrites a statement's date column as `yyyy-MM-dd` BEFORE the rows reach the matching engine, so the engine's own date
 * reading (which takes `05/11/2026` as 11 May) never sees a day/month it could misread. A cell that cannot be read stays as
 * it was and is counted, so the screen can warn. Blank cells are not dates and are not counted. The input is not changed.
 */
export function normaliseStatementDates(rows: readonly CsvRow[], dateCol: string | null, order: DateOrder | null): DateNormalisation {
  if (!dateCol) return { rows: [...rows], converted: 0, unreadable: 0 };
  let converted = 0;
  let unreadable = 0;
  const out = rows.map(row => {
    const raw = row[dateCol];
    if (raw === undefined || raw === null || String(raw).trim() === '') return row;
    const iso = statementDateIso(raw, order);
    if (iso === null) { unreadable++; return row; }
    if (iso === raw) return row;
    converted++;
    return { ...row, [dateCol]: iso };
  });
  return { rows: out, converted, unreadable };
}
