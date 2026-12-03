import { describe, it, expect } from 'vitest';

import { ReconciliationTransaction } from '../../../services/banking-overview.types';
import { CheckContext } from '../../models/create-entry.types';
import { findByAttributes } from '../../utils/create-entry-rules';
import {
  autoAllocate, bankChargeAllowed, buildCustomerPaymentPayload, buildSupplierPaymentPayload, checkTypeOf, grossAmount, kindsFor, ledgerAmount,
  netMatches, openBills, openInvoices, paymentWarnings, pickPaymentRow, sumAllocations, usableMethods, validatePayment,
} from './payment-entry-rules';
import { OpenDocument, PaymentDraft, PaymentMethodChoice } from '../models/payment-entry.types';

const AD = 3;

const doc = (id: string, outstanding: number, date = '2026-10-01', branchId = 'br-1'): OpenDocument =>
  ({ id, number: id.toUpperCase(), date, total: outstanding + 10, outstanding, branchId });

const customerDraft = (over: Partial<PaymentDraft> = {}): PaymentDraft => ({
  kind: 'customer', date: '2026-11-10', branchId: 'br-1', bankAccountId: 'bank-1', partyId: 'c-1', paymentMethodId: 'pm-1',
  paymentMethodType: 'Card', rate: 1, statementAmount: 100, bankCharge: 2.5, reference: 'REF-1',
  allocations: [{ documentId: 'i1', amount: 60 }, { documentId: 'i2', amount: 42.5 }], ...over,
});
const supplierDraft = (over: Partial<PaymentDraft> = {}): PaymentDraft => ({
  kind: 'supplier', date: '2026-11-10', branchId: 'br-1', bankAccountId: 'bank-1', partyId: 's-1', paymentMethodId: 'pm-2',
  paymentMethodType: 'Bank', rate: 1, statementAmount: 80, bankCharge: 0, reference: 'REF-2',
  allocations: [{ documentId: 'b1', amount: 50 }, { documentId: 'b2', amount: 30 }], ...over,
});
const docsCustomer = [doc('i1', 60), doc('i2', 100)];
const docsSupplier = [doc('b1', 50), doc('b2', 90)];

const row = (over: Partial<ReconciliationTransaction>): ReconciliationTransaction => ({
  id: 'x', reference: 'Invoice Payment', referenceId: null, referenceNumber: '', transactionDetails: '', date: '2026-11-10',
  Debit: 0, Credit: 0, reconcile: false, ...over,
} as ReconciliationTransaction);

describe('kindsFor: direction and privileges decide what a line can become', () => {
  const both = { customerPayment: true, supplierPayment: true };
  it('money in -> customer payment only; money out -> supplier payment only; unknown -> both', () => {
    expect(kindsFor('in', both)).toEqual(['customer']);
    expect(kindsFor('out', both)).toEqual(['supplier']);
    expect(kindsFor(null, both)).toEqual(['customer', 'supplier']);
  });
  it('a missing privilege hides the kind; no privilege at all means nothing', () => {
    expect(kindsFor('in', { customerPayment: false, supplierPayment: true })).toEqual([]);
    expect(kindsFor('out', { customerPayment: true, supplierPayment: false })).toEqual([]);
    expect(kindsFor(null, { customerPayment: false, supplierPayment: true })).toEqual(['supplier']);
    expect(kindsFor('in', {})).toEqual([]);
  });
});

describe('net amount formula', () => {
  it('only a customer payment on a Card method may carry a bank charge', () => {
    expect(bankChargeAllowed('customer', 'Card')).toBe(true);
    expect(bankChargeAllowed('customer', 'Cash')).toBe(false);
    expect(bankChargeAllowed('customer', undefined)).toBe(false);
    expect(bankChargeAllowed('supplier', 'Card')).toBe(false);
  });

  it('customer: the payer hands over statement + bank charge; supplier: exactly the statement amount', () => {
    expect(grossAmount('customer', 100, 2.5, 1, AD)).toBe(102.5);
    expect(grossAmount('customer', 100, 0, 1, AD)).toBe(100);
    expect(grossAmount('supplier', 80, 0, 1, AD)).toBe(80);
    expect(grossAmount('supplier', 80, 9, 1, AD)).toBe(80);          // a charge never applies to a bill payment
  });

  it('rounds with the company decimals: 0.1 + 0.2 is 0.3, not 0.30000000000000004', () => {
    expect(grossAmount('customer', 0.1, 0.2, 1, 3)).toBe(0.3);
    expect(grossAmount('customer', 10.0004, 0, 1, 3)).toBe(10);
    expect(grossAmount('customer', 10.0006, 0, 1, 3)).toBe(10.001);
    expect(grossAmount('customer', 10.126, 0, 1, 2)).toBe(10.13);
  });

  it('another rate divides on the way in and multiplies on the way out; a zero or missing rate counts as 1', () => {
    expect(grossAmount('customer', 100, 0, 2, AD)).toBe(50);
    expect(grossAmount('supplier', 100, 0, 4, AD)).toBe(25);
    expect(ledgerAmount('customer', 50, 2, 0, AD)).toBe(100);
    expect(grossAmount('customer', 100, 0, 0, AD)).toBe(100);
    expect(ledgerAmount('customer', 100, 0, 0, AD)).toBe(100);
  });

  it('the ledger shows tender * rate - bank charge (customer) and tender * rate (supplier)', () => {
    expect(ledgerAmount('customer', 102.5, 1, 2.5, AD)).toBe(100);
    expect(ledgerAmount('customer', 100, 1, 0, AD)).toBe(100);
    expect(ledgerAmount('supplier', 80, 1, 0, AD)).toBe(80);
    expect(ledgerAmount('supplier', 80, 1, 5, AD)).toBe(80);         // a charge is never taken off a bill payment
    expect(ledgerAmount('customer', 0.3, 1, 0.1, 3)).toBe(0.2);      // 0.3 - 0.1 = 0.19999999999999998 without rounding
  });

  it('the payment built from a draft always lands in the ledger with the statement amount (rate 1)', () => {
    for (const charge of [0, 0.001, 1.5, 2.5, 7.125]) {
      expect(netMatches({ kind: 'customer', statementAmount: 100.125, bankCharge: charge, rate: 1 }, AD)).toBe(true);
    }
    expect(netMatches({ kind: 'supplier', statementAmount: 80, bankCharge: 0, rate: 1 }, AD)).toBe(true);
  });

  it('another rate is not exact (100 / 1.5 * 1.5 is 100.001): that is why only rate-1 methods are offered', () => {
    expect(netMatches({ kind: 'customer', statementAmount: 100, bankCharge: 0, rate: 1.5 }, AD)).toBe(false);
  });

  it('only methods in the company currency are offered', () => {
    const m = (id: string, rate: number): PaymentMethodChoice => ({ id, name: id, accountId: 'bank-1', rate });
    expect(usableMethods([m('a', 1), m('b', 3.76), m('c', 1)]).map(x => x.id)).toEqual(['a', 'c']);
    expect(usableMethods([m('b', 3.76)])).toEqual([]);
  });
});

describe('open documents', () => {
  it('invoices: outstanding = total - paid + refunded; paid-up ones and the opening balance are left out; oldest first', () => {
    const rows = [
      { invoiceId: 'i2', invoiceNumber: 'INV-2', invoiceDate: '2026-10-05T00:00:00.000Z', total: '100', paidAmount: 40, refunded: 0, branchId: 'br-1' },
      { invoiceId: 'i1', invoiceNumber: 'INV-1', invoiceDate: '2026-09-01T00:00:00.000Z', total: 50.5, paidAmount: 0.5, refunded: 10, branchId: 'br-1' },
      { invoiceId: 'i3', invoiceNumber: 'INV-3', invoiceDate: '2026-10-09', total: 30, paidAmount: 30, refunded: 0, branchId: 'br-1' },
      { invoiceNumber: 'Opening Balance', openingBalanceId: 'ob-1', total: 500, paidAmount: 0 },
    ];
    const out = openInvoices(rows, AD);
    expect(out.map(d => d.id)).toEqual(['i1', 'i2']);
    expect(out.map(d => d.outstanding)).toEqual([60, 60]);
    expect(out[0]).toMatchObject({ number: 'INV-1', date: '2026-09-01', total: 50.5, branchId: 'br-1' });
  });

  it('bills: outstanding = total - paid; the branch is the one asked for; the opening balance is left out', () => {
    const rows = [
      { billingId: 'b2', billingNumber: 'B-2', billingDate: '2026-10-05', total: 90, paidAmount: 0 },
      { billingId: 'b1', billingNumber: 'B-1', billingDate: '2026-09-05', total: '50', paidAmount: '20' },
      { billingNumber: 'Opening Balance', openingBalanceId: 'ob-1', total: 10, paidAmount: 0 },
    ];
    const out = openBills(rows, 'br-9', AD);
    expect(out.map(d => d.id)).toEqual(['b1', 'b2']);
    expect(out.map(d => d.outstanding)).toEqual([30, 90]);
    expect(out.every(d => d.branchId === 'br-9')).toBe(true);
  });

  it('bad or missing numbers count as 0 instead of breaking', () => {
    expect(openInvoices([{ invoiceId: 'x', total: 'abc', paidAmount: null }], AD)).toEqual([]);
    expect(openBills([], 'br-1', AD)).toEqual([]);
  });
});

describe('allocation', () => {
  it('fills the oldest documents first and leaves the rest unallocated', () => {
    const docs = [doc('a', 30), doc('b', 50), doc('c', 100)];
    expect(autoAllocate(docs, 60, AD)).toEqual([{ documentId: 'a', amount: 30 }, { documentId: 'b', amount: 30 }]);
    expect(autoAllocate(docs, 20, AD)).toEqual([{ documentId: 'a', amount: 20 }]);
    expect(autoAllocate(docs, 500, AD).map(a => a.amount)).toEqual([30, 50, 100]);
    expect(autoAllocate(docs, 0, AD)).toEqual([]);
    expect(autoAllocate([], 10, AD)).toEqual([]);
  });
  it('uses the company rounding', () => {
    expect(autoAllocate([doc('a', 0.2), doc('b', 1)], 0.3, 3)).toEqual([{ documentId: 'a', amount: 0.2 }, { documentId: 'b', amount: 0.1 }]);
  });
  it('sums with the company rounding', () => {
    expect(sumAllocations([{ documentId: 'a', amount: 0.1 }, { documentId: 'b', amount: 0.2 }], 3)).toBe(0.3);
    expect(sumAllocations([], 3)).toBe(0);
  });
});

describe('validatePayment', () => {
  const ctx = { period: { from: '2026-11-01', to: '2026-11-30' }, afterDecimal: AD, documents: docsCustomer };
  const supplierCtx = { ...ctx, documents: docsSupplier };

  it('a complete customer draft (card, charge 2.5, lines adding up to 102.5) has no errors', () => {
    expect(validatePayment(customerDraft(), ctx)).toEqual([]);
  });
  it('a complete supplier draft has no errors', () => {
    expect(validatePayment(supplierDraft(), supplierCtx)).toEqual([]);
  });

  it.each<[string, Partial<PaymentDraft>, string]>([
    ['no amount', { statementAmount: 0 }, 'NO_AMOUNT'],
    ['no date', { date: '' }, 'NO_DATE'],
    ['date before the period', { date: '2026-10-31' }, 'DATE_OUTSIDE_PERIOD'],
    ['date after the period', { date: '2026-12-01' }, 'DATE_OUTSIDE_PERIOD'],
    ['no branch', { branchId: '' }, 'NO_BRANCH'],
    ['no customer', { partyId: '' }, 'NO_PARTY'],
    ['no method', { paymentMethodId: '' }, 'NO_METHOD'],
    ['method in another currency', { rate: 3.76 }, 'METHOD_RATE'],
    ['no reference', { reference: '' }, 'NO_REFERENCE'],
    ['placeholder reference NONREF', { reference: 'NONREF' }, 'NO_REFERENCE'],
    ['placeholder reference NONE', { reference: ' none ' }, 'NO_REFERENCE'],
    ['negative bank charge', { bankCharge: -1 }, 'BANK_CHARGE_INVALID'],
    ['bank charge on a cash method', { paymentMethodType: 'Cash' }, 'BANK_CHARGE_INVALID'],
    ['no amount against any document', { allocations: [] }, 'NO_ALLOCATION'],
    ['only zero amounts', { allocations: [{ documentId: 'i1', amount: 0 }] }, 'NO_ALLOCATION'],
    ['more than outstanding on one invoice', { allocations: [{ documentId: 'i1', amount: 60.001 }, { documentId: 'i2', amount: 42.499 }] }, 'ALLOC_OVER'],
    ['a document that is not open any more', { allocations: [{ documentId: 'gone', amount: 102.5 }] }, 'ALLOC_OVER'],
    ['amounts that do not add up', { allocations: [{ documentId: 'i1', amount: 60 }, { documentId: 'i2', amount: 40 }] }, 'ALLOC_MISMATCH'],
  ])('%s -> %s', (_name, over, code) => {
    expect(validatePayment(customerDraft(over), ctx)).toContain(code);
  });

  it('a cash method with no charge needs the lines to add up to the statement amount exactly', () => {
    const cash = customerDraft({ paymentMethodType: 'Cash', bankCharge: 0, allocations: [{ documentId: 'i1', amount: 60 }, { documentId: 'i2', amount: 40 }] });
    expect(validatePayment(cash, ctx)).toEqual([]);
    expect(validatePayment({ ...cash, allocations: [{ documentId: 'i1', amount: 60 }, { documentId: 'i2', amount: 42.5 }] }, ctx)).toContain('ALLOC_MISMATCH');
  });

  it('exactly the outstanding amount is allowed', () => {
    const d = customerDraft({ paymentMethodType: 'Cash', bankCharge: 0, statementAmount: 60, allocations: [{ documentId: 'i1', amount: 60 }] });
    expect(validatePayment(d, ctx)).toEqual([]);
  });

  it('a supplier payment never accepts a bank charge', () => {
    expect(validatePayment(supplierDraft({ bankCharge: 1 }), supplierCtx)).toContain('BANK_CHARGE_INVALID');
  });

  it('without a period (the page) any date is allowed', () => {
    expect(validatePayment(customerDraft({ date: '2030-01-01' }), { ...ctx, period: null })).toEqual([]);
  });
});

describe('payload builders', () => {
  const now = new Date('2026-11-12T09:30:00.000Z');

  it('customer payment: the exact body, tender = statement + charge, lines per invoice', () => {
    expect(buildCustomerPaymentPayload(customerDraft(), docsCustomer, AD, now)).toEqual({
      branchId: 'br-1', customerId: 'c-1', paymentMethodId: 'pm-1', tenderAmount: 102.5, rate: 1, bankCharge: 2.5,
      referenceNumber: 'REF-1', paidAmount: 102.5, paymentDate: '2026-11-10 12:00', createdAt: '2026-11-12T09:30:00.000Z',
      lines: [{ invoiceId: 'i1', amount: 60, branchId: 'br-1' }, { invoiceId: 'i2', amount: 42.5, branchId: 'br-1' }],
    });
  });
  it('customer payment: the line takes its own invoice branch; zero lines are dropped; amounts are rounded', () => {
    const docs = [doc('i1', 60, '2026-10-01', 'br-7'), doc('i2', 100)];
    const p = buildCustomerPaymentPayload(customerDraft({ allocations: [{ documentId: 'i1', amount: 60.0004 }, { documentId: 'i2', amount: 0 }, { documentId: 'i2', amount: 42.4996 }] }), docs, AD, now) as any;
    expect(p.lines).toEqual([{ invoiceId: 'i1', amount: 60, branchId: 'br-7' }, { invoiceId: 'i2', amount: 42.5, branchId: 'br-1' }]);
    expect(p.paidAmount).toBe(102.5);
  });
  it('customer payment: a charge on a non-card method is never sent', () => {
    const p = buildCustomerPaymentPayload(customerDraft({ paymentMethodType: 'Cash', bankCharge: 5 }), docsCustomer, AD, now) as any;
    expect(p.bankCharge).toBe(0);
    expect(p.tenderAmount).toBe(100);
  });
  it('customer payment: no status is sent (the server default is SUCCESS) and no tender below the lines', () => {
    const p = buildCustomerPaymentPayload(customerDraft(), docsCustomer, AD, now) as any;
    expect('status' in p).toBe(false);
    expect(p.tenderAmount).toBeGreaterThanOrEqual(p.paidAmount);
  });
  it('customer payment: createdAt is the clock passed in (the server refuses a future one)', () => {
    const p = buildCustomerPaymentPayload(customerDraft(), docsCustomer, AD, new Date('2026-01-02T03:04:05.000Z')) as any;
    expect(p.createdAt).toBe('2026-01-02T03:04:05.000Z');
  });
  it('customer payment: a reference placeholder is sent as an empty string, never as NONREF', () => {
    expect((buildCustomerPaymentPayload(customerDraft({ reference: 'NONREF' }), docsCustomer, AD, now) as any).referenceNumber).toBe('');
    expect((buildCustomerPaymentPayload(customerDraft({ reference: '  R9  ' }), docsCustomer, AD, now) as any).referenceNumber).toBe('R9');
  });

  it('supplier payment: the exact body, tender = statement, branch always sent', () => {
    expect(buildSupplierPaymentPayload(supplierDraft(), AD)).toEqual({
      supplierId: 's-1', paymentMethodId: 'pm-2', paymentDate: '2026-11-10 12:00', tenderAmount: 80, rate: 1, branchId: 'br-1',
      referenceNumber: 'REF-2', attachment: [], lines: [{ billingId: 'b1', amount: 50 }, { billingId: 'b2', amount: 30 }],
    });
  });
  it('supplier payment: a reference placeholder is sent as an empty string, never as NONREF', () => {
    expect((buildSupplierPaymentPayload(supplierDraft({ reference: 'NONREF' }), AD) as any).referenceNumber).toBe('');
    expect((buildSupplierPaymentPayload(supplierDraft({ reference: ' R7 ' }), AD) as any).referenceNumber).toBe('R7');
  });
  it('supplier payment: a stray bank charge never changes the tender; zero lines are dropped', () => {
    const p = buildSupplierPaymentPayload(supplierDraft({ bankCharge: 9, allocations: [{ documentId: 'b1', amount: 80 }, { documentId: 'b2', amount: 0 }] }), AD) as any;
    expect(p.tenderAmount).toBe(80);
    expect(p.lines).toEqual([{ billingId: 'b1', amount: 80 }]);
    expect('bankCharge' in p).toBe(false);
  });
});

describe('finding the ledger row', () => {
  const rows = [
    row({ id: 'p-1', reference: 'Invoice Payment', Debit: 100 }),
    row({ id: 'p-2', reference: 'Billing Payment', Credit: 80 }),
    row({ id: 'e-1', reference: 'Expense', Credit: 5 }),
  ];
  it('by the id the server returned and the ledger label of the kind', () => {
    expect(pickPaymentRow('customer', 'p-1', rows)?.id).toBe('p-1');
    expect(pickPaymentRow('supplier', 'p-2', rows)?.id).toBe('p-2');
  });
  it('never a row of the other kind, a missing id, or an empty id', () => {
    expect(pickPaymentRow('customer', 'p-2', rows)).toBeNull();
    expect(pickPaymentRow('supplier', 'p-1', rows)).toBeNull();
    expect(pickPaymentRow('customer', 'nope', rows)).toBeNull();
    expect(pickPaymentRow('customer', '', rows)).toBeNull();
  });
  it('the check type of each kind', () => {
    expect(checkTypeOf('customer')).toBe('customer-payment');
    expect(checkTypeOf('supplier')).toBe('supplier-payment');
  });

  describe('"Check ledger" (existing look-up) now understands payments', () => {
    const cctx = (over: Partial<CheckContext>): CheckContext =>
      ({ type: 'customer-payment', accountId: 'bank-1', branchId: 'br-1', date: '2026-11-10', amount: 100, direction: 'in', reference: 'REF-1', ...over });
    const pay = [row({ id: 'p-1', reference: 'Invoice Payment', Debit: 100, referenceNumber: 'ref-1' }), row({ id: 'p-9', reference: 'Billing Payment', Credit: 100, referenceNumber: 'ref-1' })];
    it('a customer payment is found by kind, side, amount and reference', () => {
      expect(findByAttributes(cctx({}), pay, new Set(), AD).map(r => r.id)).toEqual(['p-1']);
    });
    it('a supplier payment is found on the credit side only', () => {
      expect(findByAttributes(cctx({ type: 'supplier-payment', direction: 'out' }), pay, new Set(), AD).map(r => r.id)).toEqual(['p-9']);
    });
    it('a row that was already on screen is never counted as the new payment', () => {
      expect(findByAttributes(cctx({}), pay, new Set(['p-1']), AD)).toEqual([]);
    });
    it('another amount or reference does not match', () => {
      expect(findByAttributes(cctx({ amount: 99 }), pay, new Set(), AD)).toEqual([]);
      expect(findByAttributes(cctx({ reference: 'other' }), pay, new Set(), AD)).toEqual([]);
    });
  });
});

describe('warnings never block', () => {
  it('a date inside a VAT-closed period only warns; a date outside the loaded range only warns', () => {
    const lock = { vatPaymentDate: '2026-10-31', openingBalanceDate: null };
    expect(paymentWarnings('2026-10-31', lock, null)).toEqual(['VAT_PERIOD']);
    expect(paymentWarnings('2026-11-01', lock, null)).toEqual([]);
    expect(paymentWarnings('2026-12-15', null, { from: '2026-11-01', to: '2026-11-30' })).toEqual(['OUTSIDE_LOADED_RANGE']);
    expect(paymentWarnings('2026-10-15', lock, { from: '2026-11-01', to: '2026-11-30' })).toEqual(['VAT_PERIOD', 'OUTSIDE_LOADED_RANGE']);
    expect(paymentWarnings('2026-11-10', null, null)).toEqual([]);
  });
  it('a VAT-closed date is not a validation error', () => {
    const lockedDraft = customerDraft({ date: '2026-11-10' });
    expect(validatePayment(lockedDraft, { period: null, afterDecimal: AD, documents: docsCustomer })).toEqual([]);
  });
});
