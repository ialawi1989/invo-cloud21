import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { ReconciliationFilesService } from '../../reconciliation-files/services/reconciliation-files.service';
import { StoredFile, UploadOutcome } from '../../reconciliation-files/models/reconciliation-files.types';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { ReconciliationFormComponent } from './reconciliation-form.component';

const tx = (id: string, reconcile = false): ReconciliationTransaction => ({
  id, reference: 'Invoice Payment', referenceId: null, referenceNumber: id, transactionDetails: '', date: '2026-11-05',
  Debit: 10, Credit: 0, reconcile, isChanged: false,
} as ReconciliationTransaction);

const stored = (kind: 'statement' | 'attachment' = 'attachment'): StoredFile => ({ id: 'f1', reconciliationId: 'r1', kind, fileName: 'a.pdf', contentType: 'application/pdf', sizeBytes: 3, uploadedAt: null });

describe('ReconciliationFormComponent: files (statement + attachments)', () => {
  let order: string[];
  let navigate: ReturnType<typeof vi.fn>;
  let save: ReturnType<typeof vi.fn>;
  let upload: ReturnType<typeof vi.fn>;
  let list: ReturnType<typeof vi.fn>;
  let toast: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn>; warning: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> };

  const make = async (id: string | null = 'r1', status: 'in-progress' | 'reconciled' | '' = 'in-progress') => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: BankingOverviewService, useValue: { save, saveResult: async (p: unknown) => ({ ok: await (save as unknown as (x: unknown) => Promise<boolean>)(p), message: '' }) } },
        { provide: PrivilegeService, useValue: { check: () => true } },
        { provide: Router, useValue: { navigate } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: (k: string) => (k === 'id' ? id : 'bank-1') } } } },
        { provide: ModalService, useValue: { open: vi.fn() } },
        { provide: ToastService, useValue: toast },
        { provide: ReconciliationFilesService, useValue: { upload, list, downloadUrl: vi.fn(), remove: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(ReconciliationFormComponent);
    const c = fixture.componentInstance;
    c.accountId.set('bank-1');
    c.reconciliationId.set(id ?? '0');
    c.status.set(status);
    c.fromDate.set('2026-11-01');
    c.toDate.set('2026-11-30');
    c.closingBalance.set(10);
    c.transactions.set([tx('a', true)]);
    fixture.detectChanges();
    await fixture.whenStable();
    return { c, fixture, el: fixture.nativeElement as HTMLElement };
  };
  const addFile = (c: ReconciliationFormComponent, name = 'a.pdf') => c.uploads.queue.add(new File(['abc'], name, { lastModified: 1 }), 'attachment');

  beforeEach(() => {
    order = [];
    navigate = vi.fn(async () => { order.push('navigate'); return true; });
    save = vi.fn(async () => { order.push('save'); return true; });
    upload = vi.fn(async (): Promise<UploadOutcome> => { order.push('upload'); return { kind: 'uploaded', file: stored() }; });
    list = vi.fn().mockResolvedValue([]);
    toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
  });

  it('files queued on the form are sent AFTER the save and BEFORE the page leaves', async () => {
    const { c } = await make();
    addFile(c);
    await c.saveDraft();
    expect(order).toEqual(['save', 'upload', 'navigate']);
    expect(upload.mock.calls[0][1]).toBe('attachment');
    expect(upload.mock.calls[0][2]).toEqual({ reconciliationId: 'r1' });
    expect(c.saving()).toBe(false);
  });

  it('no files queued: the save behaves exactly as before (no upload)', async () => {
    const { c } = await make();
    await c.saveDraft();
    expect(order).toEqual(['save', 'navigate']);
    expect(upload).not.toHaveBeenCalled();
  });

  it('a period that is not saved yet is addressed by account + start date (the create call returns no id)', async () => {
    const { c } = await make(null, 'in-progress');
    expect(c.isNew()).toBe(true);
    addFile(c);
    await c.saveDraft();
    expect(upload.mock.calls[0][2]).toEqual({ accountId: 'bank-1', from: '2026-11-01' });
  });

  it('the save itself failing sends no file and keeps the queue for the next attempt', async () => {
    save.mockResolvedValue(false);
    const { c } = await make();
    addFile(c);
    await c.saveDraft();
    expect(upload).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(c.uploads.queue.items()[0].state).toBe('queued');
  });

  describe('a file that does not make it', () => {
    beforeEach(() => { upload.mockImplementation(async () => { order.push('upload'); return { kind: 'failed', message: 'Too many files' }; }); });

    it('the page stays, warns, and keeps the buttons off so the reconciliation cannot be saved twice', async () => {
      const { c } = await make();
      addFile(c);
      await c.saveDraft();
      expect(navigate).not.toHaveBeenCalled();
      expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining('FORM_UPLOAD_FAILED'));
      expect(c.saving()).toBe(true);
      await c.saveDraft();                                   // ignored while held
      expect(save).toHaveBeenCalledTimes(1);
    });

    it('leaving warns while a file is not stored', async () => {
      const { c } = await make();
      addFile(c);
      await c.saveDraft();
      expect(c.hasUnsavedChanges()).toBe(true);
    });

    it('"Retry upload" sends the file only and then leaves: the reconciliation is not saved again', async () => {
      const { c, fixture, el } = await make();
      addFile(c);
      await c.saveDraft();
      fixture.detectChanges();
      upload.mockImplementation(async () => { order.push('upload'); return { kind: 'uploaded', file: stored() }; });
      el.querySelector<HTMLButtonElement>('app-reconciliation-files-panel .rfp-alert button')!.click();
      await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
      expect(save).toHaveBeenCalledTimes(1);
      expect(order).toEqual(['save', 'upload', 'upload', 'navigate']);
      expect(c.saving()).toBe(false);
      expect(c.hasUnsavedChanges()).toBe(false);
    });
  });

  it('no answer from the server is held the same way (the file may or may not be stored)', async () => {
    upload.mockResolvedValue({ kind: 'unknown' });
    const { c } = await make();
    addFile(c);
    await c.saveDraft();
    expect(navigate).not.toHaveBeenCalled();
    expect(c.uploads.queue.items()[0].state).toBe('unknown');
  });

  describe('the panel', () => {
    it('lists the stored files of an existing period, with a "Download statement" action and the CSV note', async () => {
      list.mockResolvedValue([stored('statement'), stored('attachment')].map((f, i) => ({ ...f, id: 'f' + i, fileName: i ? 'a.pdf' : 'bank.csv' })));
      const { fixture, el } = await make();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const panel = el.querySelector('app-reconciliation-files-panel')!;
      expect(list).toHaveBeenCalledWith('r1');
      expect(panel.textContent).toContain('bank.csv');
      expect(panel.textContent).toContain('DOWNLOAD_STATEMENT');
      expect(panel.textContent).toContain('CSV_NOTE');
    });

    it('a completed period: files can be downloaded but not added or removed', async () => {
      list.mockResolvedValue([stored('statement')]);
      const { fixture, el } = await make('r1', 'reconciled');
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const panel = el.querySelector('app-reconciliation-files-panel')!;
      expect(panel.textContent).toContain('DOWNLOAD_STATEMENT');
      expect(panel.querySelector('input[type=file]')).toBeNull();
      expect(panel.textContent).not.toContain('FILES.REMOVE');
    });

    it('the purge note shows beside the statement in an in-progress and in a reconciled view, never for attachments alone', async () => {
      list.mockResolvedValue([{ ...stored('statement'), id: 's1', fileName: 'bank.csv' }]);
      for (const status of ['in-progress', 'reconciled'] as const) {
        TestBed.resetTestingModule();
        const { fixture, el } = await make('r1', status);
        fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges();
        expect(el.querySelector('.rfp-note--purge')?.textContent).toContain('PURGE_NOTE');
      }
      TestBed.resetTestingModule();
      list.mockResolvedValue([stored('attachment')]);
      const { fixture, el } = await make('r1', 'reconciled');
      fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges();
      expect(el.querySelector('.rfp-note--purge')).toBeNull();
    });

    it('a new period has nothing stored yet and asks the server for nothing', async () => {
      await make(null, '');
      expect(list).not.toHaveBeenCalled();
    });

    it('the legacy attachment list is still shown, and the media-picker button is gone from the form', async () => {
      const { c, fixture, el } = await make();
      c.attachments.set([{ id: 'm1', size: 1, mediaUrl: 'http://x/y.pdf', mediaType: 'application/pdf', mediaName: 'old.pdf' }]);
      fixture.detectChanges();
      expect(el.querySelector('.rf-attachment a')?.textContent).toContain('old.pdf');
      expect(el.querySelector('.rf-attachments-head button')).toBeNull();
    });
  });
});
