// ────────────────────────────────────────────────────────────────────
// Create-entry rules — PURE functions (no Angular, no HTTP).
//
// Everything the "Create entry" dialog decides lives here so it can be tested
// without a DOM: direction, allowed types, date rules, the expense total check,
// the payload builders and the ledger look-ups.
//
// Data conventions (verified against InvoCloudBack):
//   - ledger Debit  = money INTO the bank account, Credit = money OUT;
//   - a statement Credit is a ledger Debit and vice versa;
//   - Expenses.referenceNumber / JournalLines.code are the ledger "reference";
//   - an expense's ledger Credit is Expenses.total.
// ────────────────────────────────────────────────────────────────────

import Decimal from 'decimal.js';

import { CsvRow, normalizeAmount } from '../../pages/file-reconciliation/utils/file-reconciliation-engine';
import { extractReference } from '../../pages/file-reconciliation/utils/reference-extraction';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import {
  AccountOption, CheckContext, DraftError, DraftWarning, EntryDirection, EntryDraft, EntryPrivileges, EntryType,
  LockInfo, StatementLine, TaxOption,
} from '../models/create-entry.types';
import { DateOrder, addDaysIso, daysBetween, parseStatementDate, serverDateToIso } from './statement-date';

// ─── Numbers and dates ───────────────────────────────────────────────

/** Rounds like the server (`afterDecimal` places). Non-finite becomes 0. */
export function roundTo(n: number, afterDecimal: number): number {
  return Number(new Decimal(Number.isFinite(n) ? n : 0).toFixed(afterDecimal));
}

const pad = (n: number) => String(n).padStart(2, '0');

export function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Strict `yyyy-MM-dd` (a longer ISO date-time is cut to its date). Anything else is null. */
export function parseIsoDate(value: unknown): Date | null {
  if (typeof value !== 'string' && !(value instanceof Date)) return null;
  const raw = value instanceof Date ? toIsoDate(value) : value.trim().split('T')[0].split(' ')[0];
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d : null;
}

export const isoOrEmpty = (value: unknown): string => {
  const d = parseIsoDate(value);
  return d ? toIsoDate(d) : '';
};

/** `YYYY-MM-DD` plus `days`, by calendar arithmetic (no timezone, no DST). */
export const addDays = (iso: string, days: number): string => addDaysIso(iso, days);

const dayDiff = daysBetween;

// ─── References ──────────────────────────────────────────────────────

const PLACEHOLDER_REFS = new Set(['nonref', 'none', 'noref', 'n/a', 'na', 'null', 'nil', 'undefined']);

/** True for empty text, dashes/dots only, and NONREF / NONE / N/A style placeholders. */
export function isPlaceholderReference(value: unknown): boolean {
  const s = String(value ?? '').trim();
  return !s || /^[-–—._\s]*$/.test(s) || PLACEHOLDER_REFS.has(s.toLowerCase());
}

/** The reference to SEND: trimmed, or '' when it is empty / a placeholder (the dialog then refuses to submit). */
export function sanitizeReference(value: unknown): string {
  return isPlaceholderReference(value) ? '' : String(value).trim();
}

/** What the reference field starts with: the statement's own reference, else one pulled out of the description. */
export function initialReference(reference: string, description: string): string {
  return sanitizeReference(reference) || sanitizeReference(extractReference(description).value);
}

// ─── Statement lines ─────────────────────────────────────────────────

export function makeLineKey(date: string, direction: EntryDirection | null, amount: number, reference: string, description: string): string {
  return [date, direction ?? '?', amount.toFixed(3), reference.trim().toLowerCase(), description.trim().toLowerCase()].join('|');
}

/**
 * A line of the modal's matching result (`Reference / Amount / Date / Description`). `signed` is the modal's own
 * flag: with signed amounts a negative value is a statement debit (money out); otherwise the direction is unknown.
 */
export function lineFromModalRow(row: CsvRow, signed: boolean, dateOrder: DateOrder | null = null): StatementLine {
  const raw = Number(row['Amount']) || 0;
  const amount = Math.abs(raw);
  const direction: EntryDirection | null = signed && raw !== 0 ? (raw < 0 ? 'out' : 'in') : null;
  // The modal's own `Date` was made by the engine's normalizeDate (US order for dd/mm); the text as written (`RawDate`) is read
  // here instead, with the whole column's day/month order. Without it (older callers) the engine's date is used.
  const rawDate = (row['RawDate'] ?? row['Date'] ?? '').trim();
  const parsed = row['RawDate'] !== undefined ? parseStatementDate(rawDate, dateOrder) : null;
  const date = parsed ? parsed.iso : isoOrEmpty(row['Date']);
  const reference = (row['Reference'] ?? '').trim();
  const description = (row['Description'] ?? '').trim();
  const line: StatementLine = { key: makeLineKey(date || rawDate, direction, amount, reference, description), date, amount, direction, reference, description };
  if (parsed?.choices.length) line.dateChoices = parsed.choices;
  return line;
}

/** The columns the file page's mapping step chose. */
export interface PageColumns {
  date: string | null;
  reference: string | null;
  amount: string | null;
  debit: string | null;
  credit: string | null;
}

const MAX_PAGE_DESCRIPTION = 300;

/**
 * A raw row of the file page. `split` = separate Debit / Credit columns (statement debit = money out);
 * `signed` = the single amount column carries negatives. Every cell that is not a mapped column becomes the
 * description (that is where a bank hides the reference), so the dialog can still read it. The date is read with
 * `dateOrder` (the whole column's day/month order); a date that cannot be told apart gets `dateChoices` and no `date`.
 */
export function lineFromPageRow(row: CsvRow, cols: PageColumns, split: boolean, signed: boolean, ignoreKeys: readonly string[] = [], dateOrder: DateOrder | null = null): StatementLine {
  let net: number;
  let direction: EntryDirection | null;
  if (split) {
    const debit = cols.debit ? Math.abs(normalizeAmount(row[cols.debit])) : 0;
    const credit = cols.credit ? Math.abs(normalizeAmount(row[cols.credit])) : 0;
    net = credit - debit;
    direction = net === 0 ? null : net < 0 ? 'out' : 'in';
  } else {
    net = cols.amount ? normalizeAmount(row[cols.amount]) : 0;
    direction = signed && net !== 0 ? (net < 0 ? 'out' : 'in') : null;
  }
  const amount = Math.abs(net);
  const used = new Set<string>([cols.date, cols.reference, cols.amount, cols.debit, cols.credit, ...ignoreKeys].filter((c): c is string => !!c));
  const description = Object.keys(row)
    .filter(k => !used.has(k))
    .map(k => (row[k] ?? '').trim())
    .filter(Boolean)
    .join(' · ')
    .slice(0, MAX_PAGE_DESCRIPTION);
  const rawDate = cols.date ? (row[cols.date] ?? '').trim() : '';
  const parsed = rawDate ? parseStatementDate(rawDate, dateOrder) : null;
  const date = parsed?.iso ?? '';
  const reference = cols.reference ? (row[cols.reference] ?? '').trim() : '';
  const line: StatementLine = { key: makeLineKey(date || rawDate, direction, amount, reference, description), date, amount, direction, reference, description };
  if (parsed?.choices.length) line.dateChoices = parsed.choices;
  return line;
}

// ─── Types and privileges ────────────────────────────────────────────

/** Money in can only be a journal; money out is an expense (default) or a journal. Unknown direction: both. */
export function allowedTypes(direction: EntryDirection | null, privileges: EntryPrivileges): EntryType[] {
  const out: EntryType[] = [];
  if (direction !== 'in' && privileges.expense) out.push('expense');
  if (privileges.journal) out.push('journal');
  return out;
}

export const canCreateFor = (direction: EntryDirection | null, privileges: EntryPrivileges): boolean =>
  allowedTypes(direction, privileges).length > 0;

export const defaultType = (direction: EntryDirection | null, privileges: EntryPrivileges): EntryType | null =>
  allowedTypes(direction, privileges)[0] ?? null;

// ─── Dates and locks ─────────────────────────────────────────────────

/**
 * Earliest date the server accepts for an EXPENSE: the later of the opening-balance date and the day after the last
 * VAT return (`validateTransactionDate`). Only the expense route enforces it. '' when no lock exists.
 */
export function expenseMinDate(lock: LockInfo | null | undefined): string {
  const opening = serverDateToIso(lock?.openingBalanceDate);
  const afterVat = lock?.vatPaymentDate ? addDays(serverDateToIso(lock.vatPaymentDate), 1) : '';
  return [opening, afterVat].filter(Boolean).sort().pop() ?? '';
}

/** True when `date` falls inside a period that already has a VAT return (payments and journals only warn). */
export function isInVatLock(date: string, lock: LockInfo | null | undefined): boolean {
  const vat = serverDateToIso(lock?.vatPaymentDate);
  return !!vat && !!date && date <= vat;
}

export function dateIssue(date: string, opts: { period?: { from: string; to: string } | null; minDate?: string | null }): DraftError | null {
  if (!parseIsoDate(date)) return 'NO_DATE';
  if (opts.period && (date < opts.period.from || date > opts.period.to)) return 'DATE_OUTSIDE_PERIOD';
  if (opts.minDate && date < opts.minDate) return 'DATE_BEFORE_LOCK';
  return null;
}

export const outsideRange = (date: string, range: { from: string; to: string } | null | undefined): boolean =>
  !!range && !!date && (date < range.from || date > range.to);

// ─── Expense total ───────────────────────────────────────────────────

/**
 * The total the server will store for a one-line expense (`Expense.calculateTotal`): an INCLUSIVE tax is already in
 * the amount, an exclusive one is added on top. The ledger Credit is this total, so it must equal the statement amount.
 */
export function computeExpenseTotal(amount: number, tax: TaxOption | null, inclusive: boolean, afterDecimal: number): number {
  const base = roundTo(amount, afterDecimal);
  if (!tax || inclusive) return base;
  return roundTo(base + roundTo((base * tax.taxPercentage) / 100, afterDecimal), afterDecimal);
}

/** The tax part contained in an inclusive amount (what the server records as the line's tax). */
export function inclusiveTaxTotal(amount: number, tax: TaxOption | null, afterDecimal: number): number {
  if (!tax) return 0;
  return roundTo((roundTo(amount, afterDecimal) * tax.taxPercentage) / (100 + tax.taxPercentage), afterDecimal);
}

/** The expense we would send must come to exactly the statement amount, rounded the way the company rounds. */
export function expenseTotalMatches(amount: number, tax: TaxOption | null, afterDecimal: number, inclusive = !!tax): boolean {
  return computeExpenseTotal(amount, tax, inclusive, afterDecimal) === roundTo(amount, afterDecimal);
}

// ─── Offset account ──────────────────────────────────────────────────

export type OffsetIssue = 'same' | 'bank-like' | null;

/** `same` blocks; `bank-like` (another bank / cash account) looks like a transfer and needs an explicit acknowledgement. */
export function offsetIssue(bankAccountId: string, offset: AccountOption | null | undefined): OffsetIssue {
  if (!offset) return null;
  if (offset.id === bankAccountId) return 'same';
  return offset.type === 'Bank' || offset.type === 'Cash' ? 'bank-like' : null;
}

/**
 * An already-recorded transfer leg: the OTHER account has an open ledger row for the same amount on the opposite
 * side within a few days. Money leaving this bank arrives there as a Debit; money coming in left there as a Credit.
 */
export function findTransferLookalike(
  line: { date: string; amount: number; direction: EntryDirection },
  rows: readonly ReconciliationTransaction[],
  afterDecimal: number,
  windowDays = 3,
): ReconciliationTransaction | null {
  const want = roundTo(line.amount, afterDecimal);
  return rows.find(r => {
    if (r.reference === 'Opening Balance' || r.reconcile) return false;
    const v = roundTo(Number(line.direction === 'out' ? r.Debit : r.Credit) || 0, afterDecimal);
    return v === want && dayDiff(serverDateToIso(r.date), line.date) <= windowDays;
  }) ?? null;
}

// ─── Validation ──────────────────────────────────────────────────────

export interface DraftContext {
  privileges: EntryPrivileges;
  period?: { from: string; to: string } | null;
  /** Only used for expenses. */
  minDate?: string | null;
  offset: AccountOption | null;
  afterDecimal: number;
  /** The user acknowledged that the offset is another bank / cash account. */
  ackTransfer: boolean;
}

/** Everything that stops a draft from being sent. Empty = ready. */
export function validateDraft(d: EntryDraft, c: DraftContext): DraftError[] {
  const errors: DraftError[] = [];
  if (!(d.amount > 0)) errors.push('NO_AMOUNT');
  if (!d.direction) errors.push('NO_DIRECTION');
  else if (!allowedTypes(d.direction, c.privileges).includes(d.type)) errors.push('TYPE_NOT_ALLOWED');

  const dateErr = dateIssue(d.date, { period: c.period, minDate: d.type === 'expense' ? c.minDate : null });
  if (dateErr) errors.push(dateErr);
  if (!d.branchId) errors.push('NO_BRANCH');

  if (!d.offsetAccountId) errors.push('NO_OFFSET');
  else {
    const issue = offsetIssue(d.bankAccountId, c.offset ?? { id: d.offsetAccountId, name: '' });
    if (issue === 'same') errors.push('OFFSET_IS_BANK');
    else if (issue === 'bank-like' && !c.ackTransfer) errors.push('TRANSFER_ACK');
  }
  if (d.type === 'expense') {
    if (!d.paymentMethodId) errors.push('NO_METHOD');
    if (d.tax && !expenseTotalMatches(d.amount, d.tax, c.afterDecimal)) errors.push('TAX_TOTAL_MISMATCH');
  }
  if (!sanitizeReference(d.reference)) errors.push('NO_REFERENCE');
  return errors;
}

export function draftWarnings(d: Pick<EntryDraft, 'type' | 'date'>, lock: LockInfo | null | undefined, loadedRange?: { from: string; to: string } | null): DraftWarning[] {
  const out: DraftWarning[] = [];
  if (d.type !== 'expense' && isInVatLock(d.date, lock)) out.push('VAT_PERIOD');
  if (outsideRange(d.date, loadedRange)) out.push('OUTSIDE_LOADED_RANGE');
  return out;
}

// ─── Payloads (same shapes the existing Expense / Journal forms send) ─

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

/** `accounts/saveExpense`. One line. A chosen tax makes the expense inclusive so the total stays the statement amount. */
export function buildExpensePayload(d: EntryDraft, afterDecimal: number): Record<string, unknown> {
  const inclusive = !!d.tax;
  const amount = roundTo(d.amount, afterDecimal);
  const total = computeExpenseTotal(amount, d.tax, inclusive, afterDecimal);
  const note = clip(d.note.trim(), 500);
  return {
    id: null,
    expenseNumber: d.expenseNumber,
    // Noon, so a timezone shift can never move the entry to the neighbouring day.
    expenseDate: `${d.date} 12:00`,
    referenceNumber: sanitizeReference(d.reference),
    supplierId: d.supplierId || null,
    customerId: null,
    branchId: d.branchId,
    paymentMethodId: d.paymentMethodId,
    note,
    isInclusiveTax: inclusive,
    total,
    smallestCurrency: 0,
    roundingType: '',
    roundingTotal: 0,
    attachment: [],
    lines: [{
      id: null,
      expenseId: null,
      accountId: d.offsetAccountId,
      amount,
      taxId: d.tax?.id ?? null,
      taxes: [],
      taxType: '',
      taxPercentage: d.tax?.taxPercentage ?? 0,
      taxTotal: inclusive ? inclusiveTaxTotal(amount, d.tax, afterDecimal) : 0,
      total,
      isInclusiveTax: inclusive,
      note,
      isNew: false,
      index: 0,
    }],
  };
}

/**
 * `accounts/saveManualJournal`. Exactly two balanced lines, saved as `Open` (never a draft: a draft would still reach
 * the ledger, which has no status filter). Money in debits the bank line; money out credits it.
 */
export function buildJournalPayload(d: EntryDraft, afterDecimal: number): Record<string, unknown> {
  const amount = roundTo(d.amount, afterDecimal);
  const reference = sanitizeReference(d.reference);
  const note = clip(d.note.trim(), 500);
  const bankDebit = d.direction === 'in';
  return {
    id: null,
    branchId: d.branchId,
    reference,
    notes: note,
    journalDate: d.date,
    status: 'Open',
    attachment: [],
    lines: [
      // The ledger shows JournalLines.code of the bank-side line as the reference number.
      { id: null, code: reference, description: note, accountId: d.bankAccountId, debit: bankDebit ? amount : 0, credit: bankDebit ? 0 : amount, isVoided: false },
      { id: null, code: '', description: note, accountId: d.offsetAccountId, debit: bankDebit ? 0 : amount, credit: bankDebit ? amount : 0, isVoided: false },
    ],
  };
}

// ─── Ledger look-ups ─────────────────────────────────────────────────

const ledgerLabel = (type: CheckContext['type']) =>
  type === 'expense' ? 'Expense' : type === 'customer-payment' ? 'Invoice Payment' : type === 'supplier-payment' ? 'Billing Payment' : 'Journal';

/**
 * The real ledger row of an entry we just created, found by the id the server returned. An expense row's id is the
 * expense id; a journal row's id is the JOURNAL LINE id and its `referenceId` is the journal id.
 */
export function pickCreatedRow(type: EntryType, createdId: string, rows: readonly ReconciliationTransaction[]): ReconciliationTransaction | null {
  if (!createdId) return null;
  return rows.find(r => r.reference === ledgerLabel(type) && (type === 'expense' ? r.id === createdId : r.referenceId === createdId)) ?? null;
}

/**
 * "Check ledger" for an entry whose outcome is unknown: rows of that day with the same kind, side, amount and
 * reference, ignoring ids that were already on screen (those cannot be the new entry).
 */
export function findByAttributes(ctx: CheckContext, rows: readonly ReconciliationTransaction[], knownIds: ReadonlySet<string>, afterDecimal: number): ReconciliationTransaction[] {
  const want = roundTo(ctx.amount, afterDecimal);
  const ref = ctx.reference.trim().toLowerCase();
  return rows.filter(r =>
    r.reference === ledgerLabel(ctx.type)
    && !knownIds.has(r.id)
    && roundTo(Number(ctx.direction === 'in' ? r.Debit : r.Credit) || 0, afterDecimal) === want
    && (r.referenceNumber ?? '').trim().toLowerCase() === ref);
}

// ─── Form sheet ──────────────────────────────────────────────────────

/**
 * The reconciliation sheet with a just-created ledger row added and ticked. A row whose id is already in the sheet is
 * ignored: the SAME array is returned so the caller can tell nothing changed (a double callback never duplicates a row).
 */
export function withCreatedRow(rows: readonly ReconciliationTransaction[], row: ReconciliationTransaction): readonly ReconciliationTransaction[] {
  if (rows.some(t => t.id === row.id)) return rows;
  return [...rows, { ...row, reconcile: true, isChanged: true }];
}
