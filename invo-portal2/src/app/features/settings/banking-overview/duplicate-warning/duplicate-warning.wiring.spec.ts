import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { FileReconcileModalComponent } from '../components/file-reconcile-modal/file-reconcile-modal.component';
import { CreateEntryService } from '../create-entry/services/create-entry.service';
import { parseGenericCsv } from '../pages/file-reconciliation/utils/file-reconciliation-csv';
import { FileReconciliationComponent } from '../pages/file-reconciliation/file-reconciliation.component';
import { ReconciliationFilesService } from '../reconciliation-files/services/reconciliation-files.service';
import { SavePeriodService } from '../reconcile-entry/services/save-period.service';
import { SavePeriodDialogComponent } from '../reconcile-entry/save-dialog/save-period-dialog.component';
import { BankingOverviewService } from '../services/banking-overview.service';
import { ReconciliationTransaction } from '../services/banking-overview.types';
import { FileHashStore, sha256Hex } from './utils/duplicate-warning.store';
import { stubSubtleCrypto } from './utils/duplicate-warning.test-utils';

const book = (id: string, over: Partial<ReconciliationTransaction>): ReconciliationTransaction => ({
  id, reference: 'Invoice Payment', referenceId: null, referenceNumber: `X-${id}`, transactionDetails: '', date: '2026-11-05',
  Debit: 0, Credit: 0, reconcile: false, reconciliationId: null, ...over,
} as ReconciliationTransaction);

type Row = { id: string; from: string | null; to: string | null; status: '' | 'in-progress' | 'reconciled'; closingBalance: number; total: number; reconciledAt: null };
const period = (id: string, from: string | null, to: string | null, status: Row['status'] = 'reconciled'): Row => ({ id, from, to, status, closingBalance: 0, total: 0, reconciledAt: null });

const CSV_TEXT = ['Date,Debit,Credit', '2026-11-05,,100.000'].join('\n');
const FILE = () => new File([CSV_TEXT], 'Nov statement.csv', { type: 'text/csv' });

const bannerText = (el: HTMLElement) => el.querySelector('app-duplicate-warning')?.textContent ?? '';

beforeEach(() => { localStorage.clear(); stubSubtleCrypto(); });
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

// ───────────────────────────── the file page ─────────────────────────────

describe('FileReconciliationComponent: duplicate statement warning', () => {
  let periods: Record<string, Row[]>;
  let listFails: boolean;
  let getList: ReturnType<typeof vi.fn>;
  let modalOpen: ReturnType<typeof vi.fn>;
  let dialogResult: unknown;
  let duringDialog: (() => void) | null;

  const make = async (csv = CSV_TEXT, method: 'amount-date' | 'both' = 'amount-date') => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'bank-1' } } } },
        { provide: Router, useValue: { navigate: vi.fn().mockResolvedValue(true) } },
        { provide: BankingOverviewService, useValue: {
          getReconciliationList: getList,
          getTransactions: vi.fn(async () => ({ list: [book('a', { Debit: 100 })], count: 1, pageCount: 1 })),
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
    c.file1Name.set('Nov statement.csv');
    (c as unknown as { rawFile1: File }).rawFile1 = FILE();
    c.dup.setFile(FILE());
    c.mapping1.set({ referenceCol: null, amountCol: null, dateCol: 'Date' });
    c.amountMode.set('split');
    c.debitCol.set('Debit');
    c.creditCol.set('Credit');
    c.method.set(method);
    c.tolerance.set(0);
    c.dateWindow.set(0);
    c.dateRange.set({ start: new Date(2026, 10, 1), end: new Date(2026, 10, 30) });
    await c.fetchOurData();
    await c.runReconciliation();
    c.entry.set('open-file-page');
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitFor(() => expect(getList.mock.calls.length).toBeGreaterThan(0));
    await new Promise(r => setTimeout(r, 30));
    fixture.detectChanges();
    return { c, fixture, el: fixture.nativeElement as HTMLElement };
  };
  const stored = () => new FileHashStore().read('bank-1');

  beforeEach(() => {
    periods = { 'bank-1': [], 'bank-2': [] };
    listFails = false;
    getList = vi.fn(async (p: { accountId: string }) => {
      if (listFails) throw new Error('down');
      return { list: periods[p.accountId] ?? [], count: 0, pageCount: 1 };
    });
    dialogResult = { kind: 'saved', id: 'p-new', keepFile: false, from: '2026-11-01' };
    duringDialog = null;
    modalOpen = vi.fn(() => { duringDialog?.(); return { afterClosed: () => Promise.resolve(dialogResult) }; });
  });

  it('shows the overlapping period under the file chooser, touching end days included', async () => {
    periods['bank-1'] = [period('a', '2026-10-01', '2026-11-05', 'in-progress')];     // ends ON the statement's only day
    const { el } = await make();
    expect(bannerText(el)).toContain('BANKING_OVERVIEW.DUPLICATE.OVERLAP');
    expect(el.querySelector('.fr-file-panel app-duplicate-warning')).not.toBeNull();   // it sits with the chooser
  });

  it('one day apart: no overlap warning', async () => {
    periods['bank-1'] = [period('a', '2026-10-01', '2026-11-04'), period('b', '2026-11-06', '2026-11-30')];
    const { el } = await make();
    expect(bannerText(el)).not.toContain('BANKING_OVERVIEW.DUPLICATE.OVERLAP');
  });

  it('names a few periods and says "and N more" for the rest', async () => {
    periods['bank-1'] = Array.from({ length: 5 }, (_, i) => period(`p${i}`, '2026-11-01', `2026-11-${10 + i}`));
    const { c, el } = await make();
    expect(c.dup.overlaps()).toHaveLength(5);
    expect(el.querySelectorAll('app-duplicate-warning .dw-period')).toHaveLength(3);
    expect(bannerText(el)).toContain('BANKING_OVERVIEW.DUPLICATE.AND_MORE');
  });

  it('a failed list call is a quiet note, never an error and never a block', async () => {
    listFails = true;
    const { c, el } = await make();
    expect(c.dup.listFailed()).toBe(true);
    expect(bannerText(el)).toContain('BANKING_OVERVIEW.DUPLICATE.LIST_FAILED');
    expect(bannerText(el)).not.toContain('BANKING_OVERVIEW.DUPLICATE.OVERLAP');
    expect(c.matchedCount()).toBe(1);
  });

  it('states the per-browser limit', async () => {
    const { el } = await make();
    expect(bannerText(el)).toContain('BANKING_OVERVIEW.DUPLICATE.BROWSER_NOTE');
  });

  it('undecided Date order: no overlap warning (the periods may be read, the statement has no range)', async () => {
    periods['bank-1'] = [period('a', '2026-01-01', '2026-12-31')];
    const { c, el } = await make(['Date,Debit,Credit', '05/11/2026,,100.000'].join('\n'), 'both');
    expect(c.dateModel.blocked()).toBe(true);
    expect(c.dup.overlaps()).toEqual([]);
    expect(bannerText(el)).not.toContain('BANKING_OVERVIEW.DUPLICATE.OVERLAP');
  });

  it('undecided Date order with a readable ISO row in the file: still no overlap warning (the range is not trusted yet)', async () => {
    periods['bank-1'] = [period('a', '2026-11-01', '2026-11-30')];
    const { c, el } = await make(['Date,Debit,Credit', '2026-11-05,,100.000', '05/11/2026,,50.000'].join('\n'), 'both');
    expect(c.dateModel.blocked()).toBe(true);
    expect(c.dup.overlaps()).toEqual([]);
    expect(bannerText(el)).not.toContain('BANKING_OVERVIEW.DUPLICATE.OVERLAP');
  });

  it('switching account re-evaluates and never shows the first account\'s periods for the second', async () => {
    periods['bank-1'] = [period('a', '2026-11-01', '2026-11-30')];
    const { c, fixture, el } = await make();
    expect(c.dup.overlaps()).toHaveLength(1);
    c.accountId.set('bank-2');
    fixture.detectChanges();
    expect(c.dup.overlaps()).toEqual([]);
    await vi.waitFor(() => expect(getList).toHaveBeenCalledWith({ accountId: 'bank-2', page: 1, limit: expect.any(Number) }));
    fixture.detectChanges();
    expect(bannerText(el)).not.toContain('BANKING_OVERVIEW.DUPLICATE.OVERLAP');
  });

  describe('the file hash is stored only after a successful Save as in-progress', () => {
    it('stores it after a save (name and time only, for THIS account)', async () => {
      const { c } = await make();
      await c.savePeriod();
      expect(stored()).toHaveLength(1);
      expect(stored()[0]).toMatchObject({ name: 'Nov statement.csv', hash: await sha256Hex(FILE()) });
      expect(new FileHashStore().read('bank-2')).toEqual([]);
    });

    it('nothing is stored while the dialog is still open (never before the save)', async () => {
      const { c } = await make();
      let during = -1;
      duringDialog = () => { during = stored().length; };
      await c.savePeriod();
      expect(during).toBe(0);
      expect(stored()).toHaveLength(1);
    });

    it('nothing is stored when the dialog is cancelled', async () => {
      dialogResult = null;
      const { c } = await make();
      await c.savePeriod();
      expect(stored()).toEqual([]);
    });

    it('nothing is stored when the save failed or its outcome is unknown', async () => {
      const { c } = await make();
      for (const result of [{ kind: 'failed' }, { kind: 'unknown' }, undefined]) {
        dialogResult = result;
        await c.savePeriod();
      }
      expect(stored()).toEqual([]);
    });

    it('with "keep the file": nothing is stored if the file upload failed, and it is stored when the upload succeeded', async () => {
      dialogResult = { kind: 'saved', id: 'p-new', keepFile: true, from: '2026-11-01' };
      const { c } = await make();
      vi.spyOn(c.uploads, 'startWith').mockReturnValue(true);
      const flush = vi.spyOn(c.uploads, 'flush').mockResolvedValue(false);
      await c.savePeriod();
      expect(stored()).toEqual([]);
      flush.mockResolvedValue(true);
      await c.savePeriod();
      expect(stored()).toHaveLength(1);
    });

    it('the second time the same file is loaded the save dialog is told, and the banner warns', async () => {
      const { c, fixture, el } = await make();
      await c.savePeriod();
      c.dup.setFile(FILE());
      await vi.waitFor(() => expect(c.dup.sameFile()).not.toBeNull());
      fixture.detectChanges();
      expect(bannerText(el)).toContain('BANKING_OVERVIEW.DUPLICATE.SAME_FILE');
      await c.savePeriod();
      expect(modalOpen.mock.calls[1][1].data.sameFile).toMatchObject({ name: 'Nov statement.csv' });
    });

    it('a different file for the same account is not flagged', async () => {
      const { c, fixture, el } = await make();
      await c.savePeriod();
      c.dup.setFile(new File(['Date,Debit,Credit\n2026-11-06,,5.000'], 'other.csv'));
      await new Promise(r => setTimeout(r, 30));
      fixture.detectChanges();
      expect(c.dup.sameFile()).toBeNull();
      expect(bannerText(el)).not.toContain('SAME_FILE');
    });

    it('the same file is not flagged for ANOTHER account', async () => {
      const { c, fixture } = await make();
      await c.savePeriod();
      c.accountId.set('bank-2');
      fixture.detectChanges();
      expect(c.dup.sameFile()).toBeNull();
    });
  });

  describe('a warning never blocks anything', () => {
    it('with an overlap AND a same-file warning the Save button is enabled and the dialog still opens', async () => {
      periods['bank-1'] = [period('a', '2026-11-01', '2026-11-30')];
      const { c, fixture, el } = await make();
      await c.savePeriod();                                                              // remembers the file
      c.dup.setFile(FILE());
      await vi.waitFor(() => expect(c.dup.sameFile()).not.toBeNull());
      fixture.detectChanges();
      expect(c.dup.overlaps()).toHaveLength(1);
      const save = el.querySelector<HTMLButtonElement>('.fr-save button.btn-primary')!;
      expect(save.disabled).toBe(false);
      modalOpen.mockClear();
      save.click();
      await vi.waitFor(() => expect(modalOpen).toHaveBeenCalledTimes(1));
    });

    it('a failed read of the periods does not stop a save either', async () => {
      listFails = true;
      const { c } = await make();
      await c.savePeriod();
      expect(modalOpen).toHaveBeenCalledTimes(1);
    });

    it('no crypto.subtle and no storage: the page still saves, silently', async () => {
      vi.stubGlobal('crypto', {});
      const { c } = await make();
      await c.savePeriod();
      expect(modalOpen).toHaveBeenCalledTimes(1);
      expect(stored()).toEqual([]);
    });
  });
});

// ───────────────────────────── the save dialog ─────────────────────────────

describe('SavePeriodDialogComponent: same-file warning', () => {
  const tx = (id: string): ReconciliationTransaction => book(id, { Credit: 5 });
  const make = async (sameFile?: { hash: string; name: string; savedAt: string } | null) => {
    const ref = { close: vi.fn(), setResult: vi.fn() };
    const service = {
      suggestFrom: vi.fn().mockResolvedValue('2026-11-01'), openingBalance: vi.fn().mockResolvedValue(10),
      latest: vi.fn().mockResolvedValue(null), findCreated: vi.fn().mockResolvedValue(null), save: vi.fn().mockResolvedValue({ kind: 'saved', id: 'n' }),
    };
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: { accountId: 'bank-1', rows: [tx('a')], unresolved: 0, loadedRange: null, defaultTo: '2026-11-30', closingBalance: 100, sameFile } },
        { provide: MODAL_REF, useValue: ref },
        { provide: SavePeriodService, useValue: service },
      ],
    });
    const fixture = TestBed.createComponent(SavePeriodDialogComponent);
    await fixture.whenStable();
    fixture.detectChanges();
    return { c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, service };
  };

  it('says the exact file was already saved, with the date, and the Save button stays usable', async () => {
    const { c, el } = await make({ hash: 'a'.repeat(64), name: 'Nov statement.csv', savedAt: '2026-11-02T08:00:00.000Z' });
    expect(el.querySelector('app-duplicate-warning')!.textContent).toContain('BANKING_OVERVIEW.DUPLICATE.SAME_FILE');
    expect(c.canSave()).toBe(true);
    const save = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(b => b.classList.contains('sp-btn--primary'))!;
    expect(save.disabled).toBe(false);
  });

  it('shows nothing extra without a same-file hint', async () => {
    const { el } = await make(null);
    expect(el.querySelector('app-duplicate-warning .dw')).toBeNull();
  });
});

// ───────────────────────────── the reconcile modal ─────────────────────────────

describe('FileReconcileModalComponent: duplicate statement warning', () => {
  let getList: ReturnType<typeof vi.fn>;

  const make = (periods: Row[], accountId: string | undefined = 'bank-1', fail = false) => {
    getList = vi.fn(async () => { if (fail) throw new Error('down'); return { list: periods, count: 0, pageCount: 1 }; });
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: { transactions: [book('a', { Debit: 100 })], accountId, from: '2026-11-01', to: '2026-11-30', onEntryCreated: vi.fn() } },
        { provide: MODAL_REF, useValue: { close: vi.fn(), dismiss: vi.fn() } },
        { provide: ToastService, useValue: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } },
        { provide: PrivilegeService, useValue: { check: () => true } },
        { provide: ModalService, useValue: { open: vi.fn() } },
        { provide: CreateEntryService, useValue: { checkLedger: vi.fn() } },
        { provide: BankingOverviewService, useValue: { getReconciliationList: getList } },
      ],
    });
    const fixture = TestBed.createComponent(FileReconcileModalComponent);
    const c = fixture.componentInstance;
    c.applyFile(parseGenericCsv(CSV_TEXT), 'Nov statement.csv');
    c.dup.setFile(FILE());
    c.dateWindow.set(0);
    c.amountTol.set(0);
    c.method.set('amount-date');
    fixture.detectChanges();
    return { c, fixture, el: fixture.nativeElement as HTMLElement };
  };
  const settle = async (f: { detectChanges(): void }) => { await new Promise(r => setTimeout(r, 30)); f.detectChanges(); };

  it('shows the overlapping period in the result area, inclusive of the touching day', async () => {
    const { fixture, el } = make([period('a', '2026-10-01', '2026-11-05')]);
    await settle(fixture);
    expect(bannerText(el)).toContain('BANKING_OVERVIEW.DUPLICATE.OVERLAP');
    expect(getList).toHaveBeenCalledTimes(1);
  });

  it('one day apart, or no periods: nothing to warn about', async () => {
    const a = make([period('a', '2026-10-01', '2026-11-04')]);
    await settle(a.fixture);
    expect(bannerText(a.el)).not.toContain('BANKING_OVERVIEW.DUPLICATE.OVERLAP');
  });

  it('no account (the list is not asked): no warning, no error', async () => {
    const { fixture, el } = make([period('a', '2026-11-01', '2026-11-30')], '');
    await settle(fixture);
    expect(getList).not.toHaveBeenCalled();
    expect(bannerText(el)).not.toContain('BANKING_OVERVIEW.DUPLICATE.OVERLAP');
  });

  it('a failed list is quiet', async () => {
    const { c, fixture, el } = make([], 'bank-1', true);
    await settle(fixture);
    expect(c.dup.listFailed()).toBe(true);
    expect(bannerText(el)).toContain('BANKING_OVERVIEW.DUPLICATE.LIST_FAILED');
  });

  it('knows a file saved earlier for this account (read only: the modal never stores a hash)', async () => {
    new FileHashStore().add('bank-1', { hash: (await sha256Hex(FILE()))!, name: 'earlier.csv', savedAt: '2026-11-02T08:00:00.000Z' });
    const { c, fixture, el } = make([]);
    await settle(fixture);
    expect(c.dup.sameFile()).toMatchObject({ name: 'earlier.csv' });
    expect(bannerText(el)).toContain('BANKING_OVERVIEW.DUPLICATE.SAME_FILE');
    expect(new FileHashStore().read('bank-1')).toHaveLength(1);
  });

  it('the same bytes saved for ANOTHER account do not warn here', async () => {
    new FileHashStore().add('bank-2', { hash: (await sha256Hex(FILE()))!, name: 'earlier.csv', savedAt: '2026-11-02T08:00:00.000Z' });
    const { c, fixture } = make([]);
    await settle(fixture);
    expect(c.dup.sameFile()).toBeNull();
  });

  it('undecided Date order: no overlap warning', async () => {
    const { c, fixture, el } = make([period('a', '2026-01-01', '2026-12-31')]);
    c.applyFile(parseGenericCsv(['Date,Debit,Credit', '05/11/2026,,100.000'].join('\n')), 'x.csv');
    c.method.set('both');
    fixture.detectChanges();
    await settle(fixture);
    expect(c.dateModel.blocked()).toBe(true);
    expect(c.dup.overlaps()).toEqual([]);
    expect(bannerText(el)).not.toContain('BANKING_OVERVIEW.DUPLICATE.OVERLAP');
  });
});
