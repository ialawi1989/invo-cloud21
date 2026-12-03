import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { SaveOutcome, SavePeriodService } from '../services/save-period.service';
import { SavePeriodDialogComponent, SavePeriodDialogData } from './save-period-dialog.component';

const tx = (id: string): ReconciliationTransaction => ({
  id, reference: 'Expense', referenceId: null, referenceNumber: id, transactionDetails: '', date: '2026-11-10',
  Debit: 0, Credit: 5, reconcile: false,
} as ReconciliationTransaction);

const data = (over: Partial<SavePeriodDialogData> = {}): SavePeriodDialogData => ({
  accountId: 'bank-1', accountName: 'Main bank', rows: [tx('a')], unresolved: 0,
  loadedRange: { from: '2026-09-01', to: '2026-12-31' }, defaultTo: '2026-11-30', closingBalance: null,
  statementFile: { name: 'statement.csv', size: 100 }, ...over,
});

describe('SavePeriodDialogComponent: Keep the statement file', () => {
  let service: Record<string, ReturnType<typeof vi.fn>>;
  let ref: { close: ReturnType<typeof vi.fn>; setResult: ReturnType<typeof vi.fn> };

  const make = async (d = data()) => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: d },
        { provide: MODAL_REF, useValue: ref },
        { provide: SavePeriodService, useValue: service },
      ],
    });
    const fixture = TestBed.createComponent(SavePeriodDialogComponent);
    await fixture.whenStable();
    fixture.detectChanges();
    const c = fixture.componentInstance;
    c.closing.set(100);
    fixture.detectChanges();
    const box = () => fixture.nativeElement.querySelector('input[type=checkbox]') as HTMLInputElement | null;
    return { c, fixture, el: fixture.nativeElement as HTMLElement, box };
  };

  beforeEach(() => {
    ref = { close: vi.fn(), setResult: vi.fn() };
    service = {
      suggestFrom: vi.fn().mockResolvedValue('2026-11-01'),
      openingBalance: vi.fn().mockResolvedValue(0),
      latest: vi.fn().mockResolvedValue(null),
      findCreated: vi.fn().mockResolvedValue('found-1'),
      save: vi.fn().mockResolvedValue({ kind: 'saved', id: 'new-1' } as SaveOutcome),
    };
  });

  it('is ticked by default for a storable statement', async () => {
    const { c, box } = await make();
    expect(c.keepFile()).toBe(true);
    expect(c.keep()).toEqual({ enabled: true, willKeep: true, reason: null });
    expect(box()!.checked).toBe(true);
    expect(box()!.disabled).toBe(false);
  });

  it('saving with it ticked returns keepFile: true and the start date of the new period', async () => {
    const { c } = await make();
    await c.save();
    expect(ref.close).toHaveBeenCalledWith({ kind: 'saved', id: 'new-1', keepFile: true, from: '2026-11-01' });
  });

  it('unticked: keepFile is false', async () => {
    const { c } = await make();
    c.keepFile.set(false);
    await c.save();
    expect(ref.close).toHaveBeenCalledWith(expect.objectContaining({ keepFile: false }));
  });

  it('a type that cannot be stored: the box is disabled with the reason, and keepFile is false even though it defaults to ticked', async () => {
    const { c, el, box } = await make(data({ statementFile: { name: 'macro.xlsm', size: 100 } }));
    expect(box()!.disabled).toBe(true);
    expect(box()!.checked).toBe(false);
    expect(el.textContent).toContain('BANKING_OVERVIEW.FILES.KEEP_DISABLED.TYPE');
    await c.save();
    expect(ref.close).toHaveBeenCalledWith(expect.objectContaining({ keepFile: false }));
  });

  it('a file over 10 MB gets its own reason', async () => {
    const { c, el } = await make(data({ statementFile: { name: 'big.csv', size: 11 * 1024 * 1024 } }));
    expect(c.keep().willKeep).toBe(false);
    expect(el.textContent).toContain('KEEP_DISABLED.SIZE');
  });

  it('no uploaded file at all: disabled, nothing to keep', async () => {
    const { c, box } = await make(data({ statementFile: null }));
    expect(box()!.disabled).toBe(true);
    await c.save();
    expect(ref.close).toHaveBeenCalledWith(expect.objectContaining({ keepFile: false }));
  });

  it('the "no answer" path (found by checking the list) carries the same keepFile and start date', async () => {
    service['save'].mockResolvedValue({ kind: 'unknown' } as SaveOutcome);
    const { c } = await make();
    await c.save();
    expect(ref.close).not.toHaveBeenCalled();
    await c.checkList();
    expect(ref.close).toHaveBeenCalledWith({ kind: 'saved', id: 'found-1', keepFile: true, from: '2026-11-01' });
  });

  it('the checkbox does not change anything that is sent to the server', async () => {
    const a = await make();
    await a.c.save();
    const first = JSON.stringify(service['save'].mock.calls[0][0]);
    TestBed.resetTestingModule();
    service['save'].mockClear();
    const b = await make(data({ statementFile: null }));
    await b.c.save();
    expect(JSON.stringify(service['save'].mock.calls[0][0])).toBe(first);
  });
});
