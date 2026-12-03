import { describe, it, expect } from 'vitest';

import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { EntryDraft, EntryPrivileges, TaxOption } from '../models/create-entry.types';
import {
  addDays, allowedTypes, buildExpensePayload, buildJournalPayload, canCreateFor, computeExpenseTotal, dateIssue, defaultType,
  draftWarnings, expenseMinDate, expenseTotalMatches, findByAttributes, findTransferLookalike, initialReference, isInVatLock,
  isPlaceholderReference, lineFromModalRow, lineFromPageRow, offsetIssue, outsideRange, parseIsoDate, pickCreatedRow, roundTo,
  sanitizeReference, validateDraft, withCreatedRow,
} from './create-entry-rules';

const BOTH: EntryPrivileges = { expense: true, journal: true };
const D = 3;
const VAT10: TaxOption = { id: 'tax-1', name: 'VAT 10', taxPercentage: 10 };

const draft = (over: Partial<EntryDraft> = {}): EntryDraft => ({
  type: 'expense', direction: 'out', date: '2026-11-10', amount: 100, branchId: 'br-1', bankAccountId: 'bank-1',
  offsetAccountId: 'exp-1', paymentMethodId: 'pm-1', reference: 'REF-1', note: 'Bank fee', tax: null, supplierId: null,
  expenseNumber: 'EXP-0001', ...over,
});

const ctx = (over: Record<string, unknown> = {}) => ({
  privileges: BOTH, period: null, minDate: '', offset: { id: 'exp-1', name: 'Bank charges', type: 'Expense' },
  afterDecimal: D, ackTransfer: false, ...over,
});

const tx = (over: Partial<ReconciliationTransaction>): ReconciliationTransaction => ({
  id: 'x', reference: 'Expense', referenceId: null, referenceNumber: '', transactionDetails: '', date: '2026-11-10',
  Debit: 0, Credit: 0, reconcile: false, ...over,
} as ReconciliationTransaction);

describe('numbers and dates', () => {
  it('rounds like the server and survives junk', () => {
    expect(roundTo(1.2345, 3)).toBe(1.235);
    expect(roundTo(NaN, 3)).toBe(0);
  });
  it('parses only strict yyyy-MM-dd and cuts a date-time to its date', () => {
    expect(parseIsoDate('2026-11-10')).not.toBeNull();
    expect(parseIsoDate('2026-11-10T08:30:00Z')).not.toBeNull();
    expect(parseIsoDate('2026-02-30')).toBeNull();
    expect(parseIsoDate('2026-03-00')).toBeNull();
    expect(parseIsoDate('10/11/2026')).toBeNull();
    expect(parseIsoDate(null)).toBeNull();
  });
  it('adds days across a month end', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-11-10', -3)).toBe('2026-11-07');
    expect(addDays('nope', 1)).toBe('');
  });
});

describe('references: never NONREF / NONE / placeholders / empty', () => {
  it.each(['', '   ', 'NONREF', 'nonref', 'NONE', 'none', 'N/A', '-', '--', '—', '...', 'NOREF', 'null'])('treats %j as a placeholder', v => {
    expect(isPlaceholderReference(v)).toBe(true);
    expect(sanitizeReference(v)).toBe('');
  });
  it('keeps a real reference, trimmed', () => {
    expect(sanitizeReference('  601FIO263050064 ')).toBe('601FIO263050064');
    expect(sanitizeReference('NONREF-123')).toBe('NONREF-123');
  });
  it('pre-fills from the reference column first, then from the description (BBK preset)', () => {
    expect(initialReference('R-77', 'TRF 601FIO263050064')).toBe('R-77');
    expect(initialReference('', 'TRF 601FIO263050064 SALARY')).toBe('601FIO263050064');
    expect(initialReference('NONREF', 'TRF 601FPIO26306A0VF')).toBe('601FPIO26306A0VF');
    expect(initialReference('', 'Monthly charge')).toBe('');
  });
  it('validation refuses a placeholder reference, so it is never sent', () => {
    for (const reference of ['', 'NONREF', 'NONE', '-', 'N/A']) {
      expect(validateDraft(draft({ reference }), ctx())).toContain('NO_REFERENCE');
    }
    expect(validateDraft(draft({ reference: 'REF-1' }), ctx())).not.toContain('NO_REFERENCE');
  });
});

describe('statement lines', () => {
  it('modal: a signed negative amount is money out, positive is money in, unsigned is unknown', () => {
    const row = (Amount: string) => ({ Reference: 'R1', Amount, Date: '2026-11-10', Description: 'Fee' });
    expect(lineFromModalRow(row('-5.250'), true)).toMatchObject({ direction: 'out', amount: 5.25, date: '2026-11-10' });
    expect(lineFromModalRow(row('5.250'), true)).toMatchObject({ direction: 'in', amount: 5.25 });
    expect(lineFromModalRow(row('5.250'), false)).toMatchObject({ direction: null, amount: 5.25 });
  });
  it('modal: a date that is not a date is left empty for the user to choose', () => {
    expect(lineFromModalRow({ Reference: '', Amount: '1', Date: 'tuesday', Description: '' }, false).date).toBe('');
  });
  it('identical lines share a key, different ones do not', () => {
    const a = lineFromModalRow({ Reference: 'R1', Amount: '-5', Date: '2026-11-10', Description: 'Fee' }, true);
    const b = lineFromModalRow({ Reference: 'R1', Amount: '-5', Date: '2026-11-10', Description: 'Fee' }, true);
    const c = lineFromModalRow({ Reference: 'R1', Amount: '5', Date: '2026-11-10', Description: 'Fee' }, true);
    expect(a.key).toBe(b.key);
    expect(a.key).not.toBe(c.key);
  });

  const cols = { date: 'Date', reference: 'Ref', amount: 'Amount', debit: 'Debit', credit: 'Credit' };
  it('page: separate columns, debit is money out and credit is money in', () => {
    const out = lineFromPageRow({ Date: '2026-11-10', Ref: '', Debit: '12.500', Credit: '' }, cols, true, false);
    const inn = lineFromPageRow({ Date: '2026-11-10', Ref: '', Debit: '', Credit: '12.500' }, cols, true, false);
    expect(out).toMatchObject({ direction: 'out', amount: 12.5 });
    expect(inn).toMatchObject({ direction: 'in', amount: 12.5 });
  });
  it('page: one column is signed only when the file carries negatives', () => {
    expect(lineFromPageRow({ Date: '2026-11-10', Amount: '-3.000' }, cols, false, true)).toMatchObject({ direction: 'out', amount: 3 });
    expect(lineFromPageRow({ Date: '2026-11-10', Amount: '3.000' }, cols, false, true)).toMatchObject({ direction: 'in' });
    expect(lineFromPageRow({ Date: '2026-11-10', Amount: '3.000' }, cols, false, false).direction).toBeNull();
  });
  it('page: the description is every other cell, minus mapped columns and the synthetic one', () => {
    const l = lineFromPageRow({ Date: '2026-11-10', Ref: '', Amount: '3', Narration: 'TRF 601FIO263050064', Branch: 'MAIN', __amount: '3' }, cols, false, false, ['__amount']);
    expect(l.description).toBe('TRF 601FIO263050064 · MAIN');
  });
});

describe('types and privileges', () => {
  it('money out: expense (default) or journal; money in: journal only; unknown: both', () => {
    expect(allowedTypes('out', BOTH)).toEqual(['expense', 'journal']);
    expect(allowedTypes('in', BOTH)).toEqual(['journal']);
    expect(allowedTypes(null, BOTH)).toEqual(['expense', 'journal']);
    expect(defaultType('out', BOTH)).toBe('expense');
    expect(defaultType('in', BOTH)).toBe('journal');
  });
  it('a type the user may not add is hidden; with none, there is no Create entry', () => {
    expect(allowedTypes('out', { expense: false, journal: true })).toEqual(['journal']);
    expect(allowedTypes('out', { expense: true, journal: false })).toEqual(['expense']);
    expect(canCreateFor('out', { expense: false, journal: false })).toBe(false);
    expect(canCreateFor('in', { expense: true, journal: false })).toBe(false); // money in can only be a journal
    expect(defaultType('out', { expense: false, journal: false })).toBeNull();
  });
});

describe('date rules', () => {
  it('expense minimum date is the later of the opening-balance date and the day after the last VAT return', () => {
    expect(expenseMinDate({ openingBalanceDate: '2026-01-02T00:00:00.000Z', vatPaymentDate: '2026-09-30' })).toBe('2026-10-01');
    expect(expenseMinDate({ openingBalanceDate: '2026-12-01', vatPaymentDate: '2026-09-30' })).toBe('2026-12-01');
    expect(expenseMinDate({ openingBalanceDate: '2026-01-02' })).toBe('2026-01-02');
    expect(expenseMinDate({ vatPaymentDate: '2026-12-31' })).toBe('2027-01-01');
    expect(expenseMinDate(null)).toBe('');
  });
  it('payments and journals only get a warning inside a VAT-filed period, including the return day itself', () => {
    expect(isInVatLock('2026-09-30', { vatPaymentDate: '2026-09-30' })).toBe(true);
    expect(isInVatLock('2026-10-01', { vatPaymentDate: '2026-09-30' })).toBe(false);
    expect(isInVatLock('2026-09-01', null)).toBe(false);
    expect(draftWarnings({ type: 'journal', date: '2026-09-15' }, { vatPaymentDate: '2026-09-30' })).toEqual(['VAT_PERIOD']);
    expect(draftWarnings({ type: 'expense', date: '2026-09-15' }, { vatPaymentDate: '2026-09-30' })).toEqual([]);
  });
  it('modal: the date must be inside the period; expense: not before the lock date', () => {
    const period = { from: '2026-11-01', to: '2026-11-30' };
    expect(dateIssue('2026-10-31', { period })).toBe('DATE_OUTSIDE_PERIOD');
    expect(dateIssue('2026-12-01', { period })).toBe('DATE_OUTSIDE_PERIOD');
    expect(dateIssue('2026-11-01', { period })).toBeNull();
    expect(dateIssue('2026-11-30', { period })).toBeNull();
    expect(dateIssue('2026-09-30', { minDate: '2026-10-01' })).toBe('DATE_BEFORE_LOCK');
    expect(dateIssue('2026-10-01', { minDate: '2026-10-01' })).toBeNull();      // the lock date itself is allowed
    expect(dateIssue('', {})).toBe('NO_DATE');
  });
  it('page: any date is allowed, but outside the loaded range it is warned', () => {
    const loadedRange = { from: '2026-11-01', to: '2026-11-30' };
    expect(validateDraft(draft({ date: '2026-01-05' }), ctx())).toEqual([]);
    expect(draftWarnings({ type: 'expense', date: '2026-01-05' }, null, loadedRange)).toEqual(['OUTSIDE_LOADED_RANGE']);
    expect(outsideRange('2026-11-15', loadedRange)).toBe(false);
    expect(outsideRange('2026-11-15', null)).toBe(false);
  });
  it('the VAT lock only blocks expenses', () => {
    const c = ctx({ minDate: '2026-10-01' });
    expect(validateDraft(draft({ type: 'expense', date: '2026-09-15' }), c)).toContain('DATE_BEFORE_LOCK');
    expect(validateDraft(draft({ type: 'journal', date: '2026-09-15' }), c)).not.toContain('DATE_BEFORE_LOCK');
  });
});

describe('expense tax: the total must equal the statement amount', () => {
  it('no tax: the total is the amount', () => {
    expect(computeExpenseTotal(100, null, false, D)).toBe(100);
    expect(expenseTotalMatches(100, null, D)).toBe(true);
  });
  it('an inclusive tax is already inside the amount', () => {
    expect(computeExpenseTotal(100, VAT10, true, D)).toBe(100);
    expect(expenseTotalMatches(100, VAT10, D)).toBe(true);
  });
  it('an exclusive tax would be added on top, so the total would NOT equal the statement amount', () => {
    expect(computeExpenseTotal(100, VAT10, false, D)).toBe(110);
    expect(expenseTotalMatches(100, VAT10, D, false)).toBe(false);
  });
  it('compares after rounding with the company decimals', () => {
    expect(expenseTotalMatches(12.3456, VAT10, 3)).toBe(true);
    expect(computeExpenseTotal(12.3456, null, false, 3)).toBe(12.346);
  });
  it('the payload always sends a chosen tax as inclusive, so the stored total is the statement amount', () => {
    const p = buildExpensePayload(draft({ tax: VAT10 }), D) as any;
    expect(p.isInclusiveTax).toBe(true);
    expect(p.total).toBe(100);
    expect(p.lines[0]).toMatchObject({ isInclusiveTax: true, taxId: 'tax-1', taxPercentage: 10, total: 100, amount: 100, taxTotal: 9.091 });
  });
  it('with no tax the expense is not inclusive and carries no tax', () => {
    const p = buildExpensePayload(draft(), D) as any;
    expect(p.isInclusiveTax).toBe(false);
    expect(p.lines[0]).toMatchObject({ taxId: null, taxPercentage: 0, taxTotal: 0, total: 100 });
  });
});

describe('offset account', () => {
  it('the bank account itself is blocked', () => {
    expect(offsetIssue('bank-1', { id: 'bank-1', name: 'Main bank', type: 'Bank' })).toBe('same');
    expect(validateDraft(draft({ offsetAccountId: 'bank-1' }), ctx({ offset: { id: 'bank-1', name: 'Main bank', type: 'Bank' } }))).toContain('OFFSET_IS_BANK');
  });
  it('another bank or cash account looks like a transfer and needs an explicit acknowledgement', () => {
    expect(offsetIssue('bank-1', { id: 'bank-2', name: 'Second bank', type: 'Bank' })).toBe('bank-like');
    expect(offsetIssue('bank-1', { id: 'cash-1', name: 'Cash', type: 'Cash' })).toBe('bank-like');
    const other = { id: 'bank-2', name: 'Second bank', type: 'Bank' };
    expect(validateDraft(draft({ offsetAccountId: 'bank-2' }), ctx({ offset: other }))).toContain('TRANSFER_ACK');
    expect(validateDraft(draft({ offsetAccountId: 'bank-2' }), ctx({ offset: other, ackTransfer: true }))).toEqual([]);
  });
  it('an ordinary account passes silently', () => {
    expect(offsetIssue('bank-1', { id: 'exp-1', name: 'Charges', type: 'Expense' })).toBeNull();
    expect(offsetIssue('bank-1', null)).toBeNull();
  });
  it('finds a transfer leg already recorded on the other account (opposite side, same amount, near date)', () => {
    const line = { date: '2026-11-10', amount: 50, direction: 'out' as const };
    expect(findTransferLookalike(line, [tx({ id: 'a', Debit: 50, date: '2026-11-12' })], D)?.id).toBe('a');
    // the other side: money in here left the other account as a Credit
    expect(findTransferLookalike({ ...line, direction: 'in' }, [tx({ id: 'b', Credit: 50 })], D)?.id).toBe('b');
    // not a lookalike: same side, other amount, too far, already reconciled, opening balance
    expect(findTransferLookalike(line, [tx({ Credit: 50 })], D)).toBeNull();
    expect(findTransferLookalike(line, [tx({ Debit: 51 })], D)).toBeNull();
    expect(findTransferLookalike(line, [tx({ Debit: 50, date: '2026-11-20' })], D)).toBeNull();
    expect(findTransferLookalike(line, [tx({ Debit: 50, reconcile: true })], D)).toBeNull();
    expect(findTransferLookalike(line, [tx({ Debit: 50, reference: 'Opening Balance' })], D)).toBeNull();
  });
});

describe('validateDraft', () => {
  it('a complete expense is ready', () => {
    expect(validateDraft(draft(), ctx())).toEqual([]);
  });
  it('reports every missing piece', () => {
    const errors = validateDraft(draft({ amount: 0, branchId: '', offsetAccountId: '', paymentMethodId: '', date: '' }), ctx({ offset: null }));
    expect(errors).toEqual(expect.arrayContaining(['NO_AMOUNT', 'NO_BRANCH', 'NO_OFFSET', 'NO_METHOD', 'NO_DATE']));
  });
  it('a journal needs no payment method', () => {
    expect(validateDraft(draft({ type: 'journal', paymentMethodId: '' }), ctx())).toEqual([]);
  });
  it('money in cannot be an expense; an unknown direction blocks until chosen', () => {
    expect(validateDraft(draft({ direction: 'in' }), ctx())).toContain('TYPE_NOT_ALLOWED');
    expect(validateDraft(draft({ direction: null }), ctx())).toContain('NO_DIRECTION');
  });
  it('a type without its add privilege is refused', () => {
    expect(validateDraft(draft({ type: 'expense' }), ctx({ privileges: { expense: false, journal: true } }))).toContain('TYPE_NOT_ALLOWED');
    expect(validateDraft(draft({ type: 'journal' }), ctx({ privileges: { expense: true, journal: false } }))).toContain('TYPE_NOT_ALLOWED');
  });
});

describe('payloads', () => {
  it('expense: reference, number, note, offset account and a noon date', () => {
    const p = buildExpensePayload(draft({ supplierId: 'sup-1' }), D) as any;
    expect(p).toMatchObject({
      id: null, expenseNumber: 'EXP-0001', expenseDate: '2026-11-10 12:00', referenceNumber: 'REF-1', note: 'Bank fee',
      branchId: 'br-1', paymentMethodId: 'pm-1', supplierId: 'sup-1', customerId: null, total: 100,
    });
    expect(p.lines).toHaveLength(1);
    expect(p.lines[0]).toMatchObject({ accountId: 'exp-1', amount: 100 });
    expect('description' in p).toBe(false); // the server persists `note`, not `description`
  });
  it('journal money OUT: the bank line is a credit and the offset line a debit (ledger Credit)', () => {
    const p = buildJournalPayload(draft({ type: 'journal', direction: 'out' }), D) as any;
    const [bank, offset] = p.lines;
    expect(bank).toMatchObject({ accountId: 'bank-1', credit: 100, debit: 0, code: 'REF-1' });
    expect(offset).toMatchObject({ accountId: 'exp-1', debit: 100, credit: 0, code: '' });
  });
  it('journal money IN: the bank line is a debit and the offset line a credit (ledger Debit)', () => {
    const p = buildJournalPayload(draft({ type: 'journal', direction: 'in' }), D) as any;
    expect(p.lines[0]).toMatchObject({ accountId: 'bank-1', debit: 100, credit: 0 });
    expect(p.lines[1]).toMatchObject({ accountId: 'exp-1', credit: 100, debit: 0 });
  });
  it('journal: two balanced lines, saved as Open (never a draft), reference on the bank line', () => {
    const p = buildJournalPayload(draft({ type: 'journal' }), D) as any;
    expect(p.status).toBe('Open');
    expect(p.lines).toHaveLength(2);
    expect(p.lines.reduce((s: number, l: any) => s + l.debit - l.credit, 0)).toBe(0);
    expect(p).toMatchObject({ id: null, branchId: 'br-1', journalDate: '2026-11-10', reference: 'REF-1', notes: 'Bank fee' });
  });
  it('a placeholder reference never reaches a payload', () => {
    const e = buildExpensePayload(draft({ reference: 'NONREF' }), D) as any;
    const j = buildJournalPayload(draft({ type: 'journal', reference: 'NONE' }), D) as any;
    expect(e.referenceNumber).toBe('');
    expect(j.reference).toBe('');
    expect(j.lines[0].code).toBe('');
  });
});

describe('ledger look-ups', () => {
  it('an expense row is found by the returned id; a journal row by its journal id (the row id is the LINE id)', () => {
    const rows = [
      tx({ id: 'exp-9', reference: 'Expense' }),
      tx({ id: 'line-5', reference: 'Journal', referenceId: 'jrn-5' }),
    ];
    expect(pickCreatedRow('expense', 'exp-9', rows)?.id).toBe('exp-9');
    expect(pickCreatedRow('journal', 'jrn-5', rows)?.id).toBe('line-5');
    expect(pickCreatedRow('journal', 'line-5', rows)).toBeNull();
    expect(pickCreatedRow('expense', 'jrn-5', rows)).toBeNull();
    expect(pickCreatedRow('expense', '', rows)).toBeNull();
    // the right id but the wrong kind of row is not the entry
    expect(pickCreatedRow('expense', 'line-5', [tx({ id: 'line-5', reference: 'Journal' })])).toBeNull();
  });
  it('"Check ledger" matches kind, side, amount and reference, and ignores ids already on screen', () => {
    const c = { type: 'expense' as const, accountId: 'bank-1', branchId: 'br-1', date: '2026-11-10', amount: 100, direction: 'out' as const, reference: 'ref-1' };
    const rows = [
      tx({ id: 'ok', reference: 'Expense', Credit: 100, referenceNumber: 'REF-1 ' }),
      tx({ id: 'known', reference: 'Expense', Credit: 100, referenceNumber: 'REF-1' }),
      tx({ id: 'wrong-side', reference: 'Expense', Debit: 100, referenceNumber: 'REF-1' }),
      tx({ id: 'wrong-amount', reference: 'Expense', Credit: 99, referenceNumber: 'REF-1' }),
      tx({ id: 'wrong-ref', reference: 'Expense', Credit: 100, referenceNumber: 'OTHER' }),
      tx({ id: 'wrong-kind', reference: 'Journal', Credit: 100, referenceNumber: 'REF-1' }),
    ];
    expect(findByAttributes(c, rows, new Set(['known']), D).map(r => r.id)).toEqual(['ok']);
    expect(findByAttributes({ ...c, direction: 'in', type: 'journal' }, [tx({ id: 'j', reference: 'Journal', Debit: 100, referenceNumber: 'ref-1' })], new Set(), D).map(r => r.id)).toEqual(['j']);
  });
});

describe('form sheet: a created row is appended and ticked once', () => {
  it('appends the real row with reconcile and isChanged set', () => {
    const rows = [tx({ id: 'a' })];
    const next = withCreatedRow(rows, tx({ id: 'new' }));
    expect(next).toHaveLength(2);
    expect(next[1]).toMatchObject({ id: 'new', reconcile: true, isChanged: true });
  });
  it('ignores a row whose id is already there (same array back, nothing changes)', () => {
    const rows = [tx({ id: 'a', reconcile: false })];
    const next = withCreatedRow(rows, tx({ id: 'a' }));
    expect(next).toBe(rows);
    expect(next[0].reconcile).toBe(false);
  });
});
