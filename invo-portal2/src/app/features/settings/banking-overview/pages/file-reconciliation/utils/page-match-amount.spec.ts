import { describe, it, expect } from 'vitest';

import { ColumnMapping, CsvRow, reconcile } from './file-reconciliation-engine';
import { amountLayout, hasNegativeAmounts, withAbsoluteAmount } from './page-match-amount';

const ledger: CsvRow[] = [{ Reference: '', Amount: '1.5', Date: '2026-11-11' }];   // the page's books side: always unsigned
const booksMap: ColumnMapping = { referenceCol: 'Reference', amountCol: 'Amount', dateCol: 'Date' };

describe('amountLayout: the three statement layouts', () => {
  const negatives: CsvRow[] = [{ Date: '2026-11-11', Amount: '-1.500' }, { Date: '2026-11-12', Amount: '2.000' }];
  const positives: CsvRow[] = [{ Date: '2026-11-11', Amount: '1.500' }, { Date: '2026-11-12', Amount: '2.000' }];
  it.each([
    ['separate Debit / Credit columns', 'split' as const, negatives, 'Amount', 'split'],
    ['single column, all positive', 'single' as const, positives, 'Amount', 'single-unsigned'],
    ['single column, with negatives', 'single' as const, negatives, 'Amount', 'single-signed'],
    ['single column not chosen yet', 'single' as const, negatives, null, 'single-unsigned'],
    ['single column, empty file', 'single' as const, [], 'Amount', 'single-unsigned'],
  ])('%s', (_n, mode, rows, col, expected) => {
    expect(amountLayout(mode, rows, col)).toBe(expected);
  });
});

describe('hasNegativeAmounts', () => {
  it.each([
    ['a minus sign', '-1.500', true],
    ['a thousands separator and a minus', '-1,250.500', true],
    ['a currency prefix with a minus', 'BHD -3.000', true],
    ['positive', '1.500', false],
    ['empty', '', false],
    ['zero', '0.000', false],
  ])('%s', (_n, cell, expected) => expect(hasNegativeAmounts([{ Amount: cell }], 'Amount')).toBe(expected));
  it('no column, no negatives', () => expect(hasNegativeAmounts([{ Amount: '-1' }], null)).toBe(false));
});

describe('withAbsoluteAmount', () => {
  it('adds the absolute amount and leaves every original cell alone', () => {
    const rows: CsvRow[] = [{ Date: '2026-11-11', Amount: '-1.500' }, { Date: '2026-11-12', Amount: '2.000' }, { Date: '', Amount: '' }];
    const out = withAbsoluteAmount(rows, 'Amount', '__amount');
    expect(out.map(r => r['__amount'])).toEqual(['1.5', '2', '0']);
    expect(out.map(r => r['Amount'])).toEqual(['-1.500', '2.000', '']);
    expect(rows[0]['__amount']).toBeUndefined();            // the input rows are not mutated
  });
});

describe('effect on matching (the engine is unchanged)', () => {
  const fee: CsvRow[] = [{ Date: '2026-11-11', Amount: '-1.500', Reference: '' }];
  const stmtMap: ColumnMapping = { referenceCol: null, amountCol: 'Amount', dateCol: 'Date' };

  it('BEFORE: a signed single column never matches the unsigned ledger by amount and date (the defect)', () => {
    const r = reconcile(fee, ledger, stmtMap, booksMap, 'amount-date', 0, 0);
    expect(r.matched).toHaveLength(0);
    expect(r.unmatchedFile1).toHaveLength(1);
  });

  it('AFTER: matching on the absolute amount finds it, so a created entry can move to Matched', () => {
    const rows = withAbsoluteAmount(fee, 'Amount', '__amount');
    const r = reconcile(rows, ledger, { ...stmtMap, amountCol: '__amount' }, booksMap, 'amount-date', 0, 0);
    expect(r.matched).toHaveLength(1);
    expect(r.unmatchedFile1).toHaveLength(0);
  });

  it('an all-positive single column already matched and is not touched', () => {
    const positive: CsvRow[] = [{ Date: '2026-11-11', Amount: '1.500', Reference: '' }];
    expect(amountLayout('single', positive, 'Amount')).toBe('single-unsigned');
    const r = reconcile(positive, ledger, stmtMap, booksMap, 'amount-date', 0, 0);
    expect(r.matched).toHaveLength(1);
  });

  it('the size, not the side, decides: a deposit and a withdrawal of the same size look alike (same as split columns today)', () => {
    const rows = withAbsoluteAmount([{ Date: '2026-11-11', Amount: '1.500', Reference: '' }], 'Amount', '__amount');
    const r = reconcile(rows, ledger, { ...stmtMap, amountCol: '__amount' }, booksMap, 'amount-date', 0, 0);
    expect(r.matched).toHaveLength(1);
  });
});
