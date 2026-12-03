import { ReconciliationTransaction } from '../../../services/banking-overview.types';
import { EntryDirection, EntryPrivileges, LockInfo } from '../../models/create-entry.types';
import { dateIssue, isInVatLock, outsideRange, roundTo, sanitizeReference } from '../../utils/create-entry-rules';
import {
  Allocation, OpenDocument, PAYMENT_LEDGER_LABEL, PaymentCheckType, PaymentDraft, PaymentError, PaymentKind, PaymentMethodChoice,
  PaymentWarning,
} from '../models/payment-entry.types';

// ────────────────────────────────────────────────────────────────────
// Pure rules for "Record payment" from a "Not in books" statement line (Phase 1B).
//
// Net amount formula (server: reconciliation.Repo.getRecords, the InvoicePayments / BillingPayments branches):
//
//   customer payment (statement CREDIT, ledger DEBIT):   ledger = tender * rate - bankCharge
//   supplier payment (statement DEBIT,  ledger CREDIT):  ledger = tender * rate
//
// so for a statement amount S the payment must be created with
//
//   customer:  tender = (S + bankCharge) / rate      (bankCharge only for a Card method; the bank kept it)
//   supplier:  tender =  S / rate
//
// and its lines must add up to exactly that tender (no unapplied rest). All amounts are rounded with the company's
// `afterDecimal`. Only methods whose rate is 1 are offered, so `tender == S + bankCharge` (customer) and `tender == S` (supplier).
// ────────────────────────────────────────────────────────────────────

/** Which payment kinds a statement line may become, by direction and privileges (UI gate only; the server checks nothing). */
export function kindsFor(direction: EntryDirection | null, privileges: Pick<EntryPrivileges, 'customerPayment' | 'supplierPayment'>): PaymentKind[] {
  const out: PaymentKind[] = [];
  if (direction !== 'out' && privileges.customerPayment) out.push('customer');
  if (direction !== 'in' && privileges.supplierPayment) out.push('supplier');
  return out;
}

/** Customer payments accept a bank charge only on a Card method (the server refuses it on any other). */
export const bankChargeAllowed = (kind: PaymentKind, methodType: string | null | undefined): boolean =>
  kind === 'customer' && methodType === 'Card';

/** What the payer hands over so that the ledger row equals the statement amount (see the formula above). */
export function grossAmount(kind: PaymentKind, statementAmount: number, bankCharge: number, rate: number, afterDecimal: number): number {
  const r = rate > 0 ? rate : 1;
  const net = kind === 'customer' ? statementAmount + (bankCharge || 0) : statementAmount;
  return roundTo(net / r, afterDecimal);
}

/** The amount the ledger will show for a payment (what `getReconcilationsRecords` computes). */
export function ledgerAmount(kind: PaymentKind, tender: number, rate: number, bankCharge: number, afterDecimal: number): number {
  const r = rate > 0 ? rate : 1;
  return roundTo(kind === 'customer' ? tender * r - (bankCharge || 0) : tender * r, afterDecimal);
}

/** True when the payment built from this draft shows up in the ledger with exactly the statement amount. */
export function netMatches(d: Pick<PaymentDraft, 'kind' | 'statementAmount' | 'bankCharge' | 'rate'>, afterDecimal: number): boolean {
  const tender = grossAmount(d.kind, d.statementAmount, d.bankCharge, d.rate, afterDecimal);
  return ledgerAmount(d.kind, tender, d.rate, d.bankCharge, afterDecimal) === roundTo(d.statementAmount, afterDecimal);
}

// ─── Payment methods ─────────────────────────────────────────────────

/** Methods the dialog offers: only those in the company currency (rate 1), so the formula above is exact. */
export const usableMethods = (methods: readonly PaymentMethodChoice[]): PaymentMethodChoice[] =>
  methods.filter(m => m.rate === 1);

// ─── Open documents and allocation ───────────────────────────────────

const num = (v: unknown): number => {
  if (v == null || v === '') return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const byDate = (a: OpenDocument, b: OpenDocument) => (a.date || '9999').localeCompare(b.date || '9999') || a.number.localeCompare(b.number);

/**
 * `accounts/customerInvoices/:customerId/:branchId` rows -> open invoices, oldest first. The list also holds the customer's
 * opening balance (no `invoiceId`): it is not an invoice and is left out. Outstanding = total - paidAmount + refunded.
 */
export function openInvoices(rows: readonly any[], afterDecimal: number): OpenDocument[] {
  return rows
    .filter(r => r?.invoiceId)
    .map(r => ({
      id: String(r.invoiceId),
      number: String(r.invoiceNumber ?? ''),
      date: String(r.invoiceDate ?? '').slice(0, 10),
      total: num(r.total),
      outstanding: roundTo(num(r.total) - num(r.paidAmount) + num(r.refunded), afterDecimal),
      branchId: String(r.branchId ?? ''),
    }))
    .filter(d => d.outstanding > 0)
    .sort(byDate);
}

/** `accounts/getSupplierBills/:supplierId/:branchId` rows -> open bills, oldest first (opening balance left out). */
export function openBills(rows: readonly any[], branchId: string, afterDecimal: number): OpenDocument[] {
  return rows
    .filter(r => r?.billingId)
    .map(r => ({
      id: String(r.billingId),
      number: String(r.billingNumber ?? ''),
      date: String(r.billingDate ?? '').slice(0, 10),
      total: num(r.total),
      outstanding: roundTo(num(r.total) - num(r.paidAmount), afterDecimal),
      branchId,
    }))
    .filter(d => d.outstanding > 0)
    .sort(byDate);
}

export const sumAllocations = (allocations: readonly Allocation[], afterDecimal: number): number =>
  roundTo(allocations.reduce((s, a) => s + (Number.isFinite(a.amount) ? a.amount : 0), 0), afterDecimal);

/** Fills the oldest documents first with `total`; whatever does not fit is left unallocated. */
export function autoAllocate(docs: readonly OpenDocument[], total: number, afterDecimal: number): Allocation[] {
  let left = roundTo(total, afterDecimal);
  const out: Allocation[] = [];
  for (const d of docs) {
    if (left <= 0) break;
    const take = roundTo(Math.min(left, d.outstanding), afterDecimal);
    if (take > 0) { out.push({ documentId: d.id, amount: take }); left = roundTo(left - take, afterDecimal); }
  }
  return out;
}

// ─── Validation ──────────────────────────────────────────────────────

export interface PaymentContext {
  period?: { from: string; to: string } | null;
  afterDecimal: number;
  documents: readonly OpenDocument[];
}

/** Everything that stops a draft from being sent. Empty = ready. */
export function validatePayment(d: PaymentDraft, c: PaymentContext): PaymentError[] {
  const errors: PaymentError[] = [];
  if (!(d.statementAmount > 0)) errors.push('NO_AMOUNT');
  const dateErr = dateIssue(d.date, { period: c.period });
  if (dateErr === 'NO_DATE') errors.push('NO_DATE');
  else if (dateErr === 'DATE_OUTSIDE_PERIOD') errors.push('DATE_OUTSIDE_PERIOD');
  if (!d.branchId) errors.push('NO_BRANCH');
  if (!d.partyId) errors.push('NO_PARTY');
  if (!d.paymentMethodId) errors.push('NO_METHOD');
  else if (d.rate !== 1) errors.push('METHOD_RATE');
  if (!sanitizeReference(d.reference)) errors.push('NO_REFERENCE');

  const charge = d.bankCharge || 0;
  if (!(charge >= 0) || !Number.isFinite(charge) || (charge > 0 && !bankChargeAllowed(d.kind, d.paymentMethodType))) errors.push('BANK_CHARGE_INVALID');

  const lines = d.allocations.filter(a => a.amount > 0);
  if (!lines.length) errors.push('NO_ALLOCATION');
  else {
    const byId = new Map(c.documents.map(x => [x.id, x]));
    if (lines.some(a => { const doc = byId.get(a.documentId); return !doc || roundTo(a.amount, c.afterDecimal) > doc.outstanding; })) errors.push('ALLOC_OVER');
    const gross = grossAmount(d.kind, d.statementAmount, charge, d.rate, c.afterDecimal);
    if (sumAllocations(lines, c.afterDecimal) !== gross) errors.push('ALLOC_MISMATCH');
  }
  return errors;
}

/** Warnings never block. A payment dated inside a VAT-closed period is allowed by the server; the user is told. */
export function paymentWarnings(date: string, lock: LockInfo | null | undefined, loadedRange?: { from: string; to: string } | null): PaymentWarning[] {
  const out: PaymentWarning[] = [];
  if (isInVatLock(date, lock)) out.push('VAT_PERIOD');
  if (outsideRange(date, loadedRange)) out.push('OUTSIDE_LOADED_RANGE');
  return out;
}

// ─── Payloads (the shapes `saveInvoicePayment` / `saveBillingPayment` read) ─

/** Noon, so a timezone shift can never move the payment to the neighbouring day (same convention as the expense entry). */
const noon = (date: string) => `${date} 12:00`;

const positive = (allocations: readonly Allocation[], afterDecimal: number): Allocation[] =>
  allocations.map(a => ({ documentId: a.documentId, amount: roundTo(a.amount, afterDecimal) })).filter(a => a.amount > 0);

/**
 * `accounts/saveInvoicePayment`. `paidAmount` is what the lines add up to (the server recomputes it); `tenderAmount` is
 * the gross; `createdAt` is "now" because the server refuses a payment whose `createdAt` is in the future. The status is
 * not sent: the server default is SUCCESS, the only status the ledger shows.
 */
export function buildCustomerPaymentPayload(d: PaymentDraft, documents: readonly OpenDocument[], afterDecimal: number, now: Date): Record<string, unknown> {
  const charge = bankChargeAllowed(d.kind, d.paymentMethodType) ? roundTo(d.bankCharge || 0, afterDecimal) : 0;
  const lines = positive(d.allocations, afterDecimal);
  const byId = new Map(documents.map(x => [x.id, x]));
  return {
    branchId: d.branchId,
    customerId: d.partyId,
    paymentMethodId: d.paymentMethodId,
    tenderAmount: grossAmount('customer', d.statementAmount, charge, d.rate, afterDecimal),
    rate: d.rate,
    bankCharge: charge,
    referenceNumber: sanitizeReference(d.reference),
    paidAmount: sumAllocations(lines, afterDecimal),
    paymentDate: noon(d.date),
    createdAt: now.toISOString(),
    lines: lines.map(l => ({ invoiceId: l.documentId, amount: l.amount, branchId: byId.get(l.documentId)?.branchId || d.branchId })),
  };
}

/** `accounts/saveBillingPayment`. The branch is always sent (a bill payment without one is not listed by the ledger). */
export function buildSupplierPaymentPayload(d: PaymentDraft, afterDecimal: number): Record<string, unknown> {
  const lines = positive(d.allocations, afterDecimal);
  return {
    supplierId: d.partyId,
    paymentMethodId: d.paymentMethodId,
    paymentDate: noon(d.date),
    tenderAmount: grossAmount('supplier', d.statementAmount, 0, d.rate, afterDecimal),
    rate: d.rate,
    branchId: d.branchId,
    referenceNumber: sanitizeReference(d.reference),
    attachment: [],
    lines: lines.map(l => ({ billingId: l.documentId, amount: l.amount })),
  };
}

// ─── Finding the ledger row ──────────────────────────────────────────

export const checkTypeOf = (kind: PaymentKind): PaymentCheckType => (kind === 'customer' ? 'customer-payment' : 'supplier-payment');

/**
 * The real ledger row of the payment we just created, found by the id the server returned: both ledger branches use the
 * payment's own id as the row id (`InvoicePayments.id` / `BillingPayments.id`).
 */
export function pickPaymentRow(kind: PaymentKind, createdId: string, rows: readonly ReconciliationTransaction[]): ReconciliationTransaction | null {
  if (!createdId) return null;
  return rows.find(r => r.reference === PAYMENT_LEDGER_LABEL[kind] && r.id === createdId) ?? null;
}
