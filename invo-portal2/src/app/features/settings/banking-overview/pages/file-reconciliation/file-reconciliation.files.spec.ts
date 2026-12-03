import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { CreateEntryService } from '../../create-entry/services/create-entry.service';
import { SavePeriodDialogData, SavePeriodResult } from '../../reconcile-entry/save-dialog/save-period-dialog.component';
import { ReconciliationFilesService } from '../../reconciliation-files/services/reconciliation-files.service';
import { StoredFile, UploadOutcome } from '../../reconciliation-files/models/reconciliation-files.types';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { BANKING_OVERVIEW_ROUTES } from '../../banking-overview.routes';
import { parseGenericCsv } from './utils/file-reconciliation-csv';
import { FileReconciliationComponent } from './file-reconciliation.component';

const ledger = (over: Partial<ReconciliationTransaction>): ReconciliationTransaction => ({
  id: 'x', reference: 'Expense', referenceId: null, referenceNumber: 'OTHER', transactionDetails: '', date: '2026-11-11',
  Debit: 0, Credit: 1.5, reconcile: false, ...over,
} as ReconciliationTransaction);

const CSV = ['Date,Debit,Credit', '2026-11-11,1.500,', '2026-11-20,9.000,'].join('\n');
const stored: StoredFile = { id: 'f1', reconciliationId: 'new-1', kind: 'statement', fileName: 'statement.csv', contentType: 'text/csv', sizeBytes: 3, uploadedAt: null };

describe('FileReconciliationComponent: keeping the statement file', () => {
  let dialogResult: SavePeriodResult | null;
  let modalOpen: ReturnType<typeof vi.fn>;
  let navigate: ReturnType<typeof vi.fn>;
  let upload: ReturnType<typeof vi.fn>;
  let order: string[];
  let toast: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn>; warning: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> };

  const make = async (withFile = true) => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'bank-1' } } } },
        { provide: Router, useValue: { navigate } },
        { provide: BankingOverviewService, useValue: {
          getReconciliationList: vi.fn().mockResolvedValue({ list: [], count: 0, pageCount: 1 }),
          getTransactions: vi.fn(async () => ({ list: [ledger({ id: 'm1' })], count: 1, pageCount: 1 })),
          getTransactionsByTransactionNumber: vi.fn().mockResolvedValue([]), getAccountName: vi.fn().mockResolvedValue('Main bank'),
        } },
        { provide: ToastService, useValue: toast },
        { provide: PrivilegeService, useValue: { check: () => true } },
        { provide: ModalService, useValue: { open: modalOpen } },
        { provide: CreateEntryService, useValue: { checkLedger: vi.fn() } },
        { provide: ReconciliationFilesService, useValue: { upload, list: vi.fn().mockResolvedValue([]), downloadUrl: vi.fn(), remove: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(FileReconciliationComponent);
    const c = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    c.accountId.set('bank-1');
    c.accountName.set('Main bank');
    c.file1.set(parseGenericCsv(CSV));
    if (withFile) (c as any).rawFile1 = new File(['abc'], 'statement.csv', { lastModified: 1 });
    c.mapping1.set({ referenceCol: null, amountCol: null, dateCol: 'Date' });
    c.amountMode.set('split');
    c.debitCol.set('Debit');
    c.creditCol.set('Credit');
    c.method.set('amount-date');
    c.tolerance.set(0);
    c.dateWindow.set(0);
    c.dateRange.set({ start: new Date(2026, 10, 1), end: new Date(2026, 10, 30) });
    await c.fetchOurData();
    await c.runReconciliation();
    c.entry.set('open-file-page');
    fixture.detectChanges();
    return { c, fixture, el: fixture.nativeElement as HTMLElement };
  };
  const dialogData = (): SavePeriodDialogData => modalOpen.mock.calls[0][1].data;

  beforeEach(() => {
    order = [];
    dialogResult = { kind: 'saved', id: 'new-1', keepFile: true, from: '2026-11-01' };
    navigate = vi.fn(async () => { order.push('navigate'); return true; });
    upload = vi.fn(async (): Promise<UploadOutcome> => { order.push('upload'); return { kind: 'uploaded', file: stored }; });
    modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(dialogResult) }));
    toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
  });

  it('the dialog is told which file was uploaded (name and size), or none', async () => {
    const { c } = await make();
    await c.savePeriod();
    expect(dialogData().statementFile).toEqual({ name: 'statement.csv', size: 3 });
    modalOpen.mockClear();
    c.clearFile();
    await c.savePeriod().catch(() => undefined);
    if (modalOpen.mock.calls.length) expect(dialogData().statementFile).toBeNull();
  });

  it('the file is uploaded AFTER the period exists and BEFORE the page navigates', async () => {
    const { c } = await make();
    await c.savePeriod();
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls[0][1]).toBe('statement');
    expect(upload.mock.calls[0][2]).toEqual({ reconciliationId: 'new-1' });
    expect(order).toEqual(['upload', 'navigate']);
    expect(navigate.mock.calls[0][0]).toEqual(['/account/banking-overview/reconciliations', 'bank-1', 'form', 'new-1']);
    expect(c.hasUnsavedChanges()).toBe(false);
  });

  it('"Keep the statement file" off: nothing is uploaded and the page navigates as before', async () => {
    dialogResult = { kind: 'saved', id: 'new-1', keepFile: false, from: '2026-11-01' };
    const { c } = await make();
    await c.savePeriod();
    expect(upload).not.toHaveBeenCalled();
    expect(order).toEqual(['navigate']);
  });

  it('a result with no keepFile (the old shape) uploads nothing', async () => {
    dialogResult = { kind: 'saved', id: 'new-1' };
    const { c } = await make();
    await c.savePeriod();
    expect(upload).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('the new period could not be found (no id): the file goes by account + start date, then the list opens', async () => {
    dialogResult = { kind: 'saved', id: null, keepFile: true, from: '2026-11-01' };
    const { c } = await make();
    await c.savePeriod();
    expect(upload.mock.calls[0][2]).toEqual({ accountId: 'bank-1', from: '2026-11-01' });
    expect(navigate.mock.calls[0][0]).toEqual(['/account/banking-overview/reconciliations', 'bank-1']);
  });

  it('a cancelled dialog uploads and navigates nothing', async () => {
    dialogResult = null;
    const { c } = await make();
    await c.savePeriod();
    expect(upload).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('clearing the statement also forgets the file itself, so it can never be stored later', async () => {
    const { c } = await make();
    expect((c as any).rawFile1).not.toBeNull();
    c.clearFile();
    expect((c as any).rawFile1).toBeNull();
  });

  it('no raw file (cleared) even though keepFile came back: nothing is sent', async () => {
    const { c } = await make(false);
    await c.savePeriod();
    expect(upload).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  describe('when the file does not make it', () => {
    it('a refusal: the page stays, says so, shows the file with its message, and leaving warns', async () => {
      upload.mockImplementation(async () => { order.push('upload'); return { kind: 'failed', message: 'This file type cannot be stored' }; });
      const { c, fixture, el } = await make();
      await c.savePeriod();
      expect(navigate).not.toHaveBeenCalled();
      expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining('PAGE_UPLOAD_FAILED'));
      expect(c.hasUnsavedChanges()).toBe(true);
      expect(c.unsavedMessageKey).toContain('PAGE_LEAVE');
      fixture.detectChanges();
      expect(el.querySelector('app-reconciliation-files-panel')).not.toBeNull();
      expect(el.querySelector('app-reconciliation-files-panel')!.textContent).toContain('This file type cannot be stored');
    });

    it('no answer: the same, and the file is shown as "no answer" rather than failed', async () => {
      upload.mockResolvedValue({ kind: 'unknown' });
      const { c, fixture, el } = await make();
      await c.savePeriod();
      expect(navigate).not.toHaveBeenCalled();
      expect(c.uploads.queue.items()[0].state).toBe('unknown');
      fixture.detectChanges();
      expect(el.querySelector('app-reconciliation-files-panel')!.textContent).toContain('STATE_UNKNOWN');
    });

    it('"Retry upload" sends the file only: the save dialog is not opened again, and the page leaves once it is stored', async () => {
      upload.mockImplementationOnce(async () => { order.push('upload'); return { kind: 'failed', message: 'busy' }; });
      const { c, fixture, el } = await make();
      await c.savePeriod();
      expect(modalOpen).toHaveBeenCalledTimes(1);
      fixture.detectChanges();
      el.querySelector<HTMLButtonElement>('app-reconciliation-files-panel .rfp-alert button')!.click();
      await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
      expect(upload).toHaveBeenCalledTimes(2);                  // the same file again, nothing else
      expect(modalOpen).toHaveBeenCalledTimes(1);               // no second save of the reconciliation
      expect(order).toEqual(['upload', 'upload', 'navigate']);
      expect(c.hasUnsavedChanges()).toBe(false);
    });

    it('a retry that fails again keeps the page', async () => {
      upload.mockResolvedValue({ kind: 'failed', message: 'busy' });
      const { c, fixture, el } = await make();
      await c.savePeriod();
      fixture.detectChanges();
      el.querySelector<HTMLButtonElement>('app-reconciliation-files-panel .rfp-alert button')!.click();
      await vi.waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
      await fixture.whenStable();
      expect(navigate).not.toHaveBeenCalled();
      expect(c.hasUnsavedChanges()).toBe(true);
    });
  });

  it('nothing is unsaved before a save: leaving is free', async () => {
    const { c } = await make();
    expect(c.hasUnsavedChanges()).toBe(false);
  });

  it('closing the tab is warned about only while a file is not stored', async () => {
    upload.mockResolvedValue({ kind: 'unknown' });
    const { c } = await make();
    const event = () => ({ preventDefault: vi.fn() }) as unknown as BeforeUnloadEvent;
    const before = event();
    c.onUnload(before);
    expect(before.preventDefault).not.toHaveBeenCalled();
    await c.savePeriod();
    const after = event();
    c.onUnload(after);
    expect(after.preventDefault).toHaveBeenCalledTimes(1);
  });

  it('choosing a statement keeps the file itself, and the dialog is told about it', async () => {
    const { c } = await make(false);
    const input = { files: [new File([CSV], 'bank.csv', { lastModified: 1 })], value: 'x' };
    await c.onFileSelected({ target: input } as unknown as Event);
    c.file1.set(parseGenericCsv(CSV));
    c.mapping1.set({ referenceCol: null, amountCol: null, dateCol: 'Date' });
    c.amountMode.set('split');
    c.debitCol.set('Debit');
    c.creditCol.set('Credit');
    c.method.set('amount-date');
    await c.runReconciliation();
    await c.savePeriod();
    expect(dialogData().statementFile).toMatchObject({ name: 'bank.csv' });
  });

  it('the route asks before leaving the page', () => {
    const route = BANKING_OVERVIEW_ROUTES.find(r => r.path === 'file-reconciliation/:accountId')!;
    expect(route.canDeactivate?.length).toBe(1);
  });
});
