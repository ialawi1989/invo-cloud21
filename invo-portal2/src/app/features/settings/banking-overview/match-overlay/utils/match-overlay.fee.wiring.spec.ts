import * as fs from 'fs';
import * as path from 'path';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { FileReconcileModalComponent } from '../../components/file-reconcile-modal/file-reconcile-modal.component';
import { CreateEntryService } from '../../create-entry/services/create-entry.service';
import { CreateOutcome } from '../../create-entry/models/create-entry.types';
import { parseGenericCsv } from '../../pages/file-reconciliation/utils/file-reconciliation-csv';
import { FileReconciliationComponent } from '../../pages/file-reconciliation/file-reconciliation.component';
import { ReconciliationFilesService } from '../../reconciliation-files/services/reconciliation-files.service';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { ReconciliationTransaction } from '../../services/banking-overview.types';

const book = (id: string, over: Partial<ReconciliationTransaction>): ReconciliationTransaction => ({
  id, reference: 'Invoice Payment', referenceId: null, referenceNumber: `X-${id}`, transactionDetails: '', date: '2026-11-05',
  Debit: 0, Credit: 0, reconcile: false, reconciliationId: null, ...over,
} as ReconciliationTransaction);

const HEAD = 'Date,Description,Reference,Debit,Credit';
const ADD = 'expenseSecurity.actions.add.access';
const created = (id = 'fee-1'): CreateOutcome => ({ kind: 'created', id, row: book(id, { reference: 'Expense', Credit: 0.5 }) });

// ───────────────────────────── the reconcile modal ─────────────────────────────

describe('FileReconcileModalComponent: bank fee matching', () => {
  let granted: string[];
  let modalOpen: ReturnType<typeof vi.fn>;
  let onEntryCreated: ReturnType<typeof vi.fn>;
  let outcome: CreateOutcome | null;

  const make = (csv: string, books: ReconciliationTransaction[], tune: (c: FileReconcileModalComponent) => void = () => undefined) => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: { transactions: books, accountId: 'bank-1', from: '2026-01-01', to: '2026-12-31', onEntryCreated } },
        { provide: MODAL_REF, useValue: { close: vi.fn(), dismiss: vi.fn() } },
        { provide: ToastService, useValue: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } },
        { provide: PrivilegeService, useValue: { check: (k: string) => granted.includes(k) } },
        { provide: ModalService, useValue: { open: modalOpen } },
        { provide: CreateEntryService, useValue: { checkLedger: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(FileReconcileModalComponent);
    const c = fixture.componentInstance;
    c.applyFile(parseGenericCsv(csv), 'statement.csv');
    c.dateWindow.set(0);
    c.amountTol.set(0);
    c.method.set('amount-date');
    tune(c);
    fixture.detectChanges();
    return { c, fixture, el: fixture.nativeElement as HTMLElement };
  };

  const CSV = [HEAD, '2026-11-05,POS settlement,TRX-9,,99.500'].join('\n');          // a statement Credit of 99.500
  const BOOKS = [book('l', { Debit: 100, date: '2026-11-05' })];                       // a ledger Debit of 100.000

  beforeEach(() => {
    granted = ['reconciliationSecurity.actions.view.access', ADD];
    onEntryCreated = vi.fn();
    outcome = created();
    modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(outcome) }));
  });

  it('with the tolerance at 0 (the default) nothing is fee-matched', () => {
    const { c } = make(CSV, BOOKS);
    expect(c.overlay.feeTolerance()).toBe(0);
    expect(c.result()!.matched).toHaveLength(0);
  });

  it('the Bank fee tolerance field changes the result at once, and the existing tolerance is untouched', () => {
    const { c, fixture, el } = make(CSV, BOOKS);
    c.setupOpen.set(true);                                                     // the rules fold away once there is a result
    fixture.detectChanges();
    const inputs = el.querySelectorAll<HTMLInputElement>('.frm-rules .frm-num input');
    expect(inputs).toHaveLength(3);                                           // date window, tolerance, bank fee tolerance
    inputs[2].value = '0.5';
    inputs[2].dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(c.overlay.feeTolerance()).toBe(0.5);
    expect(c.amountTol()).toBe(0);
    expect(c.result()!.matched).toHaveLength(1);
    expect(c.overlay.info(c.result())!.groups[0]).toMatchObject({ origin: 'fee', fee: 500 });
  });

  it('a fee group reaches apply-to-form like any matched pair', () => {
    const { c } = make(CSV, BOOKS, x => x.overlay.setFeeTolerance(0.5));
    expect(c.matchedIds()).toEqual(['l']);
  });

  it('the second flow offers ONE line: the fee, as an expense out of the account, nothing created yet', () => {
    const { c } = make(CSV, BOOKS, x => x.overlay.setFeeTolerance(0.5));
    expect(c.feeFlow).not.toBeNull();
    const rows = c.feeFlow!.view();
    expect(rows).toHaveLength(1);
    expect(rows[0].line).toMatchObject({ amount: 0.5, direction: 'out', date: '2026-11-05', reference: 'TRX-9' });
    expect(rows[0].line.description).toContain('POS settlement');
    expect(rows[0].canCreate).toBe(true);
    expect(modalOpen).not.toHaveBeenCalled();
  });

  it('rendering and changing the tolerance never opens the dialog (nothing is created without a click)', () => {
    const { c, fixture } = make(CSV, BOOKS);
    c.overlay.setFeeTolerance(0.5);
    c.overlay.setFeeTolerance(0.6);
    fixture.detectChanges();
    expect(modalOpen).not.toHaveBeenCalled();
  });

  it('"Create fee entry" opens the EXISTING Create entry dialog prefilled; the created entry is reported to the form', async () => {
    const { c } = make(CSV, BOOKS, x => x.overlay.setFeeTolerance(0.5));
    await c.feeFlow!.createOne(c.feeFlow!.view()[0]);
    expect(modalOpen).toHaveBeenCalledTimes(1);
    const data = modalOpen.mock.calls[0][1].data;
    expect(data.line).toMatchObject({ amount: 0.5, direction: 'out', date: '2026-11-05' });
    expect(data.accountId).toBe('bank-1');
    expect(modalOpen.mock.calls[0][1].closeable).toBe(false);                   // the dialog's own confirmation, not dismissible by accident
    expect(onEntryCreated).toHaveBeenCalledTimes(1);
  });

  it('after a successful create the fee is booked, the group stays matched, and a second create is impossible', async () => {
    const { c } = make(CSV, BOOKS, x => x.overlay.setFeeTolerance(0.5));
    await c.feeFlow!.createOne(c.feeFlow!.view()[0]);
    const after = c.feeFlow!.view()[0];
    expect(after.state?.kind).toBe('created');
    expect(after.canCreate).toBe(false);
    expect(c.result()!.matched).toHaveLength(1);
    await c.feeFlow!.createOne(after);
    expect(modalOpen).toHaveBeenCalledTimes(1);                                // no second dialog, no second entry
  });

  it('a dismissed dialog creates nothing and leaves the button available', async () => {
    outcome = null;
    const { c } = make(CSV, BOOKS, x => x.overlay.setFeeTolerance(0.5));
    await c.feeFlow!.createOne(c.feeFlow!.view()[0]);
    expect(c.feeFlow!.view()[0].canCreate).toBe(true);
    expect(onEntryCreated).not.toHaveBeenCalled();
  });

  it('a user who may not create entries has no fee flow (the group and its difference are still shown)', () => {
    granted = ['reconciliationSecurity.actions.view.access'];
    const { c, el } = make(CSV, BOOKS, x => x.overlay.setFeeTolerance(0.5));
    expect(c.feeFlow).toBeNull();
    expect(c.result()!.matched).toHaveLength(1);
    expect(el.textContent).not.toContain('CREATE_FEE');
  });

  it('the row control is drawn with the fee badge, the difference and the button', () => {
    const { fixture, el } = make(CSV, BOOKS, x => x.overlay.setFeeTolerance(0.5));
    fixture.detectChanges();
    const action = el.querySelector('app-match-row-action[data-origin="fee"]')!;
    expect(action).not.toBeNull();
    expect(action.textContent).toContain('BADGE_FEE');
    expect(action.textContent).toContain('CREATE_FEE');
    expect(action.querySelector('.mra-diff')!.textContent).toContain('SIDE.STATEMENT_CREDIT');
  });

  it('a 1:n group marks its rows so the modal hides its per-pair "differs by"', () => {
    const csv = [HEAD, '2026-11-05,Dep,,,100.000'].join('\n');
    const { c, fixture, el } = make(csv, [book('a', { Debit: 60 }), book('b', { Debit: 39 })]);
    const sKey = c.overlay.statementKeyOf(c.result()!.unmatchedFile1[0])!;
    const lKeys = c.result()!.unmatchedFile2.map(r => c.overlay.ledgerKeyOf(r)!);
    c.overlay.match({ statement: [sKey], ledger: lKeys });
    fixture.detectChanges();
    expect(el.querySelectorAll('app-match-row-action[data-group="multi"]').length).toBe(2);
    expect(c.overlay.info(c.result())!.groups[0].difference).toBe(1000);
  });

  it('the modal stylesheet hides the engine badge on manual / fee pairs and the per-pair difference on groups (source check)', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', '..', 'components', 'file-reconcile-modal', 'file-reconcile-modal.component.scss'), 'utf8');
    expect(css).toContain('app-match-row-action[data-origin="manual"]) .frm-badge');
    expect(css).toContain('app-match-row-action[data-origin="fee"]) .frm-badge');
    expect(css).toContain('app-match-row-action[data-group="multi"]) .frm-flag--bad { display: none; }');
  });

  it('undecided dates keep the fee pass idle', () => {
    const csv = [HEAD, '05/11/2026,Dep,X-l,,99.500'].join('\n');
    const { c } = make(csv, BOOKS, x => { x.method.set('both'); x.overlay.setFeeTolerance(0.5); });
    expect(c.dateModel.blocked()).toBe(true);
    expect(c.overlay.info(c.result())).toMatchObject({ idle: true, feeGroups: 0 });
  });

  it('the fee pass honours the run\'s date window (statement and ledger three days apart)', () => {
    const books3 = [book('l', { Debit: 100, date: '2026-11-08' })];
    const { c } = make(CSV, books3, x => x.overlay.setFeeTolerance(0.5));       // window 0
    expect(c.result()!.matched).toHaveLength(0);
    c.dateWindow.set(3);
    expect(c.result()!.matched).toHaveLength(1);
    expect(c.overlay.info(c.result())!.feeGroups).toBe(1);
    c.dateWindow.set(2);
    expect(c.result()!.matched).toHaveLength(0);
  });

  it('a manual match has priority: a row the user matched by hand is not given to a fee pair', () => {
    const csv = [HEAD, '2026-11-05,A,,,99.500', '2026-11-05,B,,,100.000'].join('\n');
    const { c } = make(csv, BOOKS);
    const keys = c.result()!.unmatchedFile1.map(r => c.overlay.statementKeyOf(r)!);
    const lKey = c.overlay.ledgerKeyOf(c.result()!.unmatchedFile2[0])!;
    c.overlay.match({ statement: [keys[1]], ledger: [lKey] });                  // the 100.000 line takes the 100.000 row by hand
    c.overlay.setFeeTolerance(0.5);
    expect(c.overlay.info(c.result())!.feeGroups).toBe(0);
    expect(c.result()!.unmatchedFile1).toHaveLength(1);
  });
});

// ───────────────────────────── the file page ─────────────────────────────

describe('FileReconciliationComponent: bank fee matching', () => {
  let books: ReconciliationTransaction[];
  let modalOpen: ReturnType<typeof vi.fn>;
  let getTransactions: ReturnType<typeof vi.fn>;
  let outcome: CreateOutcome | null;

  const make = async (csv: string) => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'bank-1' } } } },
        { provide: Router, useValue: { navigate: vi.fn().mockResolvedValue(true) } },
        { provide: BankingOverviewService, useValue: {
          getReconciliationList: vi.fn().mockResolvedValue({ list: [], count: 0, pageCount: 1 }),
          getTransactions, getTransactionsByTransactionNumber: vi.fn().mockResolvedValue([]), getAccountName: vi.fn().mockResolvedValue('Main bank'),
        } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } },
        { provide: PrivilegeService, useValue: { check: () => true } },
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
    c.file1.set(parseGenericCsv(csv));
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

  const CSV = ['Date,Debit,Credit', '2026-11-05,,99.500'].join('\n');

  beforeEach(() => {
    books = [book('l', { Debit: 100, date: '2026-11-05' })];
    outcome = created();
    getTransactions = vi.fn(async () => ({ list: books, count: books.length, pageCount: 1 }));
    modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(outcome) }));
  });

  it('the Bank fee tolerance field sits next to the existing tolerance and publishes into the page\'s result', async () => {
    const { c, fixture, el } = await make(CSV);
    const inputs = el.querySelectorAll<HTMLInputElement>('.fr-method-row .fr-tolerance input');
    expect(inputs).toHaveLength(3);
    inputs[2].value = '0.5';
    inputs[2].dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(c.overlay.feeTolerance()).toBe(0.5);
    expect(c.tolerance()).toBe(0);                                              // the existing one is untouched
    expect(c.result()!.matched).toHaveLength(1);
    expect(c.overlay.info(c.result())!.feeGroups).toBe(1);
  });

  it('Save as in-progress sends the fee group\'s ledger row', async () => {
    const { c } = await make(CSV);
    c.overlay.setFeeTolerance(0.5);
    expect(c.matchedCount()).toBe(1);
    await c.savePeriod();
    expect(modalOpen.mock.calls[0][1].data.rows.map((r: ReconciliationTransaction) => r.id)).toEqual(['l']);
  });

  it('"Create fee entry" opens the existing dialog prefilled; the fee stays booked after the page matches again', async () => {
    const { c } = await make(CSV);
    c.overlay.setFeeTolerance(0.5);
    expect(modalOpen).not.toHaveBeenCalled();
    const row = c.feeFlow.view()[0];
    expect(row.line).toMatchObject({ amount: 0.5, direction: 'out', date: '2026-11-05' });
    await c.feeFlow.createOne(row);
    expect(modalOpen).toHaveBeenCalledTimes(1);
    expect(modalOpen.mock.calls[0][1].data.line.amount).toBe(0.5);
    // the page reloaded the ledger and matched again: the group is still there and the fee is still booked
    expect(c.overlay.feeTolerance()).toBe(0.5);
    expect(c.result()!.matched).toHaveLength(1);
    const after = c.feeFlow.view()[0];
    expect(after.state?.kind).toBe('created');
    expect(after.canCreate).toBe(false);
    await c.feeFlow.createOne(after);
    expect(modalOpen).toHaveBeenCalledTimes(1);                                 // no double create
  });

  it('the row control on the page offers "Create fee entry" and pressing it opens the dialog; the page then reloads the ledger', async () => {
    const { c, fixture, el } = await make(CSV);
    c.overlay.setFeeTolerance(0.5);
    fixture.detectChanges();
    const btn = Array.from(el.querySelectorAll('app-match-row-action[data-origin="fee"] button')).find(b => b.textContent!.includes('CREATE_FEE')) as HTMLButtonElement;
    expect(btn).toBeDefined();
    expect(modalOpen).not.toHaveBeenCalled();
    const loads = getTransactions.mock.calls.length;
    btn.click();
    await vi.waitFor(() => expect(modalOpen).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(getTransactions.mock.calls.length).toBeGreaterThan(loads));    // refreshAfterCreate: the ledger is loaded again
    fixture.detectChanges();
    expect(el.querySelector('app-match-row-action[data-origin="fee"]')!.textContent).toContain('FEE_BOOKED');
  });

  it('the fee flow does not touch the main Create entry list: the fee group\'s statement line is matched, not "not in books"', async () => {
    const { c } = await make(CSV);
    expect(c.flow.view()).toHaveLength(1);
    c.overlay.setFeeTolerance(0.5);
    expect(c.flow.view()).toHaveLength(0);
  });

  it('the fee pass honours the run\'s date window', async () => {
    books = [book('l', { Debit: 100, date: '2026-11-08' })];
    const { c } = await make(CSV);
    c.overlay.setFeeTolerance(0.5);
    expect(c.result()!.matched).toHaveLength(0);                                // window 0, three days apart
    c.dateWindow.set(3);
    await c.runReconciliation();
    expect(c.result()!.matched).toHaveLength(1);
  });

  it('the row control and the new field are drawn only inside the guarded page', async () => {
    const { c, fixture, el } = await make(CSV);
    c.overlay.setFeeTolerance(0.5);
    fixture.detectChanges();
    expect(el.querySelector('app-match-row-action[data-origin="fee"]')).not.toBeNull();
    c.entry.set('hidden' as any);
    fixture.detectChanges();
    expect(el.querySelector('app-match-row-action')).toBeNull();
    expect(el.querySelector('.fr-method-row')).toBeNull();
  });
});
