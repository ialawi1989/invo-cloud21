import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { CreateEntryService } from '../../create-entry/services/create-entry.service';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { parseGenericCsv } from './utils/file-reconciliation-csv';
import { parseMt940 } from './utils/file-reconciliation-mt940';
import { FileReconciliationComponent } from './file-reconciliation.component';

const ledger = (id: string, ref: string, debit: number, date: string): ReconciliationTransaction => ({
  id, reference: 'Invoice Payment', referenceId: null, referenceNumber: ref, transactionDetails: '', date,
  Debit: debit, Credit: 0, reconcile: false,
} as ReconciliationTransaction);

// A statement Credit per row, dates written dd/mm/yyyy. 13/11 proves day first for the whole column.
const PROVEN = ['Date,Reference,Debit,Credit', '13/11/2026,,,9.250', '05/11/2026,,,4.000'].join('\n');
const AMBIGUOUS = ['Date,Reference,Debit,Credit', '05/11/2026,X-5,,4.000'].join('\n');

const BOOKS = [ledger('nov13', 'L-13', 9.25, '2026-11-13'), ledger('nov5', 'L-5', 4, '2026-11-05'), ledger('may11', 'L-11', 4, '2026-05-11')];
const BY_REF = [ledger('byref', 'X-5', 4, '2026-03-01')];                       // matched by reference, on a date nowhere near

const MT940 = [':20:STMT1', ':25:BH00BBKU00100000332607', ':28C:1/1', ':60F:C261101BHD100,000', ':61:2611051105C4,000NTRFREF1//B1', ':86:Payment', ':62F:C261130BHD104,000'].join('\n');
const VIEW = 'reconciliationSecurity.actions.view.access';

describe('FileReconciliationComponent: Date order', () => {
  let getTransactions: ReturnType<typeof vi.fn>;
  let byNumber: ReturnType<typeof vi.fn>;
  let modalOpen: ReturnType<typeof vi.fn>;
  let granted: string[];

  const make = async (csv: string, method: 'reference' | 'amount-date' | 'both' = 'amount-date', referenceCol: string | null = null) => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'bank-1' } } } },
        { provide: BankingOverviewService, useValue: { getTransactions, getTransactionsByTransactionNumber: byNumber, getAccountName: vi.fn().mockResolvedValue('Main bank') } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } },
        { provide: PrivilegeService, useValue: { check: (k: string) => granted.includes(k) } },
        { provide: ModalService, useValue: { open: modalOpen } },
        { provide: CreateEntryService, useValue: { checkLedger: vi.fn() } },
      ],
    });
    const c = TestBed.createComponent(FileReconciliationComponent).componentInstance;
    c.accountId.set('bank-1');
    c.file1.set(parseGenericCsv(csv));
    c.mapping1.set({ referenceCol, amountCol: null, dateCol: 'Date' });
    c.amountMode.set('split');
    c.debitCol.set('Debit');
    c.creditCol.set('Credit');
    c.method.set(method);
    c.tolerance.set(0);
    c.dateWindow.set(0);
    c.dateRange.set({ start: new Date(2026, 0, 1), end: new Date(2026, 11, 31) });
    await c.fetchOurData();
    return c;
  };

  beforeEach(() => {
    granted = [VIEW];
    getTransactions = vi.fn(async () => ({ list: BOOKS, count: BOOKS.length, pageCount: 1 }));
    byNumber = vi.fn().mockResolvedValue([]);
    modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(null) }));
  });

  describe('Auto with proof in the column', () => {
    it('a dd/mm CSV matches the right ledger day: Nov 13 and Nov 5, not the 11 May decoy', async () => {
      const c = await make(PROVEN);
      expect(c.dateModel.info()).toMatchObject({ order: 'dmy', needsChoice: false });
      expect(c.canReconcile()).toBe(true);
      await c.runReconciliation();
      const r = c.result()!;
      expect(r.matched.map(m => m.file2['Date']).sort()).toEqual(['2026-11-05', '2026-11-13']);
      expect(r.unmatchedFile1).toHaveLength(0);
    });

    it('the engine receives yyyy-MM-dd for the statement side', async () => {
      const c = await make(PROVEN);
      await c.runReconciliation();
      expect(c.result()!.matched.map(m => m.file1['Date']).sort()).toEqual(['2026-11-05', '2026-11-13']);
    });

    it('the statement the screen holds is not changed (only the copy given to the engine is)', async () => {
      const c = await make(PROVEN);
      await c.runReconciliation();
      expect(c.file1()!.rows.map(r => r['Date'])).toEqual(['13/11/2026', '05/11/2026']);
    });
  });

  describe('a fully ambiguous column', () => {
    it('amount + date matching is off until a choice is made', async () => {
      const c = await make(AMBIGUOUS);
      expect(c.dateModel.blocked()).toBe(true);
      expect(c.canReconcile()).toBe(false);
      await c.runReconciliation();
      expect(c.result()).toBeNull();
    });

    it('Day first and Month first each match their own ledger day', async () => {
      const c = await make(AMBIGUOUS);
      c.dateModel.setChoice('dmy');
      expect(c.canReconcile()).toBe(true);
      await c.runReconciliation();
      expect(c.result()!.matched.map(m => m.file2['Date'])).toEqual(['2026-11-05']);

      c.dateModel.setChoice('mdy');
      await c.runReconciliation();
      expect(c.result()!.matched.map(m => m.file2['Date'])).toEqual(['2026-05-11']);
    });

    it('a manual choice overrides what Auto inferred', async () => {
      const c = await make(PROVEN);
      c.dateModel.setChoice('mdy');
      await c.runReconciliation();
      expect(c.result()!.matched.map(m => m.file2['Date']).sort()).toEqual(['2026-05-11', '2026-11-13']);
    });
  });

  describe('reference matching is unaffected', () => {
    it('the Reference method still runs while the date order is undecided', async () => {
      byNumber.mockResolvedValue(BY_REF);
      const c = await make(AMBIGUOUS, 'reference', 'Reference');
      expect(c.dateModel.blocked()).toBe(true);
      expect(c.canReconcile()).toBe(true);
      await c.runReconciliation();
      expect(c.result()!.matched.map(m => m.file2['Reference'])).toEqual(['X-5']);
      expect(byNumber).toHaveBeenCalledWith('bank-1', ['X-5']);
    });

    it('Try both runs as Reference only while undecided, then adds amount + date after a choice', async () => {
      byNumber.mockResolvedValue(BY_REF);
      const csv = ['Date,Reference,Debit,Credit', '05/11/2026,X-5,,4.000', '05/11/2026,,,4.000'].join('\n');
      const c = await make(csv, 'both', 'Reference');
      expect(c.canReconcile()).toBe(true);
      await c.runReconciliation();
      expect(c.result()!.matched).toHaveLength(1);
      expect(c.result()!.matched[0].file2['Reference']).toBe('X-5');
      c.dateModel.setChoice('dmy');
      await c.runReconciliation();
      expect(c.result()!.matched).toHaveLength(2);
    });

    it('Try both without a reference column cannot run while undecided', async () => {
      const c = await make(AMBIGUOUS, 'both', null);
      expect(c.canReconcile()).toBe(false);
    });
  });

  describe('MT940', () => {
    it('is hidden and never blocks (fixed YYMMDD)', async () => {
      const c = await make(PROVEN);
      c.file1.set(parseMt940(MT940));
      expect(c.dateModel.info().hidden).toBe(true);
      expect(c.dateModel.blocked()).toBe(false);
    });
  });

  describe('the same value feeds Create entry, Record payment and Save as in-progress', () => {
    it('a Create entry line carries the chosen reading', async () => {
      granted = [VIEW, 'expenseSecurity.actions.add.access', 'invoicePaymentsSecurity.actions.add.access'];
      const c = await make(AMBIGUOUS);
      c.dateModel.setChoice('dmy');
      await c.runReconciliation();
      expect(c.result()!.unmatchedFile1).toHaveLength(0);                       // matched; use an unmatched book instead
      getTransactions.mockImplementation(async () => ({ list: [ledger('z', 'Z', 1, '2026-01-01')], count: 1, pageCount: 1 }));   // nothing that matches
      await c.fetchOurData();
      await c.runReconciliation();
      expect(c.flow.view()[0].line.date).toBe('2026-11-05');
      c.dateModel.setChoice('mdy');
      await c.runReconciliation();
      expect(c.flow.view()[0].line.date).toBe('2026-05-11');
    });

    it('Record payment opens with the same line (one reading, asked once)', async () => {
      granted = [VIEW, 'invoicePaymentsSecurity.actions.add.access'];
      getTransactions.mockImplementation(async () => ({ list: [ledger('z', 'Z', 1, '2026-01-01')], count: 1, pageCount: 1 }));   // nothing that matches
      const c = await make(AMBIGUOUS);
      c.dateModel.setChoice('dmy');
      await c.runReconciliation();
      await c.flow.createPayment(c.flow.view()[0]);
      expect(modalOpen.mock.calls[0][1].data.line.date).toBe('2026-11-05');
    });

    it('Save as in-progress proposes the end date read with the same order', async () => {
      const c = await make(['Date,Reference,Debit,Credit', '05/11/2026,,,4.000', '06/11/2026,,,9.250'].join('\n'));
      c.dateModel.setChoice('dmy');
      await c.runReconciliation();
      await c.savePeriod();
      expect(modalOpen.mock.calls[0][1].data.defaultTo).toBe('2026-11-06');
    });

    it('and with the other order the proposed end date is the other reading', async () => {
      const c = await make(['Date,Reference,Debit,Credit', '05/11/2026,,,4.000', '06/11/2026,,,9.250'].join('\n'));
      c.dateModel.setChoice('mdy');
      getTransactions.mockImplementation(async () => ({ list: [ledger('a', 'A', 4, '2026-05-11'), ledger('b', 'B', 9.25, '2026-06-11')], count: 2, pageCount: 1 }));
      await c.fetchOurData();
      await c.runReconciliation();
      await c.savePeriod();
      expect(modalOpen.mock.calls[0][1].data.defaultTo).toBe('2026-06-11');
    });
  });

  it('the template drops earlier results when the order changes', () => {
    const html = fs.readFileSync(path.join(__dirname, 'file-reconciliation.component.html'), 'utf8');
    expect(html).toContain('<app-date-order-control [model]="dateModel" (changed)="result.set(null)"/>');
  });
});
