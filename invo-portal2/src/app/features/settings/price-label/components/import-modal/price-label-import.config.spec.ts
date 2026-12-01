import { describe, expect, it, vi } from 'vitest';

import { buildPriceLabelImportConfig, buildPriceLabelOptionImportConfig } from './price-label-import.config';

const translate: any = { instant: (k: string) => k };
const ok = (data: any) => ({ success: true, data });
const opts = (mode: string) => ({ lines: [1, 2, 3, 4, 5], mode, skipDuplicates: false, onExisting: 'update' as const, emptyCells: 'keep' as const });

describe('price-label import config', () => {
  it('products: sends the mode and onExisting, maps the server result, and dry-runs via check()', async () => {
    const importPriceLabel = vi.fn().mockResolvedValue(ok({
      created: 1, updated: 1, skipped: 1, failed: 1,
      errors: [{ name: '999', error: 'No product has this barcode', row: 4 }],
    }));
    const cfg = buildPriceLabelImportConfig({ id: 'L1', name: 'VIP', service: { importPriceLabel } as any, translate });
    const rows = [{ price: '5', barcode: '111' }, { price: '6', barcode: '999' }];

    const checked = await cfg.check!(rows, opts('add_only'));
    expect(importPriceLabel).toHaveBeenCalledWith(expect.objectContaining({
      id: 'L1', mode: 'add_only', onExisting: 'skip', dryRun: true,
      products: [{ price: 5, barcode: '111' }, { price: 6, barcode: '999' }],
    }));
    expect(checked.result).toMatchObject({ created: 1, updated: 1, skipped: 1, failed: 1, total: 2 });
    expect(checked.result!.errors![0]).toMatchObject({ row: 4, name: '999' });

    await cfg.submit(rows, opts('add_update'));
    expect(importPriceLabel).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'add_update', onExisting: 'update', dryRun: false }));
  });

  it('options: keyed by name and a rejected request is a failure with the message', async () => {
    const importPriceLabelOptions = vi.fn().mockResolvedValue({ success: false, msg: 'Price Label Not Found' });
    const cfg = buildPriceLabelOptionImportConfig({ id: 'L1', name: 'VIP', service: { importPriceLabelOptions } as any, translate });
    const res = await cfg.submit([{ price: '2', name: 'Large' }], opts('override'));
    expect(importPriceLabelOptions).toHaveBeenCalledWith(expect.objectContaining({ options: [{ price: 2, name: 'Large' }], mode: 'override', dryRun: false }));
    expect(res).toEqual({ ok: false, msg: 'Price Label Not Found' });
  });
});
