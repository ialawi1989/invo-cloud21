import { describe, expect, it, vi } from 'vitest';
import { ImportWizardConfig } from '@shared/components/import-wizard/models/import-wizard.types';
import { EntityImportExportData, openEntityImport } from './entity-import';

function open(data: Partial<EntityImportExportData>) {
  let cfg!: ImportWizardConfig;
  const modal: any = { open: (_c: any, o: any) => { cfg = o.data; return { afterClosed: async () => undefined }; } };
  const full: EntityImportExportData = {
    template: [['name', 'phone']], templateFile: 't', title: 'T', requiredNotes: [],
    mapRow: r => (r[0] ? { name: r[0], phone: r[1] } : null),
    progress: async () => ({ success: true }),
    import: async () => ({ success: true, data: {} }),
    export: async () => undefined,
    ...data,
  };
  return openEntityImport(modal, full).then(() => cfg);
}

describe('openEntityImport', () => {
  it('offers update/skip and a dry-run check; sends { rows, options }', async () => {
    const importFn = vi.fn(async (_b: any) => ({ success: true, data: { created: 1, updated: 1, skipped: 0, failed: 0, errors: [] } }));
    const cfg = await open({ import: importFn });
    expect(cfg.existing?.default).toBe('update');

    const rows = [{ c0: 'Ali', c1: '1' }, { c0: 'Sara', c1: '2' }];
    const checked = await cfg.check!(rows, { lines: [1, 2, 3, 4, 5], mode: '', skipDuplicates: false, onExisting: 'skip', emptyCells: 'keep' });
    expect(importFn).toHaveBeenLastCalledWith({
      rows: [{ name: 'Ali', phone: '1' }, { name: 'Sara', phone: '2' }],
      options: { onExisting: 'skip', dryRun: true },
    });
    expect(checked.ok && checked.result).toMatchObject({ created: 1, updated: 1, total: 2 });

    await cfg.submit(rows, { lines: [1, 2, 3, 4, 5], mode: '', skipDuplicates: false, onExisting: 'update', emptyCells: 'keep' });
    expect(importFn.mock.calls.at(-1)![0].options).toEqual({ onExisting: 'update', dryRun: false });
  });

  it('turns a rejected request into a wizard error and keeps backend row errors', async () => {
    const bad = await open({ import: async () => { throw { error: { msg: 'boom' } }; } });
    expect(await bad.submit([{ c0: 'A', c1: '1' }], { lines: [1, 2, 3, 4, 5], mode: '', skipDuplicates: false, onExisting: 'update', emptyCells: 'keep' }))
      .toEqual({ ok: false, msg: 'boom' });

    const withErrors = await open({
      import: async () => ({ success: true, data: { created: 0, updated: 0, skipped: 0, failed: 1, errors: [{ row: 1, name: 'A', error: 'phone is required' }] } }),
    });
    const res: any = await withErrors.submit([{ c0: 'A', c1: '' }], { lines: [1, 2, 3, 4, 5], mode: '', skipDuplicates: false, onExisting: 'update', emptyCells: 'keep' });
    expect(res.result.errors).toEqual([{ row: 1, name: 'A', error: 'phone is required', section: undefined }]);
  });
});

describe('entity import error rows', () => {
  it('reports the file line of a failed row even when invalid rows were dropped before the request', async () => {
    // mapRow drops the nameless row (file line 2), so the server's "row 2" is file line 3
    const cfg = await open({
      import: async () => ({ success: true, data: { created: 1, failed: 1, errors: [{ row: 2, name: 'C', error: 'boom' }] } }),
    });
    const res: any = await cfg.submit(
      [{ c0: 'A', c1: '1' }, { c0: '', c1: '2' }, { c0: 'C', c1: '3' }],
      { lines: [1, 2, 3], mode: '', skipDuplicates: false, onExisting: 'update', emptyCells: 'keep' });
    expect(res.result.errors[0]).toMatchObject({ name: 'C', row: 3 });
  });
});
