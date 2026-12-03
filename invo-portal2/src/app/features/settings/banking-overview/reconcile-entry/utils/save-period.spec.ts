import { describe, it, expect } from 'vitest';

import { MatchedPair } from '../../pages/file-reconciliation/utils/file-reconciliation-engine';
import { parseMt940 } from '../../pages/file-reconciliation/utils/file-reconciliation-mt940';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import {
  BOOKS_ID_KEY, buildSavePayload, lastStatementDate, matchedLedgerRows, rangeMissesPeriod, rowsToSend, splitRows, tickedTotal, validateSave,
} from './save-period';

const tx = (id: string, over: Partial<ReconciliationTransaction> = {}): ReconciliationTransaction => ({
  id, reference: 'Expense', referenceId: null, referenceNumber: id, transactionDetails: '', date: '2026-11-10',
  Debit: 0, Credit: 5, reconcile: false, isChanged: false, ...over,
} as ReconciliationTransaction);

const pair = (id: string): MatchedPair => ({ file1: { Amount: '5' }, file2: { [BOOKS_ID_KEY]: id, Amount: '5' }, matchedBy: 'amount-date' });

describe('matchedLedgerRows: matches traced back to ledger rows', () => {
  const books = [tx('a'), tx('b'), tx('c')];
  it('returns each ledger row once, in match order', () => {
    const r = matchedLedgerRows([pair('b'), pair('a'), pair('b')], books);
    expect(r.rows.map(x => x.id)).toEqual(['b', 'a']);
    expect(r.unresolved).toBe(0);
  });
  it('counts a match whose ledger row cannot be found, and never invents one', () => {
    const r = matchedLedgerRows([pair('a'), pair('zzz'), { ...pair('a'), file2: { Amount: '1' } }], books);
    expect(r.rows.map(x => x.id)).toEqual(['a']);
    expect(r.unresolved).toBe(2);
  });
  it('nothing matched, nothing returned', () => {
    expect(matchedLedgerRows([], books)).toEqual({ rows: [], unresolved: 0 });
  });
});

describe('splitRows: inside, outside, already reconciled', () => {
  const split = (rows: ReconciliationTransaction[]) => splitRows(rows, '2026-11-01', '2026-11-30');
  it.each([
    ['inside', tx('x', { date: '2026-11-10' }), 'inside'],
    ['on the first day', tx('x', { date: '2026-11-01' }), 'inside'],
    ['on the last day', tx('x', { date: '2026-11-30' }), 'inside'],
    ['the day before', tx('x', { date: '2026-10-31' }), 'outside'],
    ['the day after', tx('x', { date: '2026-12-01' }), 'outside'],
    ['no readable date', tx('x', { date: null as unknown as string }), 'outside'],
    ['already in a period', tx('x', { date: '2026-11-10', reconcile: true }), 'reconciled'],
    ['already in a period AND outside', tx('x', { date: '2025-01-01', reconcile: true }), 'reconciled'],
  ] as const)('%s', (_n, row, where) => {
    const s = split([row]);
    expect({ inside: s.inside.length, outside: s.outside.length, reconciled: s.reconciled.length }).toEqual({
      inside: where === 'inside' ? 1 : 0, outside: where === 'outside' ? 1 : 0, reconciled: where === 'reconciled' ? 1 : 0,
    });
  });
  it('a server date-time is read as its calendar day, not cut at the T', () => {
    const lastDay = new Date(2026, 10, 30).toISOString();           // 30 Nov at local midnight, as the server sends it
    const dayAfter = new Date(2026, 11, 1).toISOString();
    expect(split([tx('a', { date: lastDay as unknown as string })]).inside).toHaveLength(1);
    expect(split([tx('b', { date: dayAfter as unknown as string })]).outside).toHaveLength(1);
  });
});

describe('rowsToSend', () => {
  const s = splitRows([tx('in', { date: '2026-11-10' }), tx('out', { date: '2026-12-10' }), tx('rec', { reconcile: true })], '2026-11-01', '2026-11-30');
  it('by default the outside rows stay in (a warning, not a block); already-reconciled rows are never sent', () => {
    expect(rowsToSend(s, false).map(r => r.id)).toEqual(['in', 'out']);
  });
  it('when the user leaves them out, only the inside rows go', () => {
    expect(rowsToSend(s, true).map(r => r.id)).toEqual(['in']);
  });
});

describe('rangeMissesPeriod: the loaded ledger range must cover the period', () => {
  const range = { from: '2026-09-01', to: '2026-11-30' };
  it.each([
    ['covers it', '2026-10-01', '2026-11-30', false],
    ['exactly the same', '2026-09-01', '2026-11-30', false],
    ['starts earlier than the range', '2026-08-31', '2026-11-30', true],
    ['ends later than the range', '2026-10-01', '2026-12-01', true],
    ['no end date yet', '2026-10-01', '', false],
  ])('%s', (_n, from, to, expected) => expect(rangeMissesPeriod(range, from, to)).toBe(expected));
  it('no range, nothing to compare', () => expect(rangeMissesPeriod(null, '2026-10-01', '2026-11-30')).toBe(false));
});

describe('tickedTotal: what the server stores as the period total', () => {
  it('money in minus money out, by size', () => {
    expect(tickedTotal([tx('a', { Debit: 10, Credit: 0 }), tx('b', { Debit: 0, Credit: 3.5 }), tx('c', { Debit: 0, Credit: -2 })])).toBe(4.5);          // 10 - 3.5 - |-2|
  });
  it('strings from the server are numbers', () => {
    expect(tickedTotal([tx('a', { Debit: '12.500' as unknown as number, Credit: 0 })])).toBe(12.5);
  });
});

describe('validateSave: the form\'s own rules', () => {
  const ok = { accountId: 'bank-1', from: '2026-11-01', to: '2026-11-30', closingBalance: 100, rows: [tx('a')] };
  it('a complete save is ready', () => expect(validateSave(ok)).toEqual([]));
  it.each([
    ['to before from', { to: '2026-10-31' }, ['TO_BEFORE_FROM']],
    ['to equal to from is fine', { to: '2026-11-01' }, []],
    ['no end date', { to: '' }, ['NO_TO']],
    ['no start date', { from: '' }, ['NO_FROM']],
    ['closing balance zero', { closingBalance: 0 }, ['CLOSING_NOT_POSITIVE']],
    ['closing balance negative', { closingBalance: -5 }, ['CLOSING_NOT_POSITIVE']],
    ['closing balance empty', { closingBalance: null }, ['CLOSING_NOT_POSITIVE']],
    ['smallest positive closing balance', { closingBalance: 0.001 }, []],
    ['nothing to save', { rows: [] }, ['NO_ROWS']],
  ] as const)('%s', (_n, over, expected) => {
    expect(validateSave({ ...ok, ...over } as never)).toEqual(expected);
  });
});

describe('buildSavePayload: exactly what the reconciliation form sends for a draft', () => {
  const rows = [tx('a', { Debit: 10, Credit: 0, reference: 'Invoice Payment' }), tx('b', { Debit: 0, Credit: 3, reference: 'Expense' })];
  const payload = buildSavePayload({ accountId: 'bank-1', from: '2026-11-01', to: '2026-11-30', closingBalance: 123.456, rows });

  it('has the form\'s fields: no id, in-progress, an empty attachment list, dates as yyyy-MM-dd', () => {
    expect(payload).toMatchObject({
      id: '', accountId: 'bank-1', from: '2026-11-01', to: '2026-11-30', closingBalance: 123.456, status: 'in-progress', attachment: [],
    });
    expect(typeof payload.from).toBe('string');
    expect(typeof payload.to).toBe('string');
  });
  it('sends only the given rows, all ticked, with what the server reads (id, reference, Debit, Credit)', () => {
    expect(payload.transactions.map(t => t.id)).toEqual(['a', 'b']);
    expect(payload.transactions.every(t => t.reconcile === true)).toBe(true);
    expect(payload.transactions[0]).toMatchObject({ id: 'a', reference: 'Invoice Payment', Debit: 10, Credit: 0 });
    expect(payload.transactions[1]).toMatchObject({ id: 'b', reference: 'Expense', Debit: 0, Credit: 3 });
  });
  it('does not mutate the rows it was given', () => {
    const row = tx('c', { reconcile: false });
    buildSavePayload({ accountId: 'x', from: '2026-11-01', to: '2026-11-30', closingBalance: 1, rows: [row] });
    expect(row.reconcile).toBe(false);
  });
  it('the closing balance is a number even when typed as text', () => {
    expect(buildSavePayload({ accountId: 'x', from: '2026-11-01', to: '2026-11-30', closingBalance: '55.5' as unknown as number, rows }).closingBalance).toBe(55.5);
  });
});

describe('lastStatementDate', () => {
  it('is the newest valid date', () => expect(lastStatementDate(['2026-11-03', '2026-11-30', '', 'x', '2026-11-12'])).toBe('2026-11-30'));
  it('is empty when there is none', () => expect(lastStatementDate(['', 'x'])).toBe(''));
});

describe('MT940 closing balance (:62F:) for the prefill', () => {
  const stmt = (closing: string) => [':20:S', ':25:BH00BBKU00100000000000', ':28C:1/1', ':60F:C261030BHD0,000',
    ':61:2611011101C129,096NTRFNONREF//601FIO263050064', ':86:x', closing, '-'].join('\r\n');
  it('is read in major units for a credit balance', () => {
    expect(parseMt940(stmt(':62F:C261101BHD672,033')).closingBalance).toBe(672.033);
  });
  it('a debit balance is negative', () => {
    expect(parseMt940(stmt(':62F:D261101BHD10,500')).closingBalance).toBe(-10.5);
  });
  it('the LAST statement wins', () => {
    const two = [stmt(':62F:C261101BHD1,000'), stmt(':62F:C261102BHD2,000')].join('\r\n');
    expect(parseMt940(two).closingBalance).toBe(2);
  });
  it('is absent when the file has none', () => {
    expect(parseMt940(stmt(':62F:C261101BHD0,000').replace(':62F:C261101BHD0,000', '')).closingBalance).toBeUndefined();
  });
});
