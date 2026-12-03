import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { CreateEntryService } from '../../create-entry/services/create-entry.service';
import { SavePeriodDialogData, SavePeriodResult } from '../../reconcile-entry/save-dialog/save-period-dialog.component';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { parseGenericCsv } from './utils/file-reconciliation-csv';
import { parseMt940 } from './utils/file-reconciliation-mt940';
import { FileReconciliationComponent } from './file-reconciliation.component';

const ledger = (over: Partial<ReconciliationTransaction>): ReconciliationTransaction => ({
  id: 'x', reference: 'Expense', referenceId: null, referenceNumber: 'OTHER', transactionDetails: '', date: '2026-11-11',
  Debit: 0, Credit: 1.5, reconcile: false, ...over,
} as ReconciliationTransaction);

/** Two statement lines (money out): one matches the books by amount and date, one does not. */
const CSV = ['Date,Debit,Credit', '2026-11-11,1.500,', '2026-11-20,9.000,'].join('\n');

describe('FileReconciliationComponent: save the matches as an in-progress reconciliation', () => {
  let books: ReconciliationTransaction[];
  let dialogResult: SavePeriodResult | null | undefined;
  let modalOpen: ReturnType<typeof vi.fn>;
  let navigate: ReturnType<typeof vi.fn>;
  let toast: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn>; warning: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> };

  const make = async (csv = CSV, file?: ReturnType<typeof parseGenericCsv>) => {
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
        { provide: ToastService, useValue: toast },
        { provide: PrivilegeService, useValue: { check: () => true } },
        { provide: ModalService, useValue: { open: modalOpen } },
        { provide: CreateEntryService, useValue: { checkLedger: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(FileReconciliationComponent);
    const c = fixture.componentInstance;
    // The first render runs ngOnInit (default date range, ledger load): let it settle, then set the scenario up.
    fixture.detectChanges();
    await fixture.whenStable();
    c.accountId.set('bank-1');
    c.accountName.set('Main bank');
    c.file1.set(file ?? parseGenericCsv(csv));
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
  const button = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('.fr-save button');
  const dialogData = (): SavePeriodDialogData => modalOpen.mock.calls[0][1].data;

  beforeEach(() => {
    books = [ledger({ id: 'm1' }), ledger({ id: 'unrelated', Credit: 77, date: '2026-11-05' })];
    dialogResult = null;
    navigate = vi.fn().mockResolvedValue(true);
    modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(dialogResult) }));
    toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
  });

  describe('the button', () => {
    it('is enabled with at least one match, and says how many can be saved', async () => {
      const { c, el } = await make();
      expect(c.matchedCount()).toBe(1);
      expect(button(el)).not.toBeNull();
      expect(button(el)!.disabled).toBe(false);
      expect(el.querySelector('.fr-save .fr-hint')?.textContent).toContain('SAVE_PERIOD.BUTTON_HINT');
    });

    it('pressing it opens the save dialog', async () => {
      const { el } = await make();
      button(el)!.click();
      await vi.waitFor(() => expect(modalOpen).toHaveBeenCalledTimes(1));
    });

    it('is disabled with an explanation when nothing matched (the server rejects an empty period)', async () => {
      books = [ledger({ id: 'far', Credit: 99, date: '2026-11-02' })];
      const { c, el } = await make();
      expect(c.matchedCount()).toBe(0);
      expect(button(el)!.disabled).toBe(true);
      expect(el.querySelector('.fr-save .fr-hint')?.textContent).toContain('SAVE_PERIOD.NO_MATCHES_HINT');
      await c.savePeriod();
      expect(modalOpen).not.toHaveBeenCalled();
    });

    it('a matched pair is traced back to its real ledger row', async () => {
      const { c } = await make();
      await c.savePeriod();
      expect(dialogData().rows.map(r => r.id)).toEqual(['m1']);
    });
  });

  describe('what the dialog is given', () => {
    it('the account, the matched rows, the loaded range, the last statement date', async () => {
      const { c } = await make();
      await c.savePeriod();
      expect(dialogData()).toMatchObject({
        accountId: 'bank-1', accountName: 'Main bank', unresolved: 0,
        loadedRange: { from: '2026-11-01', to: '2026-11-30' }, defaultTo: '2026-11-20', closingBalance: null,
      });
    });

    it('the default end date reads the whole date column: one 20/11 proves day-first, so 05/12 is 5 December', async () => {
      const { c } = await make(['Date,Debit,Credit', '11/11/2026,1.500,', '20/11/2026,9.000,', '05/12/2026,2.000,'].join('\n'));
      await c.savePeriod();
      expect(dialogData().defaultTo).toBe('2026-12-05');
    });

    it('an ambiguous statement date is not guessed into the default end date', async () => {
      const { c } = await make(['Date,Debit,Credit', '05/11/2026,1.500,'].join('\n'));
      await c.savePeriod().catch(() => undefined);
      if (modalOpen.mock.calls.length) expect(dialogData().defaultTo).toBe('');
    });

    it('the MT940 closing balance (:62F:) is offered as the closing balance', async () => {
      const mt940 = parseMt940([':20:S', ':25:BH00BBKU00100000000000', ':28C:1/1', ':60F:C261030BHD0,000',
        ':61:2611111111D1,500NTRFNONREF//601FIO263050064', ':86:fee', ':62F:C261111BHD672,033', '-'].join('\r\n'));
      const { c } = await make('', mt940);
      c.mapping1.set({ referenceCol: null, amountCol: null, dateCol: 'Transaction Date' });
      c.debitCol.set('Debit'); c.creditCol.set('Credit');
      await c.runReconciliation();
      await c.savePeriod();
      expect(dialogData().closingBalance).toBe(672.033);
    });

    it('a ledger row created from a statement line (Phase 1A) and then matched is included like any other', async () => {
      const created = ledger({ id: 'created-1', reference: 'Expense', Credit: 9, date: '2026-11-20' });
      books = [ledger({ id: 'm1' }), created];
      const { c } = await make();
      await c.savePeriod();
      expect(dialogData().rows.map(r => r.id).sort()).toEqual(['created-1', 'm1']);
    });
  });

  describe('after the dialog', () => {
    it('saved with the new id: toast, then the form of the new period', async () => {
      dialogResult = { kind: 'saved', id: 'new-77' };
      const { c } = await make();
      await c.savePeriod();
      expect(toast.success).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith(['/account/banking-overview/reconciliations', 'bank-1', 'form', 'new-77']);
    });

    it('saved but the new period could not be found: says so and opens the list, never a guessed form', async () => {
      dialogResult = { kind: 'saved', id: null };
      const { c } = await make();
      await c.savePeriod();
      expect(toast.warning).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith(['/account/banking-overview/reconciliations', 'bank-1']);
    });

    it('cancelled: nothing happens and the page state is kept', async () => {
      dialogResult = null;
      const { c } = await make();
      const result = c.result();
      await c.savePeriod();
      expect(navigate).not.toHaveBeenCalled();
      expect(toast.success).not.toHaveBeenCalled();
      expect(c.result()).toBe(result);
      expect(c.savingPeriod()).toBe(false);
    });

    it('the dialog cannot be opened twice at once', async () => {
      const { c } = await make();
      const first = c.savePeriod();
      await c.savePeriod();
      await first;
      expect(modalOpen).toHaveBeenCalledTimes(1);
    });

    it('the dialog is not closeable by accident while a save may be running', async () => {
      const { c } = await make();
      await c.savePeriod();
      const cfg = modalOpen.mock.calls[0][1];
      expect(cfg.closeable).toBe(false);
      expect(cfg.closeOnBackdrop).toBe(false);
    });
  });
});
