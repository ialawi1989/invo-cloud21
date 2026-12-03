import { describe, expect, it } from 'vitest';
import { importErrorsToCsv, toImportResult } from './import-result';

describe('toImportResult', () => {
  it('maps counts, errors (legacy productName too) and sections', () => {
    const r = toImportResult({
      success: true,
      data: {
        created: 80, updated: 10, skipped: 0, failed: 10,
        errors: [{ productName: 'Laptop', error: 'Barcode is already used', row: 4 }, { name: 'X', error: 'bad', section: 'products' }],
        sections: [{ key: 'products', created: 80, updated: 10, skipped: 0, failed: 10 }],
      },
    }, 100);
    expect(r.ok).toBe(true);
    expect(r.result).toMatchObject({ total: 100, created: 80, updated: 10, successful: 90, failed: 10 });
    expect(r.result!.errors![0]).toEqual({ row: 4, name: 'Laptop', error: 'Barcode is already used', section: undefined });
    expect(r.result!.sections![0].key).toBe('products');
  });

  it('is a failure with the backend message when success is false', () => {
    expect(toImportResult({ success: false, msg: 'nope' }, 3)).toEqual({ ok: false, msg: 'nope' });
  });

  it('quotes csv cells', () => {
    expect(importErrorsToCsv([{ row: 2, name: 'A "b"', error: 'x, y' }])).toBe('"Row","Name","Section","Reason"\n"2","A ""b""","","x, y"');
  });
});

describe('toImportResult line mapping', () => {
  it('maps error rows (positions in the request) back to the file line', () => {
    // rows 2 and 5 of the file were removed/invalid, so the request held file lines 1,3,4,6
    const r = toImportResult({ success: true, data: { created: 3, errors: [{ name: 'X', error: 'e', row: 3 }, { name: 'Y', error: 'e', row: 4 }] } }, 4, {}, [1, 3, 4, 6]);
    expect(r.result!.errors!.map(e => e.row)).toEqual([4, 6]);
  });

  it('keeps the row when no lines are given or the row is out of range', () => {
    const r = toImportResult({ success: true, data: { errors: [{ name: 'X', error: 'e', row: 9 }] } }, 1, {}, [1]);
    expect(r.result!.errors![0].row).toBe(9);
  });
});
