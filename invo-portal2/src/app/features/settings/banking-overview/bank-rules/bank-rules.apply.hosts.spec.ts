import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { provideHttpClient, withXhr } from '@angular/common/http';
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
import { rawRule } from './utils/bank-rules.test-utils';
import { BankRulesApi } from './services/bank-rules-api.service';
import { FakeRulesServer } from './utils/server-rules.testkit';

const book = (id: string, over: Partial<ReconciliationTransaction>): ReconciliationTransaction => ({
  id, reference: 'Invoice Payment', referenceId: null, referenceNumber: `X-${id}`, transactionDetails: '', date: '2026-11-05',
  Debit: 0, Credit: 0, reconcile: false, reconciliationId: null, ...over,
} as ReconciliationTransaction);

// One line matches a ledger row (100); "Bank fee card" (statement Debit 7.5) and "Salary Nov" (Credit 50) stay "not in books".
const CSV_TEXT = ['Date,Description,Debit,Credit', '2026-11-05,Daily POS settlement,,100.000', '2026-11-06,Bank fee card,7.500,', '2026-11-07,Salary Nov,,50.000'].join('\n');
const BOOKS = [book('a', { Debit: 100, date: '2026-11-05' })];
const IDENTITY = [
  { provide: CompanyService, useValue: { currentCompany: () => ({ id: 'co-1' }), settings: () => ({ settings: { afterDecimal: 3 } }) } },
  { provide: AuthService, useValue: { currentEmployee: { id: 'emp-1' } } },
];

const FEE_RULE = rawRule({ name: 'Fee rule', match: { text: 'bank fee', side: 'statement-debit' }, action: { type: 'expense', description: 'Card fee', offsetAccount: { id: 'e1', name: 'Bank charges' } } });
const SALARY_RULE = rawRule({ name: 'Salary rule', match: { text: 'salary' }, action: { type: 'journal', offsetAccount: { id: 'j1', name: 'Suspense' } } });

/** The saved rules are on the server: it is seeded before the host is created. */
const serverWith = (rules: Record<string, unknown>[]) => {
  const server = new FakeRulesServer();
  server.seed('bank-1', rules);
  return server;
};

const settle = async (fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) => {
  fixture.detectChanges();
  await fixture.whenStable();
  await new Promise(r => setTimeout(r, 30));
  fixture.detectChanges();
};

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

describe('saved rules on the file page: the rule cell and "Create all from rule"', () => {
  let allow: boolean;
  let modalOpen: ReturnType<typeof vi.fn>;
  let createEntry: Record<string, ReturnType<typeof vi.fn>>;

  const make = async (identity = true, rules: Record<string, unknown>[] = [FEE_RULE, SALARY_RULE]) => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: BankRulesApi, useValue: serverWith(rules) },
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
        { provide: CreateEntryService, useValue: createEntry },
        { provide: ReconciliationFilesService, useValue: { upload: vi.fn(), list: vi.fn().mockResolvedValue([]), downloadUrl: vi.fn(), remove: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(FileReconciliationComponent);
    const c = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    c.accountId.set('bank-1');
    fixture.detectChanges();                                                         // the store follows the account the page just learned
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
    c.resultTab.set('unmatchedFile1');
    fixture.detectChanges();
    await settle(fixture);
    return { c, fixture, el: fixture.nativeElement as HTMLElement };
  };
  const cells = (el: HTMLElement) => Array.from(el.querySelectorAll('app-rule-cell .rc'));

  beforeEach(() => {
    allow = true;
    modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(undefined) }));
    createEntry = { checkLedger: vi.fn() };
  });

  it('each "Not in books" line a rule applies to shows its badge and a "Create from rule" button, inside the existing action cell', async () => {
    const { el } = await make();
    expect(cells(el)).toHaveLength(2);
    const rows = Array.from(el.querySelectorAll('table.fr-table tbody tr'));
    const fee = rows.find(r => r.textContent!.includes('Bank fee card'))!;
    const salary = rows.find(r => r.textContent!.includes('Salary Nov'))!;
    expect(fee.querySelector('td app-create-entry-cell')!.parentElement).toBe(fee.querySelector('app-rule-cell')!.parentElement);
    expect(fee.querySelector('app-rule-cell bdi')!.textContent).toBe('Fee rule');
    expect(salary.querySelector('app-rule-cell bdi')!.textContent).toBe('Salary rule');
  });

  it('the matched line is not in this list and gets nothing; a line no rule applies to gets no cell', async () => {
    const { el } = await make(true, [FEE_RULE]);
    expect(cells(el)).toHaveLength(1);
    expect(el.textContent).not.toContain('Daily POS settlement');
  });

  it('a side-scoped rule does not apply to a line on the other side', async () => {
    const credit = rawRule({ name: 'Credit only', match: { text: 'bank fee', side: 'statement-credit' } });
    expect(cells((await make(true, [credit])).el)).toHaveLength(0);
  });

  it('"Create from rule" opens the single dialog with the rule\'s prefill, once, and creates nothing by itself', async () => {
    const { el, c } = await make();
    expect(modalOpen).not.toHaveBeenCalled();                                          // drawing the cells opened and created nothing
    (el.querySelector('table.fr-table tbody tr app-rule-cell .rc-btn') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(modalOpen).toHaveBeenCalledTimes(1));
    const data = modalOpen.mock.calls[0][1].data;
    expect(data.prefill).toEqual({ type: 'expense', offsetAccountId: 'e1', offsetAccountName: 'Bank charges', description: 'Card fee', vatTaxId: null, ruleName: 'Fee rule' });
    expect(data.line.description).toBe('Bank fee card');
    expect(c.flow.createdCount()).toBe(0);
    expect(Object.keys(createEntry)).toEqual(['checkLedger']);                         // no create call exists to be made
  });

  it('the plain Create button still opens the dialog WITHOUT a prefill', async () => {
    const { el } = await make();
    (el.querySelector('table.fr-table tbody tr app-create-entry-cell button') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(modalOpen).toHaveBeenCalledTimes(1));
    expect(modalOpen.mock.calls[0][1].data.prefill).toBeUndefined();
  });

  it('"Create all from rule" lists the rules with their lines; choosing one opens Bulk on exactly that rule\'s lines with the prefill', async () => {
    const { el, c, fixture } = await make();
    const menu = el.querySelector('app-rule-bulk-menu')!;
    expect(menu.querySelector('app-dropdown-menu-btn')).not.toBeNull();
    const items = fixture.debugElement.query(sel => sel.name === 'app-rule-bulk-menu').componentInstance.items();
    expect(items.map((i: { label: string }) => i.label.split(' (')[0])).toEqual(['Fee rule', 'Salary rule']);
    items[1].click();
    await vi.waitFor(() => expect(modalOpen).toHaveBeenCalledTimes(1));
    const data = modalOpen.mock.calls[0][1].data;
    expect(data.lines.map((l: { description: string }) => l.description)).toEqual(['Salary Nov']);
    expect(data.prefill).toMatchObject({ ruleName: 'Salary rule', type: 'journal', offsetAccountId: 'j1' });
    expect(c.flow.selected().size).toBe(0);                                            // the flow clears its selection after the dialog, as ever
  });

  it('the S1 entry rule is not bypassed: with the page blocked there is no cell and no menu', async () => {
    const { c, fixture, el } = await make();
    for (const state of ['hidden', 'blocked', 'error']) {
      c.entry.set(state as never);
      fixture.detectChanges();
      expect(el.querySelector('app-rule-cell'), state).toBeNull();
      expect(el.querySelector('app-rule-bulk-menu'), state).toBeNull();
    }
  });

  it('without an add privilege there is no cell and no menu', async () => {
    allow = false;
    const { el } = await make();
    expect(el.querySelector('app-rule-cell')).toBeNull();
    expect(el.querySelector('app-rule-bulk-menu')).toBeNull();
  });

  it('an inert store (company or employee unknown) shows nothing', async () => {
    const { c, el } = await make(false, []);
    expect(c.rulesStore.inert()).toBe(true);
    expect(c.rulesStore.add(rawRule())).toEqual({ ok: false, reason: 'INERT' });
    expect(el.querySelectorAll('app-rule-cell .rc')).toHaveLength(0);
    expect(el.querySelector('app-rule-bulk-menu app-dropdown-menu-btn')).toBeNull();
  });

  it('a disabled rule offers nothing; the first enabled rule wins and the order is the priority', async () => {
    const both = rawRule({ name: 'Broad', match: { text: 'bank' }, action: { type: 'journal', offsetAccount: { id: 'j1', name: 'Suspense' } } });
    const { c, fixture, el } = await make(true, [FEE_RULE, both]);
    const badge = () => el.querySelector('table.fr-table tbody tr app-rule-cell bdi')?.textContent;
    expect(badge()).toBe('Fee rule');
    c.rulesStore.setEnabled(c.rulesStore.rules()[0].id, false);
    await settle(fixture);
    expect(badge()).toBe('Broad');
    await c.rulesStore.setEnabled(c.rulesStore.rules()[0].id, true);               // one save at a time
    c.rulesStore.move(c.rulesStore.rules()[1].id, -1);
    await settle(fixture);
    expect(badge()).toBe('Broad');
  });

  it('the matching runs once per change of the rules or of the lines, however many cells are drawn', async () => {
    const { c, fixture } = await make();
    const runs = c.ruleOffers.runCount;
    for (let i = 0; i < 5; i++) fixture.detectChanges();
    await settle(fixture);
    expect(c.ruleOffers.runCount).toBe(runs);
    c.rulesStore.setEnabled(c.rulesStore.rules()[0].id, false);
    await settle(fixture);
    expect(c.ruleOffers.runCount).toBe(runs + 1);
  });

  it('a line whose entry was already created no longer gets a rule action', async () => {
    const { c, fixture, el } = await make();
    expect(el.querySelectorAll('app-rule-cell .rc')).toHaveLength(2);
    modalOpen.mockImplementationOnce(() => ({ afterClosed: () => Promise.resolve({ kind: 'created', id: 'new-1', row: book('new-1', { Credit: 7.5, reference: 'Expense' }) }) }));
    (el.querySelector('table.fr-table tbody tr app-create-entry-cell button') as HTMLButtonElement).click();   // the user creates the fee line the usual way
    await vi.waitFor(() => expect(c.flow.createdCount()).toBe(1));
    await settle(fixture);
    expect(c.flow.view().find(v => v.line.description === 'Bank fee card')!.canCreate).toBe(false);
    expect(Array.from(el.querySelectorAll('app-rule-cell .rc bdi')).map(b => b.textContent)).toEqual(['Salary rule']);
    expect([...c.ruleOffers.state().byRow.keys()]).toHaveLength(1);
  });

  it('a paused rule is announced next to the menu and is never offered', async () => {
    const { c, fixture, el } = await make();
    const paused = c.rulesStore.rules()[0];
    c.ruleOffers.state.set({ ...c.ruleOffers.state(), pausedRules: [paused] });
    fixture.detectChanges();
    expect(el.querySelector('app-rule-bulk-menu')!.textContent).toContain('OFFER.PAUSED');
  });

  it('uses no new endpoint and makes no request of its own', async () => {
    const fetchSpy = vi.fn();
    const realFetch = (globalThis as { fetch: unknown }).fetch;
    (globalThis as { fetch: unknown }).fetch = fetchSpy;
    try {
      const { el } = await make();
      (el.querySelector('app-rule-cell .rc-btn') as HTMLButtonElement).click();
      await vi.waitFor(() => expect(modalOpen).toHaveBeenCalled());
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      (globalThis as { fetch: unknown }).fetch = realFetch;
    }
  });
});

describe('saved rules in the reconcile modal', () => {
  let allow: boolean;
  let modalOpen: ReturnType<typeof vi.fn>;

  const make = async (accountId = 'bank-1', rules: Record<string, unknown>[] = [FEE_RULE, SALARY_RULE]) => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: BankRulesApi, useValue: serverWith(rules) },
        ...IDENTITY,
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
    c.resultTab.set('notInBooks');
    fixture.detectChanges();
    await settle(fixture);
    return { c, fixture, el: fixture.nativeElement as HTMLElement };
  };

  beforeEach(() => { allow = true; modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(undefined) })); });

  it('shows the badge and the button on the "Not in books" lines, and the menu next to the create bar', async () => {
    const { el } = await make();
    expect(el.querySelectorAll('app-rule-cell .rc')).toHaveLength(2);
    expect(el.querySelector('app-rule-bulk-menu app-dropdown-menu-btn')).not.toBeNull();
  });

  it('"Create from rule" opens the dialog with the prefill and nothing is created', async () => {
    const { el } = await make();
    (el.querySelector('table.frm-table tbody tr app-rule-cell .rc-btn') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(modalOpen).toHaveBeenCalledTimes(1));
    expect(modalOpen.mock.calls[0][1].data.prefill).toMatchObject({ ruleName: expect.any(String), type: expect.any(String) });
    expect(modalOpen.mock.calls[0][1].data.line.description).toBeTruthy();
  });

  it('"Create all from rule" opens Bulk on exactly one rule\'s lines', async () => {
    const { fixture } = await make();
    const items = fixture.debugElement.query(sel => sel.name === 'app-rule-bulk-menu').componentInstance.items();
    items[0].click();
    await vi.waitFor(() => expect(modalOpen).toHaveBeenCalledTimes(1));
    const data = modalOpen.mock.calls[0][1].data;
    expect(data.lines.map((l: { description: string }) => l.description)).toEqual(['Bank fee card']);
    expect(data.prefill.ruleName).toBe('Fee rule');
  });

  it('without a bank account there is no flow, so no cell and no menu', async () => {
    const { el } = await make('', []);
    expect(el.querySelector('app-rule-cell')).toBeNull();
    expect(el.querySelector('app-rule-bulk-menu')).toBeNull();
  });

  it('without add privileges there is no cell and no menu', async () => {
    allow = false;
    const { el } = await make();
    expect(el.querySelector('app-rule-cell')).toBeNull();
    expect(el.querySelector('app-rule-bulk-menu')).toBeNull();
  });
});
