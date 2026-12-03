import { describe, it, expect } from 'vitest';

import { ReconciliationTransaction } from '../services/banking-overview.types';
import { addDays, expenseMinDate, findTransferLookalike, isInVatLock, lineFromModalRow, lineFromPageRow } from './utils/create-entry-rules';

const tx = (over: Partial<ReconciliationTransaction>): ReconciliationTransaction => ({
  id: 'x', reference: 'Expense', referenceId: null, referenceNumber: '', transactionDetails: '', date: '2026-11-10',
  Debit: 0, Credit: 0, reconcile: false, ...over,
} as ReconciliationTransaction);

/** Dates in statement lines and in server rows: no day shift, no silent guess. */
describe('dates in statement lines', () => {
  const cols = { date: 'Date', reference: null, amount: 'Amount', debit: null, credit: null };
  const row = (Date: string) => ({ Date, Amount: '-5.000', Narration: 'fee' });

  it.each([
    ['ISO', '2026-11-05', null, '2026-11-05'],
    ['text with time', '2026-11-05 23:59:59', null, '2026-11-05'],
    ['day-first column', '25/11/2026', 'dmy' as const, '2026-11-25'],
    ['month-first column', '11/25/2026', 'mdy' as const, '2026-11-25'],
    ['31 Dec', '31/12/2026', null, '2026-12-31'],
    ['1 Jan', '01/01/2027', null, '2027-01-01'],
    ['Excel serial text', '45292', null, '2024-01-01'],
  ])('page line: %s', (_n, raw, order, iso) => {
    const l = lineFromPageRow(row(raw), cols, false, true, [], order);
    expect(l.date).toBe(iso);
    expect(l.dateChoices).toBeUndefined();
  });

  it('page line: an ambiguous date has no date and offers both readings, never a silent guess', () => {
    const l = lineFromPageRow(row('05/11/2026'), cols, false, true, [], null);
    expect(l.date).toBe('');
    expect(l.dateChoices).toEqual(['2026-11-05', '2026-05-11']);
  });

  it('page line: the same text under a decided column order is certain', () => {
    expect(lineFromPageRow(row('05/11/2026'), cols, false, true, [], 'dmy').date).toBe('2026-11-05');
    expect(lineFromPageRow(row('05/11/2026'), cols, false, true, [], 'mdy').date).toBe('2026-05-11');
  });

  it('two ambiguous lines on different dates do not share a key', () => {
    const a = lineFromPageRow(row('05/11/2026'), cols, false, true);
    const b = lineFromPageRow(row('06/11/2026'), cols, false, true);
    expect(a.key).not.toBe(b.key);
  });

  it('an unreadable date is left empty', () => {
    expect(lineFromPageRow(row('someday'), cols, false, true).date).toBe('');
  });

  it('modal line: the date the modal already normalised is kept; an unreadable one stays empty but keeps its own key', () => {
    expect(lineFromModalRow({ Reference: 'R', Amount: '-5', Date: '2026-12-31', Description: '' }, true).date).toBe('2026-12-31');
    const a = lineFromModalRow({ Reference: 'R', Amount: '-5', Date: 'sometime', Description: '' }, true);
    const b = lineFromModalRow({ Reference: 'R', Amount: '-5', Date: 'later', Description: '' }, true);
    expect(a.date).toBe('');
    expect(a.key).not.toBe(b.key);
  });
});

describe('dates that come from the server', () => {
  it('lock dates sent as UTC date-times are read as the calendar day (VAT return on 30 Sep, local midnight)', () => {
    const lock = { vatPaymentDate: new Date(2026, 8, 30).toISOString(), openingBalanceDate: new Date(2026, 0, 2).toISOString() };
    expect(expenseMinDate(lock)).toBe('2026-10-01');
    expect(isInVatLock('2026-09-30', lock)).toBe(true);
    expect(isInVatLock('2026-10-01', lock)).toBe(false);
  });

  it('a ledger row sent as a local-midnight instant still counts as its own day in the transfer look-up', () => {
    const line = { date: '2026-11-10', amount: 50, direction: 'out' as const };
    const near = new Date(2026, 10, 12).toISOString();
    const far = new Date(2026, 10, 14).toISOString();
    expect(findTransferLookalike(line, [tx({ id: 'a', Debit: 50, date: near as unknown as string })], 3)?.id).toBe('a');
    expect(findTransferLookalike(line, [tx({ id: 'b', Debit: 50, date: far as unknown as string })], 3)).toBeNull();
  });

  it('addDays crosses the year end by calendar arithmetic', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  });
});
