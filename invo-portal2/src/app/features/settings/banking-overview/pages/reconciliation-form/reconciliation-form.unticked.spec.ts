import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { ReconciliationFilesService } from '../../reconciliation-files/services/reconciliation-files.service';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { ReconciliationTransaction, SaveReconciliationPayload } from '../../services/banking-overview.types';
import { ReconciliationFormComponent } from './reconciliation-form.component';

// Phase 4D: a saved row the user unticks has to be SENT (unticked), or the server never releases it.
const tx = (id: string, reconcile: boolean, Debit = 0, Credit = 0): ReconciliationTransaction => ({
  id, reference: 'Expense', referenceId: null, referenceNumber: id, transactionDetails: '', date: '2026-11-05',
  Debit, Credit, reconcile, isChanged: false,
} as ReconciliationTransaction);

/** a and b are held by the period; c and d never were. */
const ROWS = () => [tx('a', true, 10), tx('b', true, 0, 4), tx('c', false, 7), tx('d', false, 0, 2)];

describe('ReconciliationFormComponent: which rows a save sends', () => {
  let saveResult: ReturnType<typeof vi.fn>;
  let undoResult: ReturnType<typeof vi.fn>;
  let records: ReturnType<typeof vi.fn>;

  const make = async (id = 'r1', status: 'in-progress' | 'reconciled' = 'in-progress') => {
    const service = {
      saveResult, undoResult, getReconciliationRecords: records,
      getAccountName: vi.fn().mockResolvedValue('Bank'),
      getReconciliation: vi.fn().mockResolvedValue({ id: 'r1', status, attachment: [], closingBalance: 6, from: '2026-11-01', to: '2026-11-30' }),
      getReconciliationDate: vi.fn().mockResolvedValue({ date: '2026-11-01', minDate: '1970-01-01' }),
      getOpeningBalance: vi.fn().mockResolvedValue({ Debit: 0, Credit: 0, transactionDetails: 'Opening Balance', date: '2026-11-01' }),
      getTransactions: vi.fn().mockResolvedValue({ list: [], count: 0, pageCount: 1 }),
    };
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: BankingOverviewService, useValue: service },
        { provide: PrivilegeService, useValue: { check: () => true } },
        { provide: Router, useValue: { navigate: vi.fn().mockResolvedValue(true) } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: (k: string) => (k === 'id' ? id : 'bank-1') } } } },
        { provide: ModalService, useValue: { open: vi.fn(() => ({ afterClosed: () => Promise.resolve(true) })) } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } },
        { provide: ReconciliationFilesService, useValue: { upload: vi.fn(), list: vi.fn().mockResolvedValue([]), downloadUrl: vi.fn(), remove: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(ReconciliationFormComponent);
    const c = fixture.componentInstance;
    fixture.detectChanges();
    await vi.waitFor(() => expect(c.loading()).toBe(false));
    await fixture.whenStable();
    return c;
  };

  const row = (c: ReconciliationFormComponent, id: string) => c.transactions().find(t => t.id === id)!;
  const toggle = (c: ReconciliationFormComponent, ...ids: string[]) => ids.forEach(id => c.toggleRow(row(c, id)));
  /** What the last save sent, as `id:ticked`. */
  const sent = () => (saveResult.mock.calls.at(-1)![0] as SaveReconciliationPayload).transactions.map(t => `${t.id}:${t.reconcile}`);

  beforeEach(() => {
    saveResult = vi.fn(async () => ({ ok: true, message: '' }));
    undoResult = vi.fn(async () => ({ ok: true, message: '' }));
    records = vi.fn(async () => ROWS());
  });

  it('nothing changed: the ticked rows only, as before', async () => {
    const c = await make();
    await c.saveDraft();
    expect(sent()).toEqual(['a:true', 'b:true']);
  });

  it('a saved row the user unticks is sent unticked, so the server releases it', async () => {
    const c = await make();
    toggle(c, 'a');
    await c.saveDraft();
    expect(sent()).toEqual(['a:false', 'b:true']);
  });

  it('every saved row unticked: they are all sent, unticked', async () => {
    const c = await make();
    toggle(c, 'a', 'b');
    await c.saveDraft();
    expect(sent()).toEqual(['a:false', 'b:false']);
  });

  it('a row that was never saved is never sent unticked, however often it was toggled', async () => {
    const c = await make();
    toggle(c, 'c', 'c', 'd', 'd', 'c', 'c');
    expect(row(c, 'c')).toMatchObject({ reconcile: false, isChanged: true });
    await c.saveDraft();
    expect(sent()).toEqual(['a:true', 'b:true']);
  });

  it('select all then clear all: only the saved rows go, unticked', async () => {
    const c = await make();
    c.toggleSelectAll(true);
    c.toggleSelectAll(false);
    await c.saveDraft();
    expect(sent()).toEqual(['a:false', 'b:false']);
  });

  it('a row just ticked is sent ticked', async () => {
    const c = await make();
    toggle(c, 'c');
    await c.saveDraft();
    expect(sent()).toEqual(['a:true', 'b:true', 'c:true']);
  });

  it('an entry created on the sheet and then unticked was never saved: not sent', async () => {
    const c = await make();
    (c as unknown as { appendCreatedRow(r: ReconciliationTransaction): void }).appendCreatedRow(tx('new', false, 3));
    toggle(c, 'new');
    expect(row(c, 'new').reconcile).toBe(false);
    await c.saveDraft();
    expect(sent()).toEqual(['a:true', 'b:true']);
  });

  it('a new period sends the ticked rows only', async () => {
    const c = await make('0');
    c.status.set('in-progress');
    c.fromDate.set('2026-12-01'); c.toDate.set('2026-12-31'); c.closingBalance.set(5);
    c.transactions.set([tx('x', false, 5), tx('y', false, 1)]);
    toggle(c, 'x', 'y', 'y');
    await c.saveDraft();
    expect(sent()).toEqual(['x:true']);
  });

  it('reconcile: after the save, the rows the period holds are the ones its total counts', async () => {
    const c = await make();
    toggle(c, 'b', 'c');                                                      // release b, take c: 10 + 7
    c.closingBalance.set(17);
    expect(c.canSave()).toBe(true);
    await c.save();
    expect((saveResult.mock.calls[0][0] as SaveReconciliationPayload).status).toBe('reconciled');
    // What the server does: tag the ticked rows it was sent, release the unticked ones, leave the rest.
    const held = new Set(['a', 'b']);
    for (const t of (saveResult.mock.calls[0][0] as SaveReconciliationPayload).transactions) t.reconcile ? held.add(t.id) : held.delete(t.id);
    expect([...held].sort()).toEqual(['a', 'c']);
    const total = c.transactions().filter(t => held.has(t.id)).reduce((n, t) => n + (t.Debit ?? 0) - (t.Credit ?? 0), 0);
    expect(total).toBe(c.clearedAmount());
  });

  it('a reload replaces the remembered rows with the ones it loaded', async () => {
    records.mockResolvedValueOnce([tx('a', true, 10), tx('b', true, 0, 4)]);
    const c = await make('r1', 'reconciled');
    records.mockResolvedValue([tx('a', false, 10), tx('b', true, 0, 4)]);      // what is held now
    await c.undoReconciliation();
    await vi.waitFor(() => expect(c.loading()).toBe(false));
    c.status.set('in-progress');
    toggle(c, 'b');
    await c.saveDraft();
    expect(sent()).toEqual(['b:false']);                                       // a is no longer held: not sent
  });

  it('a reload that fails keeps the remembered rows that belong to the rows still on screen', async () => {
    records.mockResolvedValueOnce([tx('a', true, 10)]);
    const c = await make('r1', 'reconciled');
    records.mockRejectedValue(new Error('offline'));
    await c.undoReconciliation();
    await vi.waitFor(() => expect(c.loading()).toBe(false));
    c.status.set('in-progress');
    toggle(c, 'a');
    await c.saveDraft();
    expect(sent()).toEqual(['a:false']);
  });
});
