import { describe, expect, it } from 'vitest';
import { parseImportLineRows } from './doc-import-lines-modal.component';

const t = (k: string, p?: any) => `${k}|${p?.row}|${p?.field ?? ''}`;

describe('parseImportLineRows', () => {
  it('reports every unusable row with its file row instead of silently defaulting', () => {
    const { ok, bad } = parseImportLineRows([
      ['Milk', '111', 2, 1.5, 0],     // ok
      ['Eggs', '', 1, 1, 0],          // no barcode
      ['Tea', '222', 'abc', 1, 0],    // qty not a number
      ['Jam', '333', 1, -2, 0],       // negative price
      ['Rice', '444', 1, 1, 'x'],     // discount not a number
      ['Salt', '555', '', '', ''],    // blanks keep the defaults
      ['', '', '', '', ''],           // empty row ignored
    ], t);
    expect(ok.map(l => [l.barcode, l.qty, l.price, l.discountTotal])).toEqual([['111', 2, 1.5, 0], ['555', 1, null, 0]]);
    expect(bad).toEqual([
      'DOC_IMPORT.ROW_NO_BARCODE|3|',
      'DOC_IMPORT.ROW_BAD_NUMBER|4|qty',
      'DOC_IMPORT.ROW_NEGATIVE|5|price',
      'DOC_IMPORT.ROW_BAD_NUMBER|6|discount',
    ]);
  });
});
