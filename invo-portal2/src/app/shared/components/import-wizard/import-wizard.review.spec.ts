import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ImportWizardComponent } from './import-wizard.component';
import { ImportWizardConfig } from './models/import-wizard.types';

const counts = { total: 2, created: 1, updated: 1, successful: 2, failed: 1, skipped: 0 };

function setup(over: Partial<ImportWizardConfig> = {}) {
  const check = vi.fn(async (_rows: unknown, _opts: unknown) => ({ ok: true, result: { ...counts, errors: [{ row: 2, name: 'B', error: 'Barcode is already used' }] } }));
  const submit = vi.fn(async (_rows: unknown, _opts: unknown) => ({ ok: true, result: counts }));
  const config: ImportWizardConfig = {
    columns: [{ key: 'name', label: 'Name' }],
    templateRows: [['Name'], ['A']],
    templateName: 't',
    existing: { default: 'update' },
    check,
    submit,
    ...over,
  };
  const ref = { dismiss: vi.fn(), close: vi.fn(), setResult: vi.fn() };
  TestBed.configureTestingModule({
    imports: [ImportWizardComponent],
    providers: [provideTranslateService(), { provide: MODAL_DATA, useValue: config }, { provide: MODAL_REF, useValue: ref }],
  });
  const cmp = TestBed.createComponent(ImportWizardComponent).componentInstance;
  cmp.onPasteChange('Name\nA\nB');
  return { cmp, check, submit };
}

describe('ImportWizard review step', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('lists a Review step between Options and Import when the config has a check', () => {
    const { cmp } = setup();
    expect(cmp.stepperItems().map(s => s.key)).toEqual(['upload', 'preview', 'options', 'review', 'importing', 'complete']);
  });

  it('runs the dry run after the options, writes nothing, and imports only on confirm', async () => {
    const { cmp, check, submit } = setup();
    cmp.onExisting.set('skip');
    cmp.continueFromPreview();
    expect(cmp.step()).toBe('options');

    cmp.startImport();
    await vi.waitFor(() => expect(cmp.step()).toBe('review'));
    expect(check).toHaveBeenCalledOnce();
    expect(check.mock.calls[0][1]).toMatchObject({ onExisting: 'skip' });
    expect(submit).not.toHaveBeenCalled();
    expect(cmp.checkResult()?.errors?.[0]).toMatchObject({ row: 2, error: 'Barcode is already used' });

    cmp.confirmImport();
    await vi.waitFor(() => expect(cmp.step()).toBe('complete'));
    expect(submit).toHaveBeenCalledOnce();
    expect(cmp.splitCounts()).toBe(true);
  });

  it('stays on Options and shows the message when the dry run fails', async () => {
    const { cmp, submit } = setup({ check: vi.fn(async (_r: unknown, _o: unknown) => ({ ok: false, msg: 'An import is running' })) });
    cmp.continueFromPreview();
    cmp.startImport();
    await vi.waitFor(() => expect(cmp.errorMsg()).toBe('An import is running'));
    expect(cmp.step()).toBe('options');
    expect(submit).not.toHaveBeenCalled();
  });

  it('Back from Review returns to Options', async () => {
    const { cmp } = setup();
    cmp.continueFromPreview();
    cmp.startImport();
    await vi.waitFor(() => expect(cmp.step()).toBe('review'));
    cmp.backFromReview();
    expect(cmp.step()).toBe('options');
  });

  it('without a check the wizard goes straight to Import (no Review step)', async () => {
    const { cmp, submit } = setup({ check: undefined });
    expect(cmp.stepperItems().some(s => s.key === 'review')).toBe(false);
    cmp.continueFromPreview();
    cmp.startImport();
    await vi.waitFor(() => expect(cmp.step()).toBe('complete'));
    expect(submit).toHaveBeenCalledOnce();
  });
});
