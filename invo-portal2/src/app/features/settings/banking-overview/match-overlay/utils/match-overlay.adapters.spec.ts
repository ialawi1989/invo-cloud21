import { describe, it, expect } from 'vitest';

import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { ledgerLines, ledgerSideAndMinor, modalStatementLines, pageStatementLines } from './match-overlay.adapters';

const tx = (id: string, over: Partial<ReconciliationTransaction> = {}): ReconciliationTransaction => ({
  id, reference: 'Invoice Payment', referenceId: null, referenceNumber: `R-${id}`, transactionDetails: 'Ali', date: '2026-11-05',
  Debit: 0, Credit: 0, reconcile: false, ...over,
} as ReconciliationTransaction);

const base = { amountMode: 'split' as const, debitCol: 'Debit', creditCol: 'Credit', amountCol: null, dateCol: 'Date', referenceCol: 'Ref', afterDecimal: 3 };

describe('pageStatementLines', () => {
  describe('separate Debit / Credit columns', () => {
    const rows = [
      { Date: '2026-11-05', Ref: 'A', Debit: '', Credit: '100.000', Note: 'deposit', __amount: '100' },
      { Date: '2026-11-06', Ref: 'B', Debit: '25.500', Credit: '', Note: 'fee', __amount: '25.5' },
      { Date: '2026-11-07', Ref: 'C', Debit: '', Credit: '', Note: 'blank', __amount: '0' },
    ];
    const lines = pageStatementLines({ ...base, rows });

    it('a Credit amount is a statement Credit; a Debit amount is a statement Debit; neither is no side and no size', () => {
      expect(lines.map(l => [l.side, l.minor])).toEqual([['credit', 100000], ['debit', 25500], [null, 0]]);
    });
    it('reads the date, the reference and a short description of the remaining cells', () => {
      expect(lines[0]).toMatchObject({ dateIso: '2026-11-05', reference: 'A', description: 'deposit' });
    });
    it('hands back the very row objects it was given', () => {
      expect(lines.every((l, i) => l.row === rows[i])).toBe(true);
    });
    it('both columns filled: the bigger one names the side, the size is the difference', () => {
      const [l] = pageStatementLines({ ...base, rows: [{ Date: '2026-11-05', Ref: '', Debit: '30.000', Credit: '100.000' }] });
      expect(l).toMatchObject({ side: 'credit', minor: 70000 });
    });
  });

  describe('one amount column', () => {
    const one = { ...base, amountMode: 'single' as const, debitCol: null, creditCol: null, amountCol: 'Amount' };

    it('a column that carries negatives is signed: a negative is a statement Debit, a positive a statement Credit', () => {
      const lines = pageStatementLines({ ...one, rows: [{ Date: '2026-11-05', Ref: '', Amount: '100.000' }, { Date: '2026-11-05', Ref: '', Amount: '-1.500' }] });
      expect(lines.map(l => [l.side, l.minor])).toEqual([['credit', 100000], ['debit', 1500]]);
    });
    it('a column with no negatives has NO side (unsigned): the user must confirm each manual match', () => {
      const lines = pageStatementLines({ ...one, rows: [{ Date: '2026-11-05', Ref: '', Amount: '100.000' }, { Date: '2026-11-05', Ref: '', Amount: '5.000' }] });
      expect(lines.map(l => l.side)).toEqual([null, null]);
      expect(lines.map(l => l.minor)).toEqual([100000, 5000]);
    });
    it('thousands separators and parentheses follow the engine\'s own amount reading', () => {
      const [l] = pageStatementLines({ ...one, rows: [{ Date: '2026-11-05', Ref: '', Amount: '1,250.500' }, { Date: '2026-11-05', Ref: '', Amount: '(2.000)' }] });
      expect(l.minor).toBe(1250500);
    });
  });

  it('an unreadable or missing date is null (the picker puts it last)', () => {
    const lines = pageStatementLines({ ...base, rows: [{ Date: 'soon', Ref: '', Debit: '', Credit: '1.000' }, { Ref: '', Debit: '', Credit: '1.000' }] });
    expect(lines.map(l => l.dateIso)).toEqual([null, null]);
  });

  it('identical statement lines get distinct keys, and the keys do not change on a second read', () => {
    const rows = [{ Date: '2026-11-05', Ref: 'X', Debit: '', Credit: '5.000' }, { Date: '2026-11-05', Ref: 'X', Debit: '', Credit: '5.000' }];
    const a = pageStatementLines({ ...base, rows });
    const b = pageStatementLines({ ...base, rows: rows.map(r => ({ ...r })) });
    expect(a[0].key).not.toBe(a[1].key);
    expect(a.map(l => l.key)).toEqual(b.map(l => l.key));
  });

  it('the money is in minor units of the company decimals (2 decimals here)', () => {
    const [l] = pageStatementLines({ ...base, afterDecimal: 2, rows: [{ Date: '2026-11-05', Ref: '', Debit: '', Credit: '1.235' }] });
    expect(l.minor).toBe(124);
  });

  it('derived columns (starting with __) never appear in the description', () => {
    const [l] = pageStatementLines({ ...base, rows: [{ Date: '2026-11-05', Ref: '', Debit: '', Credit: '1', __amount: '1', Memo: 'hello' }] });
    expect(l.description).toBe('hello');
  });
});

describe('ledgerLines', () => {
  it('a ledger Debit row is a ledger Debit, a Credit row a ledger Credit; the size is its amount in minor units', () => {
    expect(ledgerSideAndMinor(tx('a', { Debit: 60.5 }), 3)).toEqual({ side: 'debit', minor: 60500 });
    expect(ledgerSideAndMinor(tx('b', { Credit: 12.25 }), 3)).toEqual({ side: 'credit', minor: 12250 });
    expect(ledgerSideAndMinor(tx('c'), 3)).toEqual({ side: 'credit', minor: 0 });
  });

  it('traces each engine row to its ledger row by id, keeping the same row object', () => {
    const rows = [{ __id: 'a', Reference: 'x' }, { __id: 'b', Reference: 'y' }];
    const out = ledgerLines(rows, '__id', [tx('a', { Debit: 1 }), tx('b', { Credit: 2, reconcile: true })], 3);
    expect(out.map(l => [l.key, l.side, l.minor, l.taggedElsewhere])).toEqual([['a', 'debit', 1000, false], ['b', 'credit', 2000, true]]);
    expect(out[0].row).toBe(rows[0]);
    expect(out[0]).toMatchObject({ dateIso: '2026-11-05', reference: 'R-a', description: 'Invoice Payment · Ali' });
  });

  it('a row that cannot be traced to the ledger is left out (it cannot be matched by hand)', () => {
    expect(ledgerLines([{ __id: 'ghost' }], '__id', [tx('a')], 3)).toEqual([]);
  });

  it('a ledger row already in a period is marked', () => {
    expect(ledgerLines([{ __id: 'a' }], '__id', [tx('a', { Debit: 1, reconcile: true })], 3)[0].taggedElsewhere).toBe(true);
  });
});

describe('modalStatementLines', () => {
  const rows = [
    { Reference: 'A', Amount: '100.000', Date: '2026-11-05', Description: 'in' },
    { Reference: 'B', Amount: '-25.500', Date: '2026-11-06', Description: 'out' },
  ];
  it('signed: a positive amount is a statement Credit and a negative one a statement Debit', () => {
    expect(modalStatementLines(rows, true, 3).map(l => [l.side, l.minor])).toEqual([['credit', 100000], ['debit', 25500]]);
  });
  it('unsigned: no side', () => {
    expect(modalStatementLines(rows, false, 3).map(l => l.side)).toEqual([null, null]);
  });
  it('carries the date, reference and description, and the row itself', () => {
    const [l] = modalStatementLines(rows, true, 3);
    expect(l).toMatchObject({ dateIso: '2026-11-05', reference: 'A', description: 'in' });
    expect(l.row).toBe(rows[0]);
  });
  it('a zero amount has size 0 (it cannot be matched by hand)', () => {
    expect(modalStatementLines([{ Reference: '', Amount: '0', Date: '' }], true, 3)[0]).toMatchObject({ minor: 0, side: null, dateIso: null });
  });
});
