import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { ParsedCsv } from '../pages/file-reconciliation/utils/file-reconciliation-csv';
import { EXTRACTED_COLUMN } from '../pages/file-reconciliation/utils/reference-extraction-plan';
import { ExtractReferencePanelComponent } from './extract-reference-panel.component';

const mk = (desc: string, ref = '') => ({ Date: '2026-11-01', Description: desc, Reference: ref, Amount: '5.000' });
const makeFile = (): ParsedCsv => ({
  headers: ['Date', 'Description', 'Reference', 'Amount'],
  rows: [mk('TRF 601FIO263050064'), mk('TRF 601FPIO26306A0VF', 'KEEP'), mk('charge')],
});

async function setup(file: ParsedCsv | null = makeFile(), referenceCol: string | null = 'Reference') {
  TestBed.configureTestingModule({ providers: [provideTranslateService({ fallbackLang: 'en' })] });
  const fixture = TestBed.createComponent(ExtractReferencePanelComponent);
  fixture.componentRef.setInput('file', file);
  fixture.componentRef.setInput('referenceCol', referenceCol);
  await fixture.whenStable();
  fixture.detectChanges();
  const c = fixture.componentInstance;
  const applied = vi.fn();
  const restored = vi.fn();
  c.extracted.subscribe(applied);
  c.restored.subscribe(restored);
  return { fixture, c, applied, restored, el: fixture.nativeElement as HTMLElement };
}

describe('ExtractReferencePanelComponent', () => {
  it('is closed until opened, then shows the hit rate and the preview', async () => {
    const { fixture, c, el } = await setup();
    expect(el.querySelector('.xr-body')).toBeNull();
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(c.expanded()).toBe(true);
    expect(el.querySelector('.xr-stats')).not.toBeNull();
    expect(c.plan()).toMatchObject({ total: 3, filled: 1, kept: 1 });
  });

  it('Apply emits a copy with the new column and points the reference at it; the input file is untouched', async () => {
    const f = makeFile();
    const { c, applied } = await setup(f);
    c.apply();
    expect(applied).toHaveBeenCalledTimes(1);
    const e = applied.mock.calls[0][0];
    expect(e.referenceCol).toBe(EXTRACTED_COLUMN);
    expect(e.file.rows.map((r: Record<string, string>) => r[EXTRACTED_COLUMN])).toEqual(['601FIO263050064', 'KEEP', '']);
    expect(f.headers).not.toContain(EXTRACTED_COLUMN);
    expect(c.applied()).toBe(true);
  });

  it('Apply is refused when nothing would be filled', async () => {
    const { c, applied } = await setup({ headers: ['Description', 'Reference'], rows: [{ Description: 'nothing here', Reference: '' }] });
    expect(c.canApply()).toBe(false);
    c.apply();
    expect(applied).not.toHaveBeenCalled();
  });

  it('Apply is refused while the custom pattern is rejected', async () => {
    const { c, applied } = await setup();
    c.mode.set('regex');
    c.pattern.set('(a+)+');
    expect(c.plan()!.patternError).toBe('UNSAFE');
    expect(c.canApply()).toBe(false);
    c.apply();
    expect(applied).not.toHaveBeenCalled();
  });

  it('applying twice from the same screen equals applying once (starts from the original)', async () => {
    const { fixture, c, applied } = await setup();
    c.apply();
    const first = applied.mock.calls[0][0].file;
    fixture.componentRef.setInput('file', first);                 // the screen now holds the copy
    fixture.componentRef.setInput('referenceCol', EXTRACTED_COLUMN);
    fixture.detectChanges();
    c.apply();
    const second = applied.mock.calls[1][0].file;
    expect(second.headers.filter((h: string) => h === EXTRACTED_COLUMN)).toHaveLength(1);
    expect(second.rows).toEqual(first.rows);
  });

  it('changing a setting then applying again recomputes from the original, not from the copy', async () => {
    const { fixture, c, applied } = await setup();
    c.apply();
    fixture.componentRef.setInput('file', applied.mock.calls[0][0].file);
    fixture.componentRef.setInput('referenceCol', EXTRACTED_COLUMN);
    fixture.detectChanges();
    c.override.set(true);
    c.apply();
    const rows = applied.mock.calls[1][0].file.rows.map((r: Record<string, string>) => r[EXTRACTED_COLUMN]);
    expect(rows).toEqual(['601FIO263050064', '601FPIO26306A0VF', '']);
  });

  it('a second Apply with other settings is computed from the original, not from the first result', async () => {
    const { fixture, c, applied } = await setup();
    c.apply();                                                     // row 1 gets 601FIO263050064
    fixture.componentRef.setInput('file', applied.mock.calls[0][0].file);
    fixture.componentRef.setInput('referenceCol', EXTRACTED_COLUMN);
    fixture.detectChanges();
    c.mode.set('regex');
    c.pattern.set('charge');
    c.apply();
    const rows = applied.mock.calls[1][0].file.rows.map((r: Record<string, string>) => r[EXTRACTED_COLUMN]);
    expect(rows).toEqual(['', 'KEEP', 'charge']);                  // row 1 is NOT carried over from the first Apply
  });

  it('Restore hands back the original file and reference column; nothing happens when nothing was applied', async () => {
    const f = makeFile();
    const { c, restored } = await setup(f);
    c.restore();
    expect(restored).not.toHaveBeenCalled();
    c.apply();
    c.restore();
    expect(restored).toHaveBeenCalledTimes(1);
    expect(restored.mock.calls[0][0]).toEqual({ file: f, referenceCol: 'Reference' });
    expect(c.applied()).toBe(false);
  });

  it('loading a different file forgets the old original', async () => {
    const { fixture, c } = await setup();
    c.apply();
    expect(c.applied()).toBe(true);
    fixture.componentRef.setInput('file', { headers: ['Narration', 'Reference'], rows: [{ Narration: 'x', Reference: '' }] });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(c.applied()).toBe(false);
    expect(c.source()).toBe('Narration');
  });

  it('guesses the text column of a new file', async () => {
    const { c } = await setup();
    expect(c.source()).toBe('Description');
  });

  it('shows nothing without a file', async () => {
    const { el } = await setup(null, null);
    expect(el.querySelector('.xr')).toBeNull();
  });
});
