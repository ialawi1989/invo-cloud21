import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { AuthService } from '@core/auth/services/auth.service';
import { CompanyService } from '@core/auth/services/company.service';
import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { FileReconcileModalComponent } from '../components/file-reconcile-modal/file-reconcile-modal.component';
import { CreateEntryService } from '../create-entry/services/create-entry.service';
import { parseGenericCsv } from '../pages/file-reconciliation/utils/file-reconciliation-csv';
import { FileReconciliationComponent } from '../pages/file-reconciliation/file-reconciliation.component';
import { ReconciliationFilesService } from '../reconciliation-files/services/reconciliation-files.service';
import { BankingOverviewService } from '../services/banking-overview.service';
import { ReconciliationTransaction } from '../services/banking-overview.types';
import { BankRulesApi } from './services/bank-rules-api.service';
import { FakeRulesServer } from './utils/server-rules.testkit';

const book = (id: string, over: Partial<ReconciliationTransaction>): ReconciliationTransaction => ({
  id, reference: 'Invoice Payment', referenceId: null, referenceNumber: `X-${id}`, transactionDetails: '', date: '2026-11-05',
  Debit: 0, Credit: 0, reconcile: false, reconciliationId: null, ...over,
} as ReconciliationTransaction);

// One statement line matches a ledger row (100), one stays "not in books" (7.5), one more credit line also stays.
const CSV_TEXT = ['Date,Description,Debit,Credit', '2026-11-05,Daily POS settlement,,100.000', '2026-11-06,Bank fee card,7.500,', '2026-11-07,Salary Nov,,50.000'].join('\n');
const BOOKS = [book('a', { Debit: 100, date: '2026-11-05' })];

const IDENTITY = [
  { provide: CompanyService, useValue: { currentCompany: () => ({ id: 'co-1' }), settings: () => ({ settings: { afterDecimal: 3 } }) } },
  { provide: AuthService, useValue: { currentEmployee: { id: 'emp-1' } } },
];

describe('the Rules button on the file page', () => {
  let allow: boolean;
  let modalOpen: ReturnType<typeof vi.fn>;

  const make = async (identity = true) => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: BankRulesApi, useValue: new FakeRulesServer() },
        ...(identity ? IDENTITY : []),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'bank-1' } } } },
        { provide: Router, useValue: { navigate: vi.fn().mockResolvedValue(true) } },
        { provide: BankingOverviewService, useValue: {
          getReconciliationList: vi.fn().mockResolvedValue({ list: [], count: 0, pageCount: 1 }),
          getTransactions: vi.fn(async () => ({ list: BOOKS, count: 1, pageCount: 1 })),
          getTransactionsByTransactionNumber: vi.fn().mockResolvedValue([]), getAccountName: vi.fn().mockResolvedValue('Main bank'),
        } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } },
        { provide: PrivilegeService, useValue: { check: () => allow } },
        { provide: ModalService, useValue: { open: modalOpen } },
        { provide: CreateEntryService, useValue: { checkLedger: vi.fn() } },
        { provide: ReconciliationFilesService, useValue: { upload: vi.fn(), list: vi.fn().mockResolvedValue([]), downloadUrl: vi.fn(), remove: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(FileReconciliationComponent);
    const c = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    c.accountId.set('bank-1');
    c.accountName.set('Main bank');
    c.file1.set(parseGenericCsv(CSV_TEXT));
    c.file1Name.set('stmt.csv');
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
    await fixture.whenStable();
    fixture.detectChanges();
    return { c, fixture, el: fixture.nativeElement as HTMLElement };
  };
  const button = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('app-bank-rules-button button');

  beforeEach(() => { allow = true; modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(undefined) })); });

  it('sits in the guarded page next to Save and Export, and opens the manager with the page\'s store and lines', async () => {
    const { c, el } = await make();
    expect(el.querySelector('.fr-save app-bank-rules-button')).not.toBeNull();
    expect(button(el)!.disabled).toBe(false);
    button(el)!.click();
    await vi.waitFor(() => expect(modalOpen).toHaveBeenCalledTimes(1));
    const data = modalOpen.mock.calls[0][1].data;
    expect(data.store).toBe(c.rulesStore);
    expect(data.accountName).toBe('Main bank');
    expect(data.lines().subjects.length).toBe(3);
  });

  it('the S1 entry rule is not bypassed: with the page blocked there is no Rules button', async () => {
    const { c, fixture, el } = await make();
    for (const state of ['hidden', 'blocked', 'error']) {
      c.entry.set(state as never);
      fixture.detectChanges();
      expect(el.querySelector('app-bank-rules-button'), state).toBeNull();
    }
  });

  it('without an add privilege (canCreateEntries false) there is no Rules button', async () => {
    allow = false;
    const { c, el } = await make();
    expect(c.canCreateEntries).toBe(false);
    expect(el.querySelector('app-bank-rules-button')).toBeNull();
  });

  it('the rules belong to company + bank account, shared by its employees (the key carries those two)', async () => {
    const { c } = await make();
    expect(c.rulesStore.key()).toBe('invo:bank-rules:v2:co-1:bank-1');
  });

  it('without a known company or employee the store is inert: the button is disabled with a short hint', async () => {
    const { c, el } = await make(false);
    expect(c.rulesStore.inert()).toBe(true);
    expect(button(el)!.disabled).toBe(true);
    expect(el.querySelector('app-bank-rules-button')!.textContent).toContain('INERT_HINT');
    button(el)!.click();
    expect(modalOpen).not.toHaveBeenCalled();
  });

  it('the lines come from Create entry\'s own row-to-line function: descriptions and sides are the ones its list shows', async () => {
    const { c } = await make();
    const snap = c.ruleLines();
    const view = c.flow.view();
    expect(view).toHaveLength(2);                                                       // two lines are not in books
    expect(snap.subjects).toHaveLength(3);                                              // all three statement lines
    const byDescription = (d: string) => snap.subjects.findIndex(s => s.description === d);
    expect(snap.subjects[byDescription('Daily POS settlement')]).toMatchObject({ minor: 100000, side: 'credit' });
    expect(snap.subjects[byDescription('Bank fee card')]).toMatchObject({ minor: 7500, side: 'debit' });
    expect(snap.notInBooks[byDescription('Daily POS settlement')]).toBe(false);          // matched
    expect(snap.notInBooks[byDescription('Bank fee card')]).toBe(true);
    expect(snap.notInBooks[byDescription('Salary Nov')]).toBe(true);
    for (const v of view) expect(snap.subjects.some(s => s.description === v.line.description)).toBe(true);
  });

  it('a line whose entry was already created is no longer "still not in books"', async () => {
    const { c } = await make();
    const target = c.flow.view().find(v => v.line.description === 'Bank fee card')!;
    // The flow keeps its per-line state in its own store; ask it to say a line has a state, as after a create.
    vi.spyOn(c.flow, 'view').mockReturnValue(c.flow.view().map(v => (v === target ? { ...v, state: { kind: 'created', id: 'x', rowId: 'y' } as never } : v)));
    const snap = c.ruleLines();
    const i = snap.subjects.findIndex(s => s.description === 'Bank fee card');
    expect(snap.notInBooks[i]).toBe(false);
    expect(snap.notInBooks[snap.subjects.findIndex(s => s.description === 'Salary Nov')]).toBe(true);
  });
});

describe('the Rules button in the reconcile modal', () => {
  let allow: boolean;
  let modalOpen: ReturnType<typeof vi.fn>;

  const make = (accountId: string | undefined = 'bank-1', identity = true) => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: BankRulesApi, useValue: new FakeRulesServer() },
        ...(identity ? IDENTITY : []),
        { provide: MODAL_DATA, useValue: { transactions: BOOKS, accountId, from: '2026-11-01', to: '2026-11-30', onEntryCreated: vi.fn() } },
        { provide: MODAL_REF, useValue: { close: vi.fn(), dismiss: vi.fn() } },
        { provide: ToastService, useValue: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } },
        { provide: PrivilegeService, useValue: { check: () => allow } },
        { provide: ModalService, useValue: { open: modalOpen } },
        { provide: CreateEntryService, useValue: { checkLedger: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(FileReconcileModalComponent);
    const c = fixture.componentInstance;
    c.applyFile(parseGenericCsv(CSV_TEXT), 'stmt.csv');
    c.dateWindow.set(0);
    c.amountTol.set(0);
    c.method.set('amount-date');
    fixture.detectChanges();
    return { c, fixture, el: fixture.nativeElement as HTMLElement };
  };

  beforeEach(() => { allow = true; modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(undefined) })); });

  it('is in the result area and opens the manager with the modal\'s store and lines', async () => {
    const { c, el } = make();
    const btn = el.querySelector<HTMLButtonElement>('app-bank-rules-button button')!;
    expect(btn).not.toBeNull();
    expect(btn.disabled).toBe(false);
    btn.click();
    await vi.waitFor(() => expect(modalOpen).toHaveBeenCalledTimes(1));
    expect(modalOpen.mock.calls[0][1].data.store).toBe(c.rulesStore);
    expect(modalOpen.mock.calls[0][1].data.lines().subjects.length).toBe(3);
  });

  it('the key carries company and the bank account of the modal', () => {
    expect(make('bank-9').c.rulesStore.key()).toBe('invo:bank-rules:v2:co-1:bank-9');
  });

  it('without a bank account (no Create entry flow) there is no Rules button, and the store is inert', () => {
    const { c, el } = make('');
    expect(c.flow).toBeNull();
    expect(c.rulesStore.inert()).toBe(true);
    expect(el.querySelector('app-bank-rules-button')).toBeNull();
  });

  it('without add privileges there is no flow and no Rules button', () => {
    allow = false;
    const { c, el } = make();
    expect(c.flow).toBeNull();
    expect(el.querySelector('app-bank-rules-button')).toBeNull();
  });

  it('the modal\'s lines come from Create entry\'s own row-to-line function', () => {
    const { c } = make();
    const snap = c.ruleLines();
    expect(snap.subjects.map(s => s.description).sort()).toEqual(['Bank fee card', 'Daily POS settlement', 'Salary Nov']);
    expect(snap.notInBooks.filter(Boolean)).toHaveLength(2);
  });
});
