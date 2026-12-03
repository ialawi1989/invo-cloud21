import * as fs from 'fs';
import * as path from 'path';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { MatchSuggestionsComponent } from '../match-suggestions/match-suggestions.component';
import { MatchOverlay } from './match-overlay';
import { LedgerLine, StatementLine } from '../models/match-overlay.types';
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
import { ReconciliationFilesService } from '../../reconciliation-files/services/reconciliation-files.service';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { ReconciliationTransaction } from '../../services/banking-overview.types';

const book = (id: string, over: Partial<ReconciliationTransaction>): ReconciliationTransaction => ({
  id, reference: 'Invoice Payment', referenceId: null, referenceNumber: `X-${id}`, transactionDetails: '', date: '2026-11-05',
  Debit: 0, Credit: 0, reconcile: false, reconciliationId: null, ...over,
} as ReconciliationTransaction);

const HEAD = 'Date,Description,Reference,Debit,Credit';
const CSV = [HEAD, '2026-11-05,Deposit,,,100.000'].join('\n');                 // a statement Credit of 100.000
const BOOKS = [book('a', { Debit: 60 }), book('b', { Debit: 40 })];             // ledger Debits 60 + 40

// ───────────────────────────── the reconcile modal ─────────────────────────────

describe('FileReconcileModalComponent: suggested groups', () => {
  let modalOpen: ReturnType<typeof vi.fn>;

  const make = (csv: string, books: ReconciliationTransaction[], tune: (c: FileReconcileModalComponent) => void = () => undefined) => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: { transactions: books, accountId: 'bank-1', from: '2026-01-01', to: '2026-12-31', onEntryCreated: vi.fn() } },
        { provide: MODAL_REF, useValue: { close: vi.fn(), dismiss: vi.fn() } },
        { provide: ToastService, useValue: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } },
        { provide: PrivilegeService, useValue: { check: () => true } },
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
  const list = (c: FileReconcileModalComponent) => c.overlay.suggestions(c.result());

  beforeEach(() => { modalOpen = vi.fn(); });

  it('finds the 1:n group and applies NOTHING on its own', async () => {
    const { c, fixture, el } = make(CSV, BOOKS);
    await fixture.whenStable();
    await new Promise<void>(r => setTimeout(r, 0));                                // anything that would apply later has had its turn
    fixture.detectChanges();
    expect(list(c).suggestions).toHaveLength(1);
    expect(list(c).suggestions[0]).toMatchObject({ shape: '1:n', statementTotal: 100000, ledgerTotal: 100000, difference: 0 });
    expect(c.result()!.matched).toHaveLength(0);
    expect(c.matchedIds()).toEqual([]);
    expect(el.querySelectorAll('app-match-suggestions .msg-card')).toHaveLength(1);
    expect(modalOpen).not.toHaveBeenCalled();
  });

  it('Accept makes a normal group (origin "suggestion"): matched, in apply-to-form, can be unmatched and stays out of auto-matching', () => {
    const { c, fixture, el } = make(CSV, BOOKS);
    const id = list(c).suggestions[0].id;
    (el.querySelector('app-match-suggestions .msg-btn--accept') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(c.result()!.matched).toHaveLength(2);
    expect(c.matchedIds().sort()).toEqual(['a', 'b']);
    const g = c.overlay.info(c.result())!.groups[0];
    expect(g).toMatchObject({ origin: 'suggestion', shape: '1:n', id });
    expect(el.querySelector('app-match-suggestions .msg-card')).toBeNull();
    expect(el.querySelector('app-match-row-action[data-origin="suggestion"]')!.textContent).toContain('SUGGEST.BADGE');
    expect(c.overlay.unmatch(id)).toBe(true);
    expect(c.result()!.matched).toHaveLength(0);
    expect(list(c).suggestions).toHaveLength(0);                                   // the user unmatched them: not offered again
  });

  it('Accept returns the group as a suggestion-origin group', () => {
    const { c } = make(CSV, BOOKS);
    const out = c.overlay.acceptSuggestion(list(c).suggestions[0].id);
    expect(out.ok && out.group.origin).toBe('suggestion');
  });

  it('a row the user unmatched stays out of suggestions (statement side)', () => {
    const csv = [HEAD, '2026-11-05,Dep,,,100.000'].join('\n');
    const { c } = make(csv, [book('c', { Debit: 100 }), book('a', { Debit: 60 }), book('b', { Debit: 40 })]);
    const g = c.overlay.info(c.result())!.groups[0];                               // the engine pairs 100 with 100
    c.overlay.unmatch(g.id);
    expect(list(c).suggestions).toHaveLength(0);
  });

  it('a row the user unmatched stays out of suggestions (ledger side)', () => {
    const csv = [HEAD, '2026-11-05,A,,,100.000', '2026-11-05,B,,,60.000', '2026-11-05,C,,,40.000'].join('\n');
    const { c } = make(csv, [book('c', { Debit: 100 })]);
    const g = c.overlay.info(c.result())!.groups[0];
    c.overlay.unmatch(g.id);
    expect(list(c).suggestions).toHaveLength(0);
  });

  it('a dismissal belongs to the file: another file starts with none', () => {
    const { c } = make(CSV, BOOKS);
    c.overlay.dismissSuggestion(list(c).suggestions[0].id);
    expect(list(c).suggestions).toHaveLength(0);
    c.applyFile(parseGenericCsv(CSV), 'other.csv');
    expect(list(c).suggestions).toHaveLength(1);
  });

  it('the run\'s date window reaches the search', () => {
    const books3 = [book('a', { Debit: 60, date: '2026-11-08' }), book('b', { Debit: 40, date: '2026-11-08' })];
    const { c } = make(CSV, books3);                                               // window 0, three days apart
    expect(list(c).suggestions).toHaveLength(0);
    c.dateWindow.set(3);
    expect(list(c).suggestions).toHaveLength(1);
  });

  it('a refused Accept raises the notice', () => {
    const { c, fixture } = make(CSV, BOOKS);
    const panel = fixture.debugElement.query(By.directive(MatchSuggestionsComponent)).componentInstance as MatchSuggestionsComponent;
    panel.accept({ id: 'g:gone>gone' } as never);
    expect(panel.refused()).toBe(true);
    expect(c.result()!.matched).toHaveLength(0);
  });

  it('an n:1 group is found too', () => {
    const csv = [HEAD, '2026-11-05,A,,,60.000', '2026-11-05,B,,,40.000'].join('\n');
    const { c } = make(csv, [book('x', { Debit: 100 })]);
    expect(list(c).suggestions[0]).toMatchObject({ shape: 'n:1' });
  });

  it('Accept of a stale card is refused with a notice and matches nothing', () => {
    const { c, fixture, el } = make(CSV, BOOKS);
    const id = list(c).suggestions[0].id;
    const s = c.overlay.statementKeyOf(c.result()!.unmatchedFile1[0])!;
    const a = c.overlay.ledgerKeyOf(c.result()!.unmatchedFile2[0])!;
    c.overlay.match({ statement: [s], ledger: [a] });                              // the user takes a row by hand meanwhile
    fixture.detectChanges();
    expect(c.overlay.acceptSuggestion(id)).toEqual({ ok: false, reason: 'STALE' });
    expect(c.result()!.matched).toHaveLength(1);
    expect(list(c).suggestions).toHaveLength(0);                                   // the card is gone with its rows
    expect(el.querySelector('app-match-suggestions .msg-card')).toBeNull();
  });

  it('Dismiss hides the card, survives a re-run, and comes back only after "Reset manual changes"', () => {
    const { c, fixture, el } = make(CSV, BOOKS);
    (el.querySelectorAll('app-match-suggestions .msg-btn')[1] as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(list(c).suggestions).toHaveLength(0);
    expect(c.overlay.info(c.result())!.dismissed).toBe(1);
    expect(el.querySelector('app-match-overlay-bar .mob-btn')).not.toBeNull();     // "Reset manual changes" is offered for dismissed cards
    c.amountTol.set(0.001);                                                       // a re-run of the match in the same session
    c.amountTol.set(0);
    expect(list(c).suggestions).toHaveLength(0);
    c.overlay.reset();
    expect(list(c).suggestions).toHaveLength(1);
    expect(c.overlay.info(c.result())!.dismissed).toBe(0);
  });

  it('the amount tolerance applies (the bank fee tolerance does not)', () => {
    const books = [book('a', { Debit: 60 }), book('b', { Debit: 39.9 })];
    const { c } = make(CSV, books);
    expect(list(c).suggestions).toHaveLength(0);
    c.overlay.setFeeTolerance(0.5);
    expect(list(c).suggestions).toHaveLength(0);
    c.amountTol.set(0.1);
    expect(list(c).suggestions).toHaveLength(1);
    expect(list(c).suggestions[0].difference).toBe(100);
  });

  it('fee-booked rows (2C) are not candidates', () => {
    const books = [book('f', { Debit: 100.5 }), book('a', { Debit: 60 }), book('b', { Debit: 40 })];
    const { c } = make(CSV, books);
    expect(list(c).suggestions).toHaveLength(1);
    c.overlay.setFeeTolerance(0.5);                                                // the statement line is now taken by the fee pair
    expect(c.overlay.info(c.result())!.feeGroups).toBe(1);
    expect(list(c).suggestions).toHaveLength(0);
  });

  it('a ledger row tagged to another period is never a candidate', () => {
    const { c } = make(CSV, [book('a', { Debit: 60 }), book('b', { Debit: 40, reconcile: true, reconciliationId: 'p1' })]);
    expect(list(c).suggestions).toHaveLength(0);
  });

  it('undecided dates: no suggestions and no panel', () => {
    const csv = [HEAD, '05/11/2026,Dep,,,100.000'].join('\n');
    const { c, el } = make(csv, BOOKS, x => x.method.set('both'));
    expect(c.dateModel.blocked()).toBe(true);
    expect(list(c).suggestions).toHaveLength(0);
    expect(el.querySelector('app-match-suggestions .msg')).toBeNull();
  });

  it('the modal stylesheet hides the engine badge on a suggested pair (source check)', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', '..', 'components', 'file-reconcile-modal', 'file-reconcile-modal.component.scss'), 'utf8');
    expect(css).toContain('app-match-row-action[data-origin="suggestion"]) .frm-badge');
  });
});

// ───────────────────────────── the file page ─────────────────────────────

describe('FileReconciliationComponent: suggested groups', () => {
  let modalOpen: ReturnType<typeof vi.fn>;
  let books: ReconciliationTransaction[];

  const make = async (csv: string) => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'bank-1' } } } },
        { provide: Router, useValue: { navigate: vi.fn().mockResolvedValue(true) } },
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
    c.entry.set('open-file-page');
    fixture.detectChanges();
    return { c, fixture, el: fixture.nativeElement as HTMLElement };
  };

  beforeEach(() => { modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(null) })); books = BOOKS; });

  it('shows the card, applies nothing, then Accept publishes the group into the page result', async () => {
    const { c, fixture, el } = await make(['Date,Debit,Credit', '2026-11-05,,100.000'].join('\n'));
    expect(c.overlay.suggestions(c.result()).suggestions).toHaveLength(1);
    expect(c.result()!.matched).toHaveLength(0);
    await fixture.whenStable();
    await new Promise<void>(r => setTimeout(r, 0));
    fixture.detectChanges();
    expect(c.matchedCount()).toBe(0);
    expect(c.result()!.matched).toHaveLength(0);
    expect(el.querySelectorAll('app-match-suggestions .msg-card')).toHaveLength(1);
    (el.querySelector('app-match-suggestions .msg-btn--accept') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(c.result()!.matched).toHaveLength(2);
    expect(c.matchedCount()).toBe(2);
    expect(c.overlay.info(c.result())!.groups[0].origin).toBe('suggestion');
    expect(el.querySelector('app-match-suggestions .msg-card')).toBeNull();
  });

  it('an accepted suggestion goes through Save as in-progress with both ledger rows', async () => {
    const { c } = await make(['Date,Debit,Credit', '2026-11-05,,100.000'].join('\n'));
    c.overlay.acceptSuggestion(c.overlay.suggestions(c.result()).suggestions[0].id);
    await c.savePeriod();
    expect(modalOpen.mock.calls[0][1].data.rows.map((r: ReconciliationTransaction) => r.id).sort()).toEqual(['a', 'b']);
  });

  it('a dismissed card stays dismissed through a new run and returns on reset', async () => {
    const { c, fixture } = await make(['Date,Debit,Credit', '2026-11-05,,100.000'].join('\n'));
    c.overlay.dismissSuggestion(c.overlay.suggestions(c.result()).suggestions[0].id);
    fixture.detectChanges();
    expect(c.overlay.suggestions(c.result()).suggestions).toHaveLength(0);
    await c.runReconciliation();
    expect(c.overlay.suggestions(c.result()).suggestions).toHaveLength(0);
    c.overlay.reset();
    expect(c.overlay.suggestions(c.result()).suggestions).toHaveLength(1);
  });

  it('the page amount tolerance reaches the search', async () => {
    books = [book('a', { Debit: 60 }), book('b', { Debit: 39.9 })];
    const { c } = await make(['Date,Debit,Credit', '2026-11-05,,100.000'].join('\n'));
    expect(c.overlay.suggestions(c.result()).suggestions).toHaveLength(0);
    c.tolerance.set(0.1);
    await c.runReconciliation();
    expect(c.overlay.suggestions(c.result()).suggestions).toHaveLength(1);
  });
});

// ───────────────────────────── the overlay alone ─────────────────────────────

describe('MatchOverlay: suggestions while idle', () => {
  const mk = (idle: boolean) => {
    const sRow = { k: 's' };
    const lRows = [{ k: 'a' }, { k: 'b' }];
    const statement: StatementLine[] = [{ key: 's', row: sRow, side: 'credit', minor: 100000, dateIso: '2026-11-05', reference: 's', description: '' }];
    const ledger: LedgerLine[] = [
      { key: 'a', row: lRows[0], side: 'debit', minor: 60000, dateIso: '2026-11-05', reference: 'a', description: '', taggedElsewhere: false },
      { key: 'b', row: lRows[1], side: 'debit', minor: 40000, dateIso: '2026-11-05', reference: 'b', description: '', taggedElsewhere: false },
    ];
    const engine = { matched: [], unmatchedFile1: [sRow], unmatchedFile2: lRows };
    const overlay = new MatchOverlay();
    const result = overlay.apply(engine, { scope: {}, idle, afterDecimal: 3, statement, ledger, rerun: () => engine });
    return { overlay, result };
  };

  it('the same rows are suggested when the dates are decided and nothing when they are not', () => {
    const live = mk(false);
    expect(live.overlay.suggestions(live.result).suggestions).toHaveLength(1);
    const idle = mk(true);
    expect(idle.overlay.suggestions(idle.result).suggestions).toHaveLength(0);
    expect(idle.overlay.acceptSuggestion('g:s>a,b')).toEqual({ ok: false, reason: 'STALE' });
  });
});
