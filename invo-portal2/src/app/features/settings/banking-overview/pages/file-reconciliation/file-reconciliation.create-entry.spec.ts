import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { CreateEntryService } from '../../create-entry/services/create-entry.service';
import { CheckContext, CreateOutcome } from '../../create-entry/models/create-entry.types';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { parseGenericCsv } from './utils/file-reconciliation-csv';
import { FileReconciliationComponent } from './file-reconciliation.component';

const ledger = (over: Partial<ReconciliationTransaction>): ReconciliationTransaction => ({
  id: 'x', reference: 'Invoice Payment', referenceId: null, referenceNumber: 'OTHER', transactionDetails: '', date: '2026-11-03',
  Debit: 7, Credit: 0, reconcile: false, ...over,
} as ReconciliationTransaction);

// A bank fee: money out (statement Debit), no reference. Separate Debit / Credit columns, because on this page a single
// signed column never matches by amount (the ledger side is unsigned): the existing defect listed as Phase 5 item 6.
const CSV = ['Date,Debit,Credit', '2026-11-11,1.500,'].join('\n');
const created = ledger({ id: 'exp-9', reference: 'Expense', referenceNumber: 'R9', Debit: 0, Credit: 1.5, date: '2026-11-11' });
const ctx: CheckContext = { type: 'expense', accountId: 'bank-1', branchId: 'br-1', date: '2026-11-11', amount: 1.5, direction: 'out', reference: 'R9' };

describe('FileReconciliationComponent: Create entry from the Not in books tab', () => {
  let ledgerRows: ReconciliationTransaction[];
  let getTransactions: ReturnType<typeof vi.fn>;
  let outcomes: Array<CreateOutcome | null>;
  let toast: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn>; warning: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> };
  let allow: boolean;

  const make = async (csv = CSV, signed = false) => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'bank-1' } } } },
        { provide: BankingOverviewService, useValue: { getTransactions, getTransactionsByTransactionNumber: vi.fn().mockResolvedValue([]), getAccountName: vi.fn().mockResolvedValue('Main bank') } },
        { provide: ToastService, useValue: toast },
        { provide: PrivilegeService, useValue: { check: () => allow } },
        { provide: ModalService, useValue: { open: vi.fn(() => ({ afterClosed: () => Promise.resolve(outcomes.shift()) })) } },
        { provide: CreateEntryService, useValue: { checkLedger: vi.fn() } },
      ],
    });
    const c = TestBed.createComponent(FileReconciliationComponent).componentInstance;
    c.accountId.set('bank-1');
    c.file1.set(parseGenericCsv(csv));
    if (signed) {
      c.mapping1.set({ referenceCol: null, amountCol: 'Amount', dateCol: 'Date' });   // one signed column
    } else {
      c.mapping1.set({ referenceCol: null, amountCol: null, dateCol: 'Date' });
      c.amountMode.set('split');
      c.debitCol.set('Debit');
      c.creditCol.set('Credit');
    }
    c.method.set('amount-date');
    c.tolerance.set(0);
    c.dateWindow.set(0);
    c.dateRange.set({ start: new Date(2026, 10, 1), end: new Date(2026, 10, 30) });
    await c.fetchOurData();
    await c.runReconciliation();
    return c;
  };

  beforeEach(() => {
    ledgerRows = [ledger({ id: 'a' })];
    getTransactions = vi.fn(async () => ({ list: ledgerRows, count: ledgerRows.length, pageCount: 1 }));
    outcomes = [];
    toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
    allow = true;
  });

  it('the statement line starts in Not in books and may be created', async () => {
    const c = await make();
    expect(c.result()!.unmatchedFile1).toHaveLength(1);
    expect(c.canCreateEntries).toBe(true);
    expect(c.flow.view()[0].canCreate).toBe(true);
    expect(c.flow.view()[0].line).toMatchObject({ amount: 1.5, direction: 'out', date: '2026-11-11' });
  });

  it('dates are read with the whole column day/month order: one 13/11 proves day-first for 05/11 too', async () => {
    const c = await make(['Date,Debit,Credit', '13/11/2026,1.500,', '05/11/2026,2.000,'].join('\n'));
    const lines = c.flow.view().map(v => v.line);
    expect(lines.map(l => l.date)).toEqual(['2026-11-13', '2026-11-05']);
    expect(lines.every(l => !l.dateChoices)).toBe(true);
  });

  it('a column with no proof is ambiguous: no date is guessed until the user picks the Date order', async () => {
    const csv = ['Date,Debit,Credit', '05/11/2026,1.500,'].join('\n');
    const c = await make(csv);
    // Phase D: amount + date matching waits for the choice, so there is no result and nothing to create yet...
    expect(c.dateModel.blocked()).toBe(true);
    expect(c.flow.view()).toEqual([]);
    // ...and once chosen the line carries that single reading instead of "no date, both readings offered".
    c.dateModel.setChoice('dmy');
    await c.runReconciliation();
    const line = c.flow.view()[0].line;
    expect(line.date).toBe('2026-11-05');
    expect(line.dateChoices).toBeUndefined();
    expect(c.flow.view()[0].canCreate).toBe(true);
  });

  describe('a single amount column with negatives (money out written as -1.500)', () => {
    const SIGNED = ['Date,Amount', '2026-11-11,-1.500'].join(String.fromCharCode(10));

    it('matches the unsigned ledger by amount and date, so the created entry can move to Matched', async () => {
      ledgerRows = [ledger({ id: 'a' }), created];              // the books already hold the 1.500 entry
      const c = await make(SIGNED, true);
      expect(c.result()!.matched).toHaveLength(1);
      expect(c.result()!.unmatchedFile1).toHaveLength(0);
    });

    it('creating from such a line keeps its direction (money out) and moves it to Matched afterwards', async () => {
      const c = await make(SIGNED, true);
      expect(c.result()!.unmatchedFile1).toHaveLength(1);        // not in the books yet
      expect(c.flow.view()[0].line).toMatchObject({ amount: 1.5, direction: 'out', date: '2026-11-11' });
      ledgerRows = [ledger({ id: 'a' }), created];
      outcomes.push({ kind: 'created', id: 'exp-9', row: created });
      await c.flow.createOne(c.flow.view()[0]);
      expect(c.result()!.matched).toHaveLength(1);
      expect(c.result()!.unmatchedFile1).toHaveLength(0);
    });

    it('a single column with only positive amounts and the split layout are not affected', async () => {
      ledgerRows = [ledger({ id: 'a' }), created];
      const positive = await make(['Date,Amount', '2026-11-11,1.500'].join(String.fromCharCode(10)), true);
      expect(positive.result()!.matched).toHaveLength(1);
      TestBed.resetTestingModule();
      const split = await make(CSV);
      expect(split.result()!.matched).toHaveLength(1);
    });
  });

  it('is not offered without an add privilege for any type', async () => {
    allow = false;
    const c = await make();
    expect(c.canCreateEntries).toBe(false);
  });

  it('after a created entry the ledger is reloaded and matching re-runs, so the line moves to Matched', async () => {
    const c = await make();
    c.resultTab.set('unmatchedFile1');
    const calls = getTransactions.mock.calls.length;
    ledgerRows = [ledger({ id: 'a' }), created];              // the server now returns the new entry
    outcomes.push({ kind: 'created', id: 'exp-9', row: created });
    await c.flow.createOne(c.flow.view()[0]);

    expect(getTransactions.mock.calls.length).toBe(calls + 1); // fetchOurData ran again
    expect(c.result()!.matched).toHaveLength(1);
    expect(c.result()!.unmatchedFile1).toHaveLength(0);
    expect(c.flow.createdCount()).toBe(1);                      // the created set survives the reload
    expect(toast.warning).not.toHaveBeenCalled();               // in range: no out-of-range warning
  });

  it('what the user set up survives the reload: tab, mapping, method, tolerance, window and amount mode', async () => {
    const c = await make();
    c.resultTab.set('unmatchedFile1');
    c.tolerance.set(0.25);
    c.dateWindow.set(1);
    const mapping = c.mapping1();
    ledgerRows = [ledger({ id: 'a' }), created];
    outcomes.push({ kind: 'created', id: 'exp-9', row: created });
    await c.flow.createOne(c.flow.view()[0]);
    expect(c.resultTab()).toBe('unmatchedFile1');               // runReconciliation would have forced 'matched'
    expect(c.mapping1()).toEqual(mapping);
    expect(c.method()).toBe('amount-date');
    expect(c.tolerance()).toBe(0.25);
    expect(c.dateWindow()).toBe(1);
    expect(c.amountMode()).toBe('split');
    expect(c.debitCol()).toBe('Debit');
    expect(c.creditCol()).toBe('Credit');
  });

  it('a date outside the loaded range shows the out-of-range warning and the line is not claimed as matched', async () => {
    const c = await make();
    const outside = ledger({ id: 'exp-8', reference: 'Expense', referenceNumber: 'R8', Debit: 0, Credit: 1.5, date: '2026-12-15' });
    ledgerRows = [ledger({ id: 'a' })];                         // the range query cannot return it
    outcomes.push({ kind: 'created', id: 'exp-8', row: outside });
    await c.flow.createOne(c.flow.view()[0]);
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(c.result()!.matched).toHaveLength(0);
    expect(c.result()!.unmatchedFile1).toHaveLength(1);
  });

  it('unknown or created-but-not-found do not claim anything either; unknown skips the refresh', async () => {
    const c = await make();
    const calls = getTransactions.mock.calls.length;
    outcomes.push({ kind: 'unknown', ctx });
    await c.flow.createOne(c.flow.view()[0]);
    expect(getTransactions.mock.calls.length).toBe(calls);      // nothing was confirmed, so no reload
    expect(c.flow.view()[0].canCreate).toBe(false);
    expect(c.result()!.unmatchedFile1).toHaveLength(1);
  });
});
