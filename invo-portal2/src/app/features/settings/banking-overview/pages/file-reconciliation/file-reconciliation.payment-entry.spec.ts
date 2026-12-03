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

// A customer transfer: money in (statement Credit) with a reference.
const CSV = ['Date,Reference,Debit,Credit', '2026-11-11,REF-1,,100.000'].join('\n');
const payment = ledger({ id: 'pay-9', reference: 'Invoice Payment', referenceNumber: 'REF-1', Debit: 100, Credit: 0, date: '2026-11-11' });
const ctx: CheckContext = { type: 'customer-payment', accountId: 'bank-1', branchId: 'br-1', date: '2026-11-11', amount: 100, direction: 'in', reference: 'REF-1' };

const VIEW = 'reconciliationSecurity.actions.view.access';
const CUSTOMER = 'invoicePaymentsSecurity.actions.add.access';
const SUPPLIER = 'billingPaymentsSecurity.actions.add.access';

describe('FileReconciliationComponent: Record payment from the Not in books tab', () => {
  let ledgerRows: ReconciliationTransaction[];
  let getTransactions: ReturnType<typeof vi.fn>;
  let outcomes: Array<CreateOutcome | null>;
  let modalOpen: ReturnType<typeof vi.fn>;
  let granted: string[];

  const make = async () => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'bank-1' } } } },
        { provide: BankingOverviewService, useValue: { getTransactions, getTransactionsByTransactionNumber: vi.fn().mockResolvedValue([]), getAccountName: vi.fn().mockResolvedValue('Main bank') } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } },
        { provide: PrivilegeService, useValue: { check: (k: string) => granted.includes(k) } },
        { provide: ModalService, useValue: { open: modalOpen } },
        { provide: CreateEntryService, useValue: { checkLedger: vi.fn() } },
      ],
    });
    const c = TestBed.createComponent(FileReconciliationComponent).componentInstance;
    c.accountId.set('bank-1');
    c.file1.set(parseGenericCsv(CSV));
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
    return c;
  };

  beforeEach(() => {
    ledgerRows = [ledger({ id: 'a' })];
    getTransactions = vi.fn(async () => ({ list: ledgerRows, count: ledgerRows.length, pageCount: 1 }));
    outcomes = [];
    granted = [VIEW, CUSTOMER, SUPPLIER];
    modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(outcomes.shift()) }));
  });

  it('a user with only a payment privilege gets the action column and a Record payment offer for money in', async () => {
    granted = [VIEW, CUSTOMER];
    const c = await make();
    expect(c.canCreateEntries).toBe(true);
    expect(c.result()!.unmatchedFile1).toHaveLength(1);
    expect(c.flow.view()[0].canPay).toBe(true);
    expect(c.flow.view()[0].canCreate).toBe(false);
  });

  it('the supplier privilege alone also opens the column; the customer privilege alone too', async () => {
    granted = [VIEW, SUPPLIER];
    expect((await make()).canCreateEntries).toBe(true);
    TestBed.resetTestingModule();
    granted = [VIEW, CUSTOMER];
    expect((await make()).canCreateEntries).toBe(true);
  });

  it('a supplier-only user is not offered a payment for money in', async () => {
    granted = [VIEW, SUPPLIER];
    const c = await make();
    expect(c.flow.view()[0].canPay).toBe(false);
  });

  it('without the view privilege or without any payment privilege nothing is offered', async () => {
    granted = [CUSTOMER, SUPPLIER];
    expect((await make()).canCreateEntries).toBe(false);
    TestBed.resetTestingModule();
    granted = [VIEW];
    expect((await make()).canCreateEntries).toBe(false);
  });

  it('opens the payment dialog with the loaded ledger range and the line', async () => {
    outcomes.push(null);
    const c = await make();
    await c.flow.createPayment(c.flow.view()[0]);
    const [component, cfg] = modalOpen.mock.calls[0];
    expect(component.name).toContain('PaymentEntryDialogComponent');
    expect(cfg.closeable).toBe(false);
    expect(cfg.data).toMatchObject({ accountId: 'bank-1', line: { amount: 100, direction: 'in', date: '2026-11-11' } });
    expect(cfg.data.loadedRange).toBeTruthy();
  });

  it('after a created payment the ledger is reloaded and matching re-runs, so the line moves to Matched', async () => {
    const c = await make();
    const calls = getTransactions.mock.calls.length;
    ledgerRows = [ledger({ id: 'a' }), payment];                      // the server now returns the new payment
    outcomes.push({ kind: 'created', id: 'pay-9', row: payment });
    await c.flow.createPayment(c.flow.view()[0]);
    expect(getTransactions.mock.calls.length).toBeGreaterThan(calls);
    expect(c.result()!.matched).toHaveLength(1);
    expect(c.result()!.unmatchedFile1).toHaveLength(0);
    expect(c.flow.createdCount()).toBe(1);
  });

  it('no answer: nothing is reloaded and the line shows an unknown result', async () => {
    const c = await make();
    const calls = getTransactions.mock.calls.length;
    outcomes.push({ kind: 'unknown', ctx });
    await c.flow.createPayment(c.flow.view()[0]);
    expect(getTransactions.mock.calls.length).toBe(calls);
    expect(c.flow.unknownCount()).toBe(1);
    expect(c.flow.view()[0].canPay).toBe(false);
  });
});
