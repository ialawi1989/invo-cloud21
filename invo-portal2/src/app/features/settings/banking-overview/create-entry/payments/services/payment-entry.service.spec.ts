import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { ApiService } from '@core/http';
import { BankingOverviewService } from '../../../services/banking-overview.service';
import { ReconciliationTransaction } from '../../../services/banking-overview.types';
import { PaymentEntryService } from './payment-entry.service';
import { OpenDocument, PaymentDraft } from '../models/payment-entry.types';

type Req = { kind: 'get' | 'post'; url: string; body?: any };
type Handler = (req: Req) => any;

const AD = 3;
const NOW = new Date('2026-11-12T09:30:00.000Z');

const row = (over: Partial<ReconciliationTransaction>): ReconciliationTransaction => ({
  id: 'x', reference: 'Invoice Payment', referenceId: null, referenceNumber: '', transactionDetails: '', date: '2026-11-10',
  Debit: 0, Credit: 0, reconcile: false, ...over,
} as ReconciliationTransaction);

const docs: OpenDocument[] = [
  { id: 'i1', number: 'INV-1', date: '2026-10-01', total: 70, outstanding: 60, branchId: 'br-1' },
  { id: 'i2', number: 'INV-2', date: '2026-10-05', total: 110, outstanding: 100, branchId: 'br-1' },
];
const customer = (over: Partial<PaymentDraft> = {}): PaymentDraft => ({
  kind: 'customer', date: '2026-11-10', branchId: 'br-1', bankAccountId: 'bank-1', partyId: 'c-1', paymentMethodId: 'pm-1',
  paymentMethodType: 'Card', rate: 1, statementAmount: 100, bankCharge: 2.5, reference: 'REF-1',
  allocations: [{ documentId: 'i1', amount: 60 }, { documentId: 'i2', amount: 42.5 }], ...over,
});
const supplier = (over: Partial<PaymentDraft> = {}): PaymentDraft => ({
  kind: 'supplier', date: '2026-11-10', branchId: 'br-1', bankAccountId: 'bank-1', partyId: 's-1', paymentMethodId: 'pm-2',
  paymentMethodType: 'Bank', rate: 1, statementAmount: 80, bankCharge: 0, reference: 'REF-2',
  allocations: [{ documentId: 'b1', amount: 80 }], ...over,
});

describe('PaymentEntryService', () => {
  let calls: Req[];
  let handler: Handler;
  let banking: { getTransactions: ReturnType<typeof vi.fn> };
  let service: PaymentEntryService;

  const sent = (url: string) => calls.filter(c => c.url === url);

  beforeEach(() => {
    calls = [];
    handler = () => ({ success: true, data: {} });
    banking = { getTransactions: vi.fn().mockResolvedValue({ list: [], count: 0, pageCount: 1 }) };
    const api = {
      get: (url: string): Req => ({ kind: 'get', url }),
      post: (url: string, body?: any): Req => ({ kind: 'post', url, body }),
      request: vi.fn(async (req: Req) => { calls.push(req); return handler(req); }),
    };
    TestBed.configureTestingModule({
      providers: [{ provide: ApiService, useValue: api }, { provide: BankingOverviewService, useValue: banking }],
    });
    service = TestBed.inject(PaymentEntryService);
  });

  describe('payment methods that post to the bank account', () => {
    const wire = (mini: any[], details: Record<string, any>) => {
      handler = req => {
        if (req.url === 'accounts/getMiniPaymentMethodList') return { success: true, data: { list: mini } };
        const id = req.url.replace('accounts/getPaymentMethod/', '');
        if (id in details) return { success: true, data: details[id] };
        throw new Error('detail failed');
      };
    };

    it('keeps methods whose BRANCH account is the bank account, else whose default account is; drops the others', async () => {
      wire(
        [{ id: 'a', name: 'Card', type: 'Card', rate: 1 }, { id: 'b', name: 'Cash', type: 'Cash', rate: 1 }, { id: 'c', name: 'Other bank', type: 'Bank', rate: 1 }],
        {
          a: { accountId: 'other', branchesAccounts: [{ branchId: 'br-1', accountId: 'bank-1' }] },   // branch account wins
          b: { accountId: 'bank-1', branchesAccounts: [{ branchId: 'br-2', accountId: 'elsewhere' }] }, // default applies at br-1
          c: { accountId: 'bank-1', branchesAccounts: [{ branchId: 'br-1', accountId: 'other' }] },   // branch account says no
        },
      );
      const out = await service.resolveMethods('customer', 'br-1', 'bank-1');
      expect(out.map(m => m.id)).toEqual(['a', 'b']);
      expect(out[0]).toMatchObject({ name: 'Card', type: 'Card', accountId: 'bank-1', rate: 1 });
    });

    it('returns an empty list when nothing resolves to the account (the dialog then blocks)', async () => {
      wire([{ id: 'a', name: 'Card', rate: 1 }], { a: { accountId: 'other', branchesAccounts: null } });
      expect(await service.resolveMethods('customer', 'br-1', 'bank-1')).toEqual([]);
    });

    it('a method whose detail cannot be read is skipped, not fatal', async () => {
      wire([{ id: 'a', name: 'A', rate: 1 }, { id: 'b', name: 'B', rate: 1 }], { b: { accountId: 'bank-1' } });
      expect((await service.resolveMethods('customer', 'br-1', 'bank-1')).map(m => m.id)).toEqual(['b']);
    });

    it('reads the method rate, defaulting to 1 when it is missing or invalid', async () => {
      wire(
        [{ id: 'a', name: 'A', rate: 3.76 }, { id: 'b', name: 'B', rate: null }, { id: 'c', name: 'C', rate: 'x' }, { id: 'd', name: 'D', rate: 0 }],
        { a: { accountId: 'bank-1' }, b: { accountId: 'bank-1' }, c: { accountId: 'bank-1' }, d: { accountId: 'bank-1' } },
      );
      expect((await service.resolveMethods('customer', 'br-1', 'bank-1')).map(m => m.rate)).toEqual([3.76, 1, 1, 1]);
    });

    it('asks for bill-payment methods only for a supplier payment, always with the branch', async () => {
      wire([], {});
      await service.resolveMethods('supplier', 'br-1', 'bank-1');
      await service.resolveMethods('customer', 'br-1', 'bank-1');
      const [s, c] = sent('accounts/getMiniPaymentMethodList');
      expect(s.body).toEqual({ branchId: 'br-1', isBillPayment: true });
      expect(c.body).toEqual({ branchId: 'br-1' });
    });

    it('reads each method once (cached across calls)', async () => {
      wire([{ id: 'a', name: 'A', rate: 1 }], { a: { accountId: 'bank-1' } });
      await service.resolveMethods('customer', 'br-1', 'bank-1');
      await service.resolveMethods('customer', 'br-2', 'bank-1');
      expect(sent('accounts/getPaymentMethod/a')).toHaveLength(1);
    });
  });

  describe('lookups', () => {
    it('customers: the mini list, mapped to id and name', async () => {
      handler = () => ({ success: true, data: { list: [{ id: 'c1', name: 'Ali' }, { id: 'c2', name: null }] } });
      const r = await service.getCustomers({ page: 1, pageSize: 2, search: 'a' });
      expect(r.items).toEqual([{ id: 'c1', name: 'Ali' }, { id: 'c2', name: '' }]);
      expect(r.hasMore).toBe(true);
      expect(sent('accounts/getCustomerMiniList')[0].body).toEqual({ page: 1, limit: 2, searchTerm: 'a', sortBy: {} });
    });

    it('open invoices: the customerInvoices route with the customer and the branch', async () => {
      handler = () => ({ success: true, data: [{ invoiceId: 'i1', invoiceNumber: 'INV-1', invoiceDate: '2026-10-01', total: 70, paidAmount: 10, refunded: 0, branchId: 'br-1' }] });
      const out = await service.getOpenDocuments('customer', 'c-1', 'br-1', AD);
      expect(calls[0]).toMatchObject({ kind: 'get', url: 'accounts/customerInvoices/c-1/br-1' });
      expect(out).toEqual([{ id: 'i1', number: 'INV-1', date: '2026-10-01', total: 70, outstanding: 60, branchId: 'br-1' }]);
    });

    it('open bills: the getSupplierBills route with the supplier and the branch (a branch is always sent)', async () => {
      handler = () => ({ success: true, data: [{ billingId: 'b1', billingNumber: 'B-1', billingDate: '2026-10-01', total: 90, paidAmount: 10 }] });
      const out = await service.getOpenDocuments('supplier', 's-1', 'br-1', AD);
      expect(calls[0]).toMatchObject({ kind: 'get', url: 'accounts/getSupplierBills/s-1/br-1' });
      expect(out[0]).toMatchObject({ id: 'b1', outstanding: 80, branchId: 'br-1' });
    });

    it('a non-array answer is an empty list', async () => {
      handler = () => ({ success: true, data: null });
      expect(await service.getOpenDocuments('customer', 'c-1', 'br-1', AD)).toEqual([]);
    });
  });

  describe('create: customer payment', () => {
    it('posts the exact body to saveInvoicePayment, then re-queries the ledger day and returns the REAL row found by the returned id', async () => {
      const real = row({ id: 'pay-9', reference: 'Invoice Payment', Debit: 100, referenceNumber: 'REF-1' });
      handler = req => (req.url === 'accounts/saveInvoicePayment' ? { success: true, data: { id: 'pay-9', invoiceIds: ['i1', 'i2'] } } : { success: true, data: {} });
      banking.getTransactions.mockResolvedValue({ list: [row({ id: 'other' }), real], count: 2, pageCount: 1 });

      const out = await service.create(customer(), docs, AD, NOW);

      expect(out).toEqual({ kind: 'created', id: 'pay-9', row: real });
      const post = sent('accounts/saveInvoicePayment')[0].body;
      expect(post).toMatchObject({
        branchId: 'br-1', customerId: 'c-1', paymentMethodId: 'pm-1', tenderAmount: 102.5, rate: 1, bankCharge: 2.5, paidAmount: 102.5,
        referenceNumber: 'REF-1', paymentDate: '2026-11-10 12:00', createdAt: '2026-11-12T09:30:00.000Z',
      });
      expect(post.lines).toEqual([{ invoiceId: 'i1', amount: 60, branchId: 'br-1' }, { invoiceId: 'i2', amount: 42.5, branchId: 'br-1' }]);
      expect(banking.getTransactions).toHaveBeenCalledWith({
        accountId: 'bank-1', branchId: 'br-1', fromDate: '2026-11-10', toDate: '2026-11-10', reconcile: false, sortDirection: 'ASC', page: 1, limit: 5000,
      });
    });

    it('never calls the supplier route', async () => {
      handler = () => ({ success: true, data: { id: 'p1' } });
      await service.create(customer(), docs, AD, NOW);
      expect(sent('accounts/saveBillingPayment')).toHaveLength(0);
    });

    it('the server refuses (success false, e.g. over the outstanding): failed with the server message, nothing is looked up', async () => {
      handler = () => ({ success: false, msg: 'Invalid  Payment Amount  for INV-1' });
      const out = await service.create(customer(), docs, AD, NOW);
      expect(out).toEqual({ kind: 'failed', message: 'Invalid  Payment Amount  for INV-1' });
      expect(banking.getTransactions).not.toHaveBeenCalled();
    });

    it('a 4xx / 500 answer is a failure carrying the server message (the form stays open for a retry)', async () => {
      handler = () => { throw new HttpErrorResponse({ status: 500, error: { success: false, msg: 'Bank Charge Cannot be Applied on Cash Payments' } }); };
      expect(await service.create(customer(), docs, AD, NOW)).toEqual({ kind: 'failed', message: 'Bank Charge Cannot be Applied on Cash Payments' });
      expect(banking.getTransactions).not.toHaveBeenCalled();
    });

    it.each([0, 408, 502, 503, 504])('status %i has no usable answer: unknown, with what to check', async status => {
      handler = () => { throw new HttpErrorResponse({ status, error: null }); };
      const out = await service.create(customer(), docs, AD, NOW);
      expect(out).toEqual({
        kind: 'unknown',
        ctx: { type: 'customer-payment', accountId: 'bank-1', branchId: 'br-1', date: '2026-11-10', amount: 100, direction: 'in', reference: 'REF-1' },
      });
      expect(banking.getTransactions).not.toHaveBeenCalled();
    });

    it('"saved" without an id is unknown, not created', async () => {
      handler = () => ({ success: true, data: {} });
      expect((await service.create(customer(), docs, AD, NOW)).kind).toBe('unknown');
    });

    it('saved, but the ledger does not show it: not-found, keeping the returned id so it is never created again', async () => {
      handler = () => ({ success: true, data: { id: 'pay-9' } });
      banking.getTransactions.mockResolvedValue({ list: [row({ id: 'other' })], count: 1, pageCount: 1 });
      const out = await service.create(customer(), docs, AD, NOW);
      expect(out).toMatchObject({ kind: 'not-found', id: 'pay-9' });
    });

    it('saved, but the ledger look-up itself fails: not-found with the id (never failed, never created twice)', async () => {
      handler = () => ({ success: true, data: { id: 'pay-9' } });
      banking.getTransactions.mockRejectedValue(new Error('network'));
      expect(await service.create(customer(), docs, AD, NOW)).toMatchObject({ kind: 'not-found', id: 'pay-9' });
    });

    it('a ledger row of the right id but the wrong kind is not accepted', async () => {
      handler = () => ({ success: true, data: { id: 'pay-9' } });
      banking.getTransactions.mockResolvedValue({ list: [row({ id: 'pay-9', reference: 'Billing Payment', Credit: 100 })], count: 1, pageCount: 1 });
      expect((await service.create(customer(), docs, AD, NOW)).kind).toBe('not-found');
    });

    it('a reference placeholder is not part of the check context', async () => {
      handler = () => { throw new HttpErrorResponse({ status: 503, error: null }); };
      const out = await service.create(customer({ reference: 'NONREF' }), docs, AD, NOW);
      expect((out as any).ctx.reference).toBe('');
    });
  });

  describe('create: supplier payment', () => {
    it('posts the exact body to saveBillingPayment and returns the real row found by the returned id', async () => {
      const real = row({ id: 'bp-4', reference: 'Billing Payment', Credit: 80, referenceNumber: 'REF-2' });
      handler = req => (req.url === 'accounts/saveBillingPayment' ? { success: true, data: { id: 'bp-4' } } : { success: true, data: {} });
      banking.getTransactions.mockResolvedValue({ list: [real], count: 1, pageCount: 1 });

      const out = await service.create(supplier(), [], AD, NOW);

      expect(out).toEqual({ kind: 'created', id: 'bp-4', row: real });
      expect(sent('accounts/saveBillingPayment')[0].body).toEqual({
        supplierId: 's-1', paymentMethodId: 'pm-2', paymentDate: '2026-11-10 12:00', tenderAmount: 80, rate: 1, branchId: 'br-1',
        referenceNumber: 'REF-2', attachment: [], lines: [{ billingId: 'b1', amount: 80 }],
      });
      expect(sent('accounts/saveInvoicePayment')).toHaveLength(0);
    });

    it('the server refuses (e.g. a line over the bill balance): failed with its message', async () => {
      handler = () => { throw new HttpErrorResponse({ status: 500, error: { msg: 'Invalid  Payment Amount for B-1 (balance : 50) ' } }); };
      expect(await service.create(supplier(), [], AD, NOW)).toEqual({ kind: 'failed', message: 'Invalid  Payment Amount for B-1 (balance : 50) ' });
    });

    it('no answer: unknown on the CREDIT side', async () => {
      handler = () => { throw new HttpErrorResponse({ status: 504, error: null }); };
      const out = await service.create(supplier(), [], AD, NOW);
      expect(out).toMatchObject({ kind: 'unknown', ctx: { type: 'supplier-payment', direction: 'out', amount: 80 } });
    });
  });
});
