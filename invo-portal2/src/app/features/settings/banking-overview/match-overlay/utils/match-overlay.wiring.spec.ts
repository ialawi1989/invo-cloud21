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
import { parseGenericCsv } from '../../pages/file-reconciliation/utils/file-reconciliation-csv';
import { FileReconciliationComponent } from '../../pages/file-reconciliation/file-reconciliation.component';
import { ReconciliationFormComponent } from '../../pages/reconciliation-form/reconciliation-form.component';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { ReconciliationFilesService } from '../../reconciliation-files/services/reconciliation-files.service';

const book = (id: string, over: Partial<ReconciliationTransaction>): ReconciliationTransaction => ({
  id, reference: 'Invoice Payment', referenceId: null, referenceNumber: `X-${id}`, transactionDetails: '', date: '2026-11-05',
  Debit: 0, Credit: 0, reconcile: false, reconciliationId: null, ...over,
} as ReconciliationTransaction);

const HEAD = 'Date,Description,Reference,Debit,Credit';
const ADD = 'expenseSecurity.actions.add.access';

// ───────────────────────────── the reconcile modal ─────────────────────────────

describe('FileReconcileModalComponent with the match overlay', () => {
  let granted: string[];
  let close: ReturnType<typeof vi.fn>;

  const make = (csv: string, books: ReconciliationTransaction[], tune: (c: FileReconcileModalComponent) => void = () => undefined) => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: { transactions: books, accountId: 'bank-1', from: '2026-01-01', to: '2026-12-31', onEntryCreated: vi.fn() } },
        { provide: MODAL_REF, useValue: { close, dismiss: vi.fn() } },
        { provide: ToastService, useValue: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } },
        { provide: PrivilegeService, useValue: { check: (k: string) => granted.includes(k) } },
        { provide: ModalService, useValue: { open: vi.fn() } },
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
  const sKeys = (c: FileReconcileModalComponent) => c.result()!.unmatchedFile1.map(r => c.overlay.statementKeyOf(r)!);
  const lKeys = (c: FileReconcileModalComponent) => c.result()!.unmatchedFile2.map(r => c.overlay.ledgerKeyOf(r)!);

  beforeEach(() => { granted = ['reconciliationSecurity.actions.view.access', ADD]; close = vi.fn(); });

  const CSV = [HEAD, '2026-11-05,Deposit A,,,100.000', '2026-11-06,Deposit B,,,60.000'].join('\n');
  const BOOKS = [book('a', { Debit: 60, date: '2026-11-05' }), book('b', { Debit: 40, date: '2026-11-06' })];

  it('without any manual change the result is the engine\'s own and nothing is matched', () => {
    const { c } = make(CSV, BOOKS);
    expect(c.result()!.matched).toHaveLength(0);
    expect(c.result()!.unmatchedFile1).toHaveLength(2);
    expect(c.overlay.info(c.result())!.manualGroups).toBe(0);
  });

  it('1:n: one statement Credit to two ledger Debits: the final set reaches apply-to-form and the tiles', () => {
    const { c } = make(CSV, BOOKS);
    const [first] = sKeys(c);
    expect(c.overlay.match({ statement: [first], ledger: lKeys(c) }).ok).toBe(true);
    expect(c.result()!.matched).toHaveLength(2);
    expect(c.matchedIds().sort()).toEqual(['a', 'b']);
    expect(c.tiles().notInBooks.count).toBe(1);
    expect(c.tiles().outstanding.count).toBe(0);
    c.apply();
    expect(close).toHaveBeenCalledWith(expect.arrayContaining(['a', 'b']));
    expect(close.mock.calls[0][0]).toHaveLength(2);
  });

  it('Create entry\'s "Not in books" list no longer offers a line that was matched by hand', () => {
    const { c } = make(CSV, BOOKS);
    expect(c.flow!.view()).toHaveLength(2);
    c.overlay.match({ statement: [sKeys(c)[0]], ledger: lKeys(c) });
    expect(c.flow!.view()).toHaveLength(1);
    expect(c.flow!.view()[0].line.amount).toBe(60);
  });

  it('n:1: two statement lines to one ledger row: the ledger id is in the final set (once as a row, twice in the pair list)', () => {
    const { c } = make(CSV, [book('big', { Debit: 160, date: '2026-11-05' })]);
    expect(c.overlay.match({ statement: sKeys(c), ledger: lKeys(c) }).ok).toBe(true);
    expect(c.result()!.matched).toHaveLength(2);
    expect(new Set(c.matchedIds())).toEqual(new Set(['big']));                // the same id twice: the form ticks it once
    expect(c.overlay.info(c.result())!.groups).toHaveLength(1);
    expect(c.overlay.info(c.result())!.groups[0].shape).toBe('n:1');
  });

  it('manual state survives the engine running again with other settings', () => {
    const { c } = make(CSV, BOOKS);
    c.overlay.match({ statement: [sKeys(c)[0]], ledger: lKeys(c) });
    c.dateWindow.set(5);
    c.amountTol.set(1);
    expect(c.result()!.matched.map(p => p.file2['__id']).sort()).toEqual(['a', 'b']);
    expect(c.overlay.info(c.result())!.manualGroups).toBe(1);
  });

  it('unmatch an engine pair: both rows return to unmatched, and stay out of auto-matching when the settings change; reset brings it back', () => {
    const { c } = make(CSV, BOOKS, x => x.dateWindow.set(2));                // 60.000 on the 6th now pairs with 60.000 on the 5th
    expect(c.result()!.matched).toHaveLength(1);
    c.overlay.unmatch(c.overlay.info(c.result())!.groups[0].id);
    expect(c.result()!.matched).toHaveLength(0);
    c.dateWindow.set(3);
    expect(c.result()!.matched).toHaveLength(0);                               // vetoed: the engine is not allowed to take them back
    expect(c.result()!.unmatchedFile1).toHaveLength(2);
    c.overlay.reset();
    expect(c.result()!.matched).toHaveLength(1);
  });

  it('manual priority: after the user claims a row, widening the engine cannot take it from them', () => {
    const { c } = make(CSV, BOOKS);
    const second = sKeys(c)[1];                                                // 60.000 on the 6th
    c.overlay.match({ statement: [second], ledger: [lKeys(c)[1]] });          // by hand to 'b' (40.000): the totals differ and stay visible
    expect(c.overlay.info(c.result())!.groups[0].difference).toBe(20000);
    c.dateWindow.set(5);                                                       // the engine would now pair 60.000 with 'a' (60.000)
    expect(c.result()!.matched.map(p => p.file2['__id'])).toEqual(['b']);
    expect(c.result()!.unmatchedFile2.map(r => r['__id'])).toEqual(['a']);
  });

  it('a manual match across the SIDE RULE is refused: a statement Debit with a ledger Debit', () => {
    const { c } = make([HEAD, '2026-11-05,Fee,,50.000,'].join('\n'), [book('d', { Debit: 50 })]);
    expect(c.overlay.match({ statement: sKeys(c), ledger: lKeys(c) })).toEqual({ ok: false, reason: 'SIDES_DO_NOT_MIRROR' });
    expect(c.result()!.matched).toHaveLength(0);
  });

  it('a statement Debit pairs with a ledger Credit (on another day, so the engine had not paired them already)', () => {
    const { c } = make([HEAD, '2026-11-05,Fee,,50.000,'].join('\n'), [book('d', { Credit: 50, date: '2026-11-09' })]);
    expect(c.overlay.match({ statement: sKeys(c), ledger: lKeys(c) }).ok).toBe(true);
  });

  it('a line with no amount (kept for its reference) cannot be matched by hand', () => {
    const { c } = make([HEAD, '2026-11-05,Heading,R-1,,'].join('\n'), [book('a', { Debit: 5 })], x => x.method.set('both'));
    const key = c.overlay.statementKeyOf(c.result()!.unmatchedFile1[0])!;
    expect(c.overlay.canStartFrom('statement', key)).toBe(false);
  });

  it('ambiguous dates keep the overlay idle (the engine result is shown untouched, nothing can be matched by hand)', () => {
    const csv = [HEAD, '05/11/2026,Dep,X-a,,100.000'].join('\n');
    const { c } = make(csv, [book('a', { Debit: 100 })], x => x.method.set('both'));
    expect(c.dateModel.blocked()).toBe(true);
    const r = c.result()!;                                                     // reference matching still works
    expect(r.matched).toHaveLength(1);
    expect(c.overlay.info(r)!.idle).toBe(true);
    expect(c.overlay.match({ statement: ['x'], ledger: ['y'] })).toEqual({ ok: false, reason: 'NO_RESULT' });
    c.dateModel.setChoice('dmy');
    expect(c.overlay.info(c.result())!.idle).toBe(false);
  });

  it('the new Groups tile and the row actions are drawn', () => {
    const { c, fixture, el } = make(CSV, BOOKS);
    c.overlay.match({ statement: [sKeys(c)[0]], ledger: lKeys(c) });
    fixture.detectChanges();
    expect(el.textContent).toContain('MATCH_OVERLAY.GROUPS');
    expect(el.querySelectorAll('app-match-row-action').length).toBeGreaterThan(0);
    expect(el.querySelector('app-match-overlay-bar')).not.toBeNull();
  });

  it('the Groups tile shows its counts without decimals', () => {
    const { c, fixture, el } = make(CSV, BOOKS);
    c.overlay.match({ statement: [sKeys(c)[0]], ledger: lKeys(c) });
    fixture.detectChanges();
    const tile = el.querySelector('div.frm-tile--info')!;
    expect(tile.querySelector('strong')!.textContent!.trim()).toBe('1');
    expect(tile.querySelector('.frm-tile__sum')!.textContent!.trim()).toMatch(/^1 BANKING/);
  });

  it('the existing tiles still count what they counted (pairs)', () => {
    const { c } = make(CSV, BOOKS);
    c.overlay.match({ statement: [sKeys(c)[0]], ledger: lKeys(c) });
    expect(c.tiles().matched.count).toBe(2);
  });
});

// ───────────────────────────── the file page ─────────────────────────────

describe('FileReconciliationComponent with the match overlay', () => {
  let books: ReconciliationTransaction[];
  let dialogs: any[];
  let modalOpen: ReturnType<typeof vi.fn>;
  let navigate: ReturnType<typeof vi.fn>;

  const make = async (csv: string, entry: string = 'open-file-page') => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'bank-1' } } } },
        { provide: Router, useValue: { navigate } },
        { provide: BankingOverviewService, useValue: {
          getReconciliationList: vi.fn().mockResolvedValue({ list: [], count: 0, pageCount: 1 }),
          getTransactions: vi.fn(async () => ({ list: books, count: books.length, pageCount: 1 })),
          getTransactionsByTransactionNumber: vi.fn().mockResolvedValue([]), getAccountName: vi.fn().mockResolvedValue('Main bank'),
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
    c.entry.set(entry as any);
    fixture.detectChanges();
    return { c, fixture, el: fixture.nativeElement as HTMLElement };
  };
  const sKeys = (c: FileReconciliationComponent) => c.result()!.unmatchedFile1.map(r => c.overlay.statementKeyOf(r)!);
  const lKeys = (c: FileReconciliationComponent) => c.result()!.unmatchedFile2.map(r => c.overlay.ledgerKeyOf(r)!);

  const CSV = ['Date,Debit,Credit', '2026-11-05,,100.000', '2026-11-06,,60.000'].join('\n');

  beforeEach(() => {
    books = [book('a', { Debit: 60, date: '2026-11-05' }), book('b', { Debit: 40, date: '2026-11-06' })];
    dialogs = [];
    navigate = vi.fn().mockResolvedValue(true);
    modalOpen = vi.fn((_c: any, o: any) => { dialogs.push(o.data); return { afterClosed: () => Promise.resolve(null) }; });
  });

  it('a manual 1:n match is published into the page\'s result (the tables read it)', async () => {
    const { c } = await make(CSV);
    expect(c.result()!.matched).toHaveLength(0);
    expect(c.overlay.match({ statement: [sKeys(c)[0]], ledger: lKeys(c) }).ok).toBe(true);
    expect(c.result()!.matched).toHaveLength(2);
    expect(c.result()!.unmatchedFile1).toHaveLength(1);
    expect(c.result()!.unmatchedFile2).toHaveLength(0);
  });

  it('Save as in-progress sends the FINAL matched set: both ledger rows of a 1:n group', async () => {
    const { c } = await make(CSV);
    c.overlay.match({ statement: [sKeys(c)[0]], ledger: lKeys(c) });
    expect(c.matchedCount()).toBe(2);
    await c.savePeriod();
    expect(dialogs[0].rows.map((r: ReconciliationTransaction) => r.id).sort()).toEqual(['a', 'b']);
    expect(dialogs[0].unresolved).toBe(0);
  });

  it('Save sends the one ledger row of an n:1 group ONCE', async () => {
    books = [book('big', { Debit: 160, date: '2026-11-05' })];
    const { c } = await make(CSV);
    c.overlay.match({ statement: sKeys(c), ledger: lKeys(c) });
    expect(c.result()!.matched).toHaveLength(2);
    expect(c.matchedCount()).toBe(1);
    await c.savePeriod();
    expect(dialogs[0].rows.map((r: ReconciliationTransaction) => r.id)).toEqual(['big']);
  });

  it('an unmatched pair is not saved', async () => {
    books = [book('a', { Debit: 100, date: '2026-11-05' })];
    const { c } = await make(CSV);
    expect(c.matchedCount()).toBe(1);
    c.overlay.unmatch(c.overlay.info(c.result())!.groups[0].id);
    expect(c.matchedCount()).toBe(0);
  });

  it('running the match again keeps the manual match (and the engine does not take its rows)', async () => {
    const { c } = await make(CSV);
    c.overlay.match({ statement: [sKeys(c)[0]], ledger: lKeys(c) });
    await c.runReconciliation();
    expect(c.result()!.matched).toHaveLength(2);
    expect(c.overlay.info(c.result())!.manualGroups).toBe(1);
    expect(c.matchedCount()).toBe(2);
  });

  it('Create entry\'s "Not in books" list excludes the line matched by hand', async () => {
    const { c } = await make(CSV);
    expect(c.flow.view()).toHaveLength(2);
    c.overlay.match({ statement: [sKeys(c)[0]], ledger: lKeys(c) });
    expect(c.flow.view()).toHaveLength(1);
  });

  it('loading another statement starts with an empty state', async () => {
    const { c } = await make(CSV);
    c.overlay.match({ statement: [sKeys(c)[0]], ledger: lKeys(c) });
    c.file1.set(parseGenericCsv(CSV));                                         // the same text, a new file object
    await c.runReconciliation();
    expect(c.result()!.matched).toHaveLength(0);
    expect(c.overlay.info(c.result())!.manualGroups).toBe(0);
  });

  it('the side is read from the page\'s own Debit and Credit columns: a statement Debit does not pair with a ledger Debit', async () => {
    const { c } = await make(['Date,Debit,Credit', '2026-11-05,50.000,'].join('\n'));
    books = [book('d', { Debit: 50, date: '2026-11-05' })];
    await c.fetchOurData();
    await c.runReconciliation();
    // the page compares unsigned sizes, so the engine paired them: the overlay FLAGS it and does not change it
    expect(c.result()!.matched).toHaveLength(1);
    expect(c.overlay.groupOf(c.result()!.matched[0])!.sideMismatch).toBe(true);
  });

  it('ambiguous dates keep the overlay idle on the page too (reference matching still works)', async () => {
    books = [book('a', { Debit: 100, date: '2026-11-05', referenceNumber: 'X-a' })];
    const { c } = await make(['Date,Ref,Debit,Credit', '05/11/2026,X-a,,100.000'].join('\n'));
    c.mapping1.set({ referenceCol: 'Ref', amountCol: null, dateCol: 'Date' });
    c.method.set('reference');
    expect(c.dateModel.blocked()).toBe(true);
    await c.runReconciliation();
    expect(c.result()!.matched).toHaveLength(1);
    expect(c.overlay.info(c.result())!.idle).toBe(true);
    expect(c.overlay.match({ statement: ['x'], ledger: ['y'] })).toEqual({ ok: false, reason: 'NO_RESULT' });
    c.dateModel.setChoice('dmy');
    await c.runReconciliation();
    expect(c.overlay.info(c.result())!.idle).toBe(false);
  });

  it('the S1 entry rule is not bypassed: with the entry blocked no result, no row action and no bar is drawn', async () => {
    const { el } = await make(CSV, 'hidden');
    expect(el.querySelector('app-match-row-action')).toBeNull();
    expect(el.querySelector('app-match-overlay-bar')).toBeNull();
  });

  it('the Groups tile of the page shows its counts without decimals', async () => {
    const { c, fixture, el } = await make(CSV);
    c.overlay.match({ statement: [sKeys(c)[0]], ledger: lKeys(c) });
    fixture.detectChanges();
    const tile = Array.from(el.querySelectorAll('.fr-summary__item')).find(x => x.textContent!.includes('MATCH_OVERLAY.GROUPS'))!;
    expect(tile.querySelector('strong')!.textContent!.trim()).toBe('1');
    expect(tile.querySelector('span')!.textContent!.replace(/s+/g, ' ')).toContain('(1 BANKING');
  });

  it('with the entry open, the Groups tile, the bar and the row actions are drawn', async () => {
    const { c, fixture, el } = await make(CSV);
    c.resultTab.set('unmatchedFile1');
    fixture.detectChanges();
    expect(el.querySelectorAll('.fr-summary__item')).toHaveLength(4);
    expect(el.textContent).toContain('MATCH_OVERLAY.GROUPS');
    expect(el.querySelectorAll('app-match-row-action').length).toBe(2);
    expect(el.querySelector('app-match-overlay-bar')).not.toBeNull();
    c.resultTab.set('unmatchedFile2');
    fixture.detectChanges();
    expect(el.querySelectorAll('app-match-row-action').length).toBe(2);
  });
});

// ───────────────────────────── the reconciliation form ─────────────────────────────

describe('ReconciliationFormComponent applies the modal\'s ids', () => {
  it('an id that appears twice (an n:1 group) ticks its row once', async () => {
    const modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(['big', 'big', 'other']) }));
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: BankingOverviewService, useValue: {} },
        { provide: PrivilegeService, useValue: { check: () => true } },
        { provide: Router, useValue: { navigate: vi.fn() } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => null } } } },
        { provide: ModalService, useValue: { open: modalOpen } },
        { provide: ToastService, useValue: toast },
      ],
    });
    const c = TestBed.createComponent(ReconciliationFormComponent).componentInstance;
    c.accountId.set('bank-1');
    c.status.set('in-progress');
    c.fromDate.set('2026-11-01');
    c.toDate.set('2026-11-30');
    c.transactions.set([book('big', { Debit: 160 }), book('other', { Debit: 5 }), book('untouched', { Debit: 1 })]);
    await c.openFileReconcile();
    expect(c.transactions().map(r => [r.id, r.reconcile])).toEqual([['big', true], ['other', true], ['untouched', false]]);
    expect(toast.success).toHaveBeenCalledTimes(1);
  });
});
