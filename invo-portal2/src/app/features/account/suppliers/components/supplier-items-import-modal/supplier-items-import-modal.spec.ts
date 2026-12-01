import { describe, expect, it } from 'vitest';
import { parseSupplierItemRows } from './supplier-items-import-modal.component';

describe('parseSupplierItemRows', () => {
  it('accounts for every row with its file row and reason', () => {
    const { lines, errors } = parseSupplierItemRows([
      ['A1', 'S1', 5, 2.5],
      ['', 'S2', 1, 1],
      ['A1', 'S3', 1, 1],
      ['B2', 'S4', 'x', 1],
      ['C3', 'S5', 1, -4],
      ['D4', '', '', ''],
      [],
    ]);
    expect(lines.map(l => [l.barcode, l.row, l.minimumOrder, l.unitCost])).toEqual([['A1', 2, 5, 2.5], ['D4', 7, 0, 0]]);
    expect(errors.map(e => [e.row, e.reason])).toEqual([
      [3, 'Barcode is required'],
      [4, 'Barcode is already on row 2'],
      [5, 'Minimum order must be a number of 0 or more'],
      [6, 'Unit cost must be a number of 0 or more'],
    ]);
  });
});
