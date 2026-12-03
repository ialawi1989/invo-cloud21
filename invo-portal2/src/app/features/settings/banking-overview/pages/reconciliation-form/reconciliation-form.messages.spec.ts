import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { ReconciliationFilesService } from '../../reconciliation-files/services/reconciliation-files.service';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { MAX_SERVER_MESSAGE } from '../../services/server-message';
import { ReconciliationFormComponent } from './reconciliation-form.component';

const FSI = String.fromCharCode(0x2068);
const PDI = String.fromCharCode(0x2069);
const shown = (s: string) => FSI + s + PDI;

const tx = (id: string): ReconciliationTransaction => ({
  id, reference: 'Invoice Payment', referenceId: null, referenceNumber: id, transactionDetails: '', date: '2026-11-05',
  Debit: 10, Credit: 0, reconcile: true, isChanged: false,
} as ReconciliationTransaction);

describe('ReconciliationFormComponent: the server\'s message on save / undo / load', () => {
  let saveResult: ReturnType<typeof vi.fn>;
  let undoResult: ReturnType<typeof vi.fn>;
  let svc: Record<string, ReturnType<typeof vi.fn>>;
  let navigate: ReturnType<typeof vi.fn>;
  let toast: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn>; warning: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> };

  const make = async (status: 'in-progress' | 'reconciled' = 'in-progress') => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: BankingOverviewService, useValue: svc },
        { provide: PrivilegeService, useValue: { check: () => true } },
        { provide: Router, useValue: { navigate } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: (k: string) => (k === 'id' ? 'r1' : 'bank-1') } } } },
        { provide: ModalService, useValue: { open: vi.fn(() => ({ afterClosed: () => Promise.resolve(true) })) } },
        { provide: ToastService, useValue: toast },
        { provide: ReconciliationFilesService, useValue: { upload: vi.fn(), list: vi.fn().mockResolvedValue([]), downloadUrl: vi.fn(), remove: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(ReconciliationFormComponent);
    const c = fixture.componentInstance;
    c.accountId.set('bank-1');
    c.reconciliationId.set('r1');
    c.status.set(status);
    c.fromDate.set('2026-11-01');
    c.toDate.set('2026-11-30');
    c.closingBalance.set(10);
    c.transactions.set([tx('a')]);
    fixture.detectChanges();
    await fixture.whenStable();
    toast.error.mockClear();                                          // the load that ran on creation is not what these tests are about
    return { c, fixture };
  };

  beforeEach(() => {
    saveResult = vi.fn(async () => ({ ok: true, message: '' }));
    undoResult = vi.fn(async () => ({ ok: true, message: '' }));
    svc = {
      saveResult, undoResult,
      getAccountName: vi.fn().mockResolvedValue('Bank'),
      getReconciliation: vi.fn().mockResolvedValue(null),
      getReconciliationDate: vi.fn().mockResolvedValue({ date: '2026-11-01', minDate: '1970-01-01' }),
      getOpeningBalance: vi.fn().mockResolvedValue({ Debit: 0, Credit: 0, transactionDetails: 'Opening Balance', date: '2026-11-01' }),
      getReconciliationRecords: vi.fn().mockResolvedValue([]),
      getTransactions: vi.fn().mockResolvedValue({ list: [], count: 0, pageCount: 1 }),
    };
    navigate = vi.fn().mockResolvedValue(true);
    toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
  });

  describe('save', () => {
    it('a refusal (HTTP 200, success:false) shows the server\'s message under the generic line, and stays on the page', async () => {
      saveResult.mockResolvedValue({ ok: false, message: 'Reconciliation Date Already Used' });
      const { c } = await make();
      await c.saveDraft();
      expect(toast.error).toHaveBeenCalledTimes(1);
      expect(toast.error).toHaveBeenCalledWith('COMMON.SAVE_FAILED', shown('Reconciliation Date Already Used'));
      expect(toast.success).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
      expect(c.saving()).toBe(false);                                 // the user may fix it and save again
    });

    it('a refusal with no message shows only the generic line', async () => {
      saveResult.mockResolvedValue({ ok: false, message: '' });
      const { c } = await make();
      await c.saveDraft();
      expect(toast.error).toHaveBeenCalledWith('COMMON.SAVE_FAILED', undefined);
    });

    it('a long or odd message is cut to 300 characters and cleaned', async () => {
      saveResult.mockResolvedValue({ ok: false, message: 'x'.repeat(2000) });
      const { c } = await make();
      await c.saveDraft();
      const detail = toast.error.mock.calls[0][1] as string;
      expect(Array.from(detail).length).toBe(MAX_SERVER_MESSAGE + 2);
      toast.error.mockClear();
      saveResult.mockResolvedValue({ ok: false, message: 'Bad\r\n    at Object.run (/srv/app/dist/repo.js:120:15)' });
      await c.saveDraft();
      expect(toast.error).toHaveBeenCalledWith('COMMON.SAVE_FAILED', undefined);        // a stack trace is never shown
    });

    it('an HTTP error the server ANSWERED shows the body\'s message, not the browser\'s "Http failure response" text', async () => {
      saveResult.mockRejectedValue(new HttpErrorResponse({ status: 400, url: 'http://x/y', error: { success: false, msg: 'Please Select Transactions To reconcile' } }));
      const { c } = await make();
      await c.saveDraft();
      expect(toast.error).toHaveBeenCalledWith('COMMON.SAVE_FAILED', shown('Please Select Transactions To reconcile'));
    });

    it('NO ANSWER (network / gateway) shows the generic line alone: it is never shown as a refusal', async () => {
      for (const status of [0, 504]) {
        saveResult.mockRejectedValue(new HttpErrorResponse({ status, url: 'http://x/y', error: { msg: 'Reconciliation not found' } }));
        const { c } = await make();
        await c.saveDraft();
        expect(toast.error).toHaveBeenLastCalledWith('COMMON.SAVE_FAILED', undefined);
        expect(c.saving()).toBe(false);
        TestBed.resetTestingModule();
        toast.error.mockClear();
      }
    });

    it('an error of our own code (a TypeError) never leaks its text', async () => {
      saveResult.mockRejectedValue(new TypeError("Cannot read properties of undefined (reading 'id')"));
      const { c } = await make();
      await c.saveDraft();
      expect(toast.error).toHaveBeenCalledWith('COMMON.SAVE_FAILED', undefined);
    });

    it('a success shows no error and goes on as before', async () => {
      const { c } = await make();
      await c.saveDraft();
      expect(toast.error).not.toHaveBeenCalled();
      expect(toast.success).toHaveBeenCalledWith('COMMON.SAVED_OK');
      expect(navigate).toHaveBeenCalled();
    });
  });

  describe('undo', () => {
    it('a refusal shows the server\'s message', async () => {
      undoResult.mockResolvedValue({ ok: false, message: 'Only Latest Reconciliation Can Be Edited' });
      const { c } = await make('reconciled');
      await c.undoReconciliation();
      expect(toast.error).toHaveBeenCalledWith('COMMON.SAVE_FAILED', shown('Only Latest Reconciliation Can Be Edited'));
      expect(toast.success).not.toHaveBeenCalled();
    });

    it('an answered HTTP error shows the body message; no answer shows the generic line alone', async () => {
      undoResult.mockRejectedValueOnce(new HttpErrorResponse({ status: 500, error: { msg: 'Reconciliation not found' } }));
      const { c } = await make('reconciled');
      await c.undoReconciliation();
      expect(toast.error).toHaveBeenLastCalledWith('COMMON.SAVE_FAILED', shown('Reconciliation not found'));
      undoResult.mockRejectedValueOnce(new HttpErrorResponse({ status: 0, error: null }));
      await c.undoReconciliation();
      expect(toast.error).toHaveBeenLastCalledWith('COMMON.SAVE_FAILED', undefined);
    });
  });

  describe('start reconciliation', () => {
    it('a ledger read the server refused shows its message; no answer shows the generic line alone', async () => {
      const { c } = await make();
      svc['getTransactions'].mockRejectedValueOnce(new HttpErrorResponse({ status: 400, error: { success: false, msg: 'Account not found' } }));
      await c.startReconciliation();
      expect(toast.error).toHaveBeenLastCalledWith('COMMON.SAVE_FAILED', shown('Account not found'));
      svc['getTransactions'].mockRejectedValueOnce(new HttpErrorResponse({ status: 0, error: null }));
      await c.startReconciliation();
      expect(toast.error).toHaveBeenLastCalledWith('COMMON.SAVE_FAILED', undefined);
    });
  });

  describe('load (opening balance)', () => {
    it('an opening balance the server refused is reported with its message (it used to read as 0 in silence)', async () => {
      svc['getReconciliation'].mockResolvedValue({ id: 'r1', status: 'in-progress', attachment: [], closingBalance: 10, from: '2026-11-01', to: '2026-11-30' });
      svc['getOpeningBalance'].mockRejectedValue(new Error('Account not found'));
      const { c } = await make();
      // `make` clears the toast after creation; load again by hand
      await (c as unknown as { load(): Promise<void> }).load();
      expect(toast.error).toHaveBeenCalledWith('COMMON.LOAD_FAILED', shown('Account not found'));
    });

    it('a load that failed with no usable message shows the generic line alone', async () => {
      svc['getAccountName'].mockRejectedValue(new TypeError('x is not a function'));
      const { c } = await make();
      await (c as unknown as { load(): Promise<void> }).load();
      expect(toast.error).toHaveBeenCalledWith('COMMON.LOAD_FAILED', undefined);
    });
  });
});
