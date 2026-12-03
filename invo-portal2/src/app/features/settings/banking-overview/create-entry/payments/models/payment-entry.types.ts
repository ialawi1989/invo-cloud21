import { PaymentMethodOption } from '../../models/create-entry.types';

/**
 * Which payment a statement line becomes:
 *  - `customer` = money IN (statement credit, ledger Debit)  -> an invoice payment (`accounts/saveInvoicePayment`);
 *  - `supplier` = money OUT (statement debit, ledger Credit) -> a bill payment (`accounts/saveBillingPayment`).
 */
export type PaymentKind = 'customer' | 'supplier';

/** The `reference` text the ledger shows for each kind (`getReconcilationsRecords`). */
export const PAYMENT_LEDGER_LABEL: Readonly<Record<PaymentKind, string>> = {
  customer: 'Invoice Payment',
  supplier: 'Billing Payment',
};

/** The `CheckContext.type` value of each kind (used by "Check ledger"). */
export type PaymentCheckType = 'customer-payment' | 'supplier-payment';

/** A payment method that posts to the bank account at the chosen branch, with what the payment forms need. */
export interface PaymentMethodChoice extends PaymentMethodOption {
  /** The method's own exchange rate (1 for a method in the company currency). */
  rate: number;
}

export interface PartyOption { id: string; name: string }

/** An open invoice (customer) or bill (supplier) the payment can settle. */
export interface OpenDocument {
  id: string;
  number: string;
  /** `yyyy-MM-dd` or '' */
  date: string;
  total: number;
  /** What is still to pay. */
  outstanding: number;
  branchId: string;
}

/** The amount typed against one open document. */
export interface Allocation { documentId: string; amount: number }

/** Everything the dialog collects before it builds a payload. */
export interface PaymentDraft {
  kind: PaymentKind;
  /** `yyyy-MM-dd` */
  date: string;
  branchId: string;
  bankAccountId: string;
  partyId: string;
  paymentMethodId: string;
  /** The method's type (`Card` allows a bank charge). */
  paymentMethodType: string;
  rate: number;
  /** The statement line's amount (always positive): what reaches the bank account. */
  statementAmount: number;
  /** Customer + Card only: what the bank kept. 0 otherwise. */
  bankCharge: number;
  reference: string;
  allocations: Allocation[];
}

/** Why a draft cannot be submitted (i18n key suffix under CREATE_ENTRY.PAY.ERR). */
export type PaymentError =
  | 'NO_AMOUNT' | 'NO_KIND' | 'NO_DATE' | 'DATE_OUTSIDE_PERIOD' | 'NO_BRANCH' | 'NO_PARTY' | 'NO_METHOD' | 'METHOD_RATE'
  | 'NO_REFERENCE' | 'BANK_CHARGE_INVALID' | 'NO_ALLOCATION' | 'ALLOC_OVER' | 'ALLOC_MISMATCH';

export type PaymentWarning = 'VAT_PERIOD' | 'OUTSIDE_LOADED_RANGE';
