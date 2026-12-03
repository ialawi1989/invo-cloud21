import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { FileReconcileModalData } from '../../components/file-reconcile-modal/file-reconcile-modal.component';
import { ReconciliationFormComponent } from './reconciliation-form.component';

const tx = (id: string, over: Partial<ReconciliationTransaction> = {}): ReconciliationTransaction => ({
  id, reference: 'Invoice Payment', referenceId: null, referenceNumber: id, transactionDetails: '', date: '2026-11-05',
  Debit: 10, Credit: 0, reconcile: false, isChanged: false, ...over,
} as ReconciliationTransaction);

describe('ReconciliationFormComponent: rows created from the file modal', () => {
  let modalOpen: ReturnType<typeof vi.fn>;

  const make = () => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: BankingOverviewService, useValue: {} },
        { provide: PrivilegeService, useValue: { check: () => true } },
        { provide: Router, useValue: { navigate: vi.fn() } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => null } } } },
        { provide: ModalService, useValue: { open: modalOpen } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } },
      ],
    });
    const c = TestBed.createComponent(ReconciliationFormComponent).componentInstance;
    c.accountId.set('bank-1');
    c.status.set('in-progress');
    c.fromDate.set('2026-11-01');
    c.toDate.set('2026-11-30');
    c.transactions.set([tx('a'), tx('b', { reconcile: true })]);
    return c;
  };

  const opened = async (c: ReconciliationFormComponent): Promise<FileReconcileModalData> => {
    await c.openFileReconcile();
    return modalOpen.mock.calls[0][1].data as FileReconcileModalData;
  };

  beforeEach(() => {
    modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(undefined) }));
  });

  it('tells the modal which account and period it is working on, and gives it a callback', async () => {
    const c = make();
    const data = await opened(c);
    expect(data).toMatchObject({ accountId: 'bank-1', from: '2026-11-01', to: '2026-11-30' });
    expect(data.transactions).toEqual(c.transactions());
    expect(typeof data.onEntryCreated).toBe('function');
  });

  it('the callback appends the REAL ledger row ticked and changed, and marks the form dirty', async () => {
    const c = make();
    const data = await opened(c);
    expect(c.dirty()).toBe(false);
    const created = tx('exp-9', { reference: 'Expense', Debit: 0, Credit: 1.5 });
    data.onEntryCreated!(created);
    const rows = c.transactions();
    expect(rows.map(r => r.id)).toEqual(['a', 'b', 'exp-9']);
    expect(rows[2]).toMatchObject({ id: 'exp-9', reconcile: true, isChanged: true, Credit: 1.5 });
    expect(rows[0].reconcile).toBe(false);          // the other rows are untouched
    expect(rows[1].reconcile).toBe(true);
    expect(c.dirty()).toBe(true);
  });

  it('a row that is already in the sheet is ignored: no duplicate, no change, not dirty', async () => {
    const c = make();
    const data = await opened(c);
    data.onEntryCreated!(tx('exp-9'));
    const after = c.transactions();
    c.dirty.set(false);
    data.onEntryCreated!(tx('exp-9'));              // the same row again
    data.onEntryCreated!(tx('a'));                  // a row that was loaded with the sheet
    expect(c.transactions()).toBe(after);
    expect(c.transactions().filter(r => r.id === 'exp-9')).toHaveLength(1);
    expect(c.dirty()).toBe(false);
  });

  it('does not open for a period that is not in progress (unchanged behaviour)', async () => {
    const c = make();
    c.status.set('reconciled');
    await c.openFileReconcile();
    expect(modalOpen).not.toHaveBeenCalled();
  });
});
