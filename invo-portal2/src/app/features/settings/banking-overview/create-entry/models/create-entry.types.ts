import { ReconciliationTransaction } from '../../services/banking-overview.types';

/** What a "Not in books" statement line can become. */
export type EntryType = 'expense' | 'journal';

/**
 * Direction from the BANK ACCOUNT's point of view:
 * `in` = money into the account (statement credit, ledger Debit), `out` = money out (statement debit, ledger Credit).
 */
export type EntryDirection = 'in' | 'out';

/** One statement line, normalised from either the modal's rows or the page's raw file rows. */
export interface StatementLine {
  /** Content key (date | signed amount | reference | description). Identical lines share a key. */
  key: string;
  /** `yyyy-MM-dd`, or '' when the file's date could not be read or could mean two days. */
  date: string;
  /** Both readings (day-first first) when the text cannot tell day from month; the user must choose. */
  dateChoices?: string[];
  /** Always positive. */
  amount: number;
  /** null when the file only has unsigned amounts: the user must choose. */
  direction: EntryDirection | null;
  reference: string;
  description: string;
}

/** Add-privileges the signed-in user has, per entry type (UI gate only: the server does not check). */
export interface EntryPrivileges {
  expense: boolean;
  journal: boolean;
  /** Phase 1B: record a customer payment on an invoice / a supplier payment on a bill. Optional so existing callers stay valid. */
  customerPayment?: boolean;
  supplierPayment?: boolean;
}

/** `company/transactionsDate` payload (only the two dates we read). */
export interface LockInfo {
  openingBalanceDate?: string | null;
  vatPaymentDate?: string | null;
}

export interface BranchOption { id: string; name: string }

export interface AccountOption {
  id: string;
  name: string;
  type?: string;
  parentType?: string;
  code?: string;
}

/** A payment method that resolves to the bank account at the chosen branch. */
export interface PaymentMethodOption {
  id: string;
  name: string;
  type?: string;
  accountId: string;
}

/** Simple (non-group) tax only. */
export interface TaxOption {
  id: string;
  name: string;
  taxPercentage: number;
}

export interface SupplierOption { id: string; name: string }

/** Everything the dialog collects before it builds a payload. */
export interface EntryDraft {
  type: EntryType;
  direction: EntryDirection | null;
  /** `yyyy-MM-dd` */
  date: string;
  amount: number;
  branchId: string;
  bankAccountId: string;
  offsetAccountId: string;
  paymentMethodId: string;
  reference: string;
  note: string;
  tax: TaxOption | null;
  supplierId: string | null;
  expenseNumber: string;
}

/** Why a draft cannot be submitted (i18n key suffix under CREATE_ENTRY.ERR). */
export type DraftError =
  | 'NO_AMOUNT' | 'NO_DIRECTION' | 'TYPE_NOT_ALLOWED' | 'NO_DATE' | 'DATE_AMBIGUOUS' | 'DATE_OUTSIDE_PERIOD' | 'DATE_BEFORE_LOCK'
  | 'NO_BRANCH' | 'NO_OFFSET' | 'OFFSET_IS_BANK' | 'TRANSFER_ACK' | 'NO_METHOD' | 'NO_REFERENCE' | 'TAX_TOTAL_MISMATCH';

/** Warnings never block; the dialog shows them. */
export type DraftWarning = 'VAT_PERIOD' | 'OUTSIDE_LOADED_RANGE';

/** What to look for in the ledger to find (or rule out) an entry that was sent. */
export interface CheckContext {
  type: EntryType | 'customer-payment' | 'supplier-payment';
  accountId: string;
  branchId: string;
  date: string;
  amount: number;
  direction: EntryDirection;
  reference: string;
}

/** The result of one create attempt. The three non-`created` states are never conflated. */
export type CreateOutcome =
  /** The server answered with an error. Nothing was written. Retry is allowed. */
  | { kind: 'failed'; message: string }
  /** Created, and the real ledger row was found. */
  | { kind: 'created'; id: string; row: ReconciliationTransaction }
  /** The server confirmed (we hold the id) but the ledger re-query did not return the row. */
  | { kind: 'not-found'; id: string; ctx: CheckContext }
  /** No usable server answer (network / timeout): the entry may or may not exist. */
  | { kind: 'unknown'; ctx: CheckContext };

/** Per statement line, once something was sent. `failed` is never stored: it leaves the line actionable. */
export type LineState =
  | { kind: 'created'; id: string; rowId: string }
  | { kind: 'not-found'; id: string; ctx: CheckContext }
  | { kind: 'unknown'; ctx: CheckContext };

/**
 * What a saved rule (Bank Rules) suggests for a line. It only PREFILLS the dialog: the user still confirms, and every check the
 * dialog makes (privileges, ledger lock, confirmation, uncertain outcomes) is unchanged.
 */
export interface CreateEntryPrefill {
  type: EntryType;
  /** Looked up by id in the expense accounts (Expense) or the chart (Journal); never found by name. */
  offsetAccountId: string;
  /** The saved account's name: only used to say which account was not found. */
  offsetAccountName: string;
  /** Fixed text for the entry's description; null keeps the statement's own description. */
  description: string | null;
  /** Expense only; simple taxes, looked up by id. */
  vatTaxId: string | null;
  ruleName: string;
}

/** Data handed to the single-entry dialog. */
export interface CreateEntryDialogData {
  line: StatementLine;
  accountId: string;
  accountName?: string;
  privileges: EntryPrivileges;
  /** Modal: the form's period. The date picker is restricted to it. */
  period?: { from: string; to: string } | null;
  /** Page: the loaded ledger range. Any date is allowed, but outside it the re-run cannot show the line. */
  loadedRange?: { from: string; to: string } | null;
  /** Ledger ids already on screen: a "Check ledger" lookup never counts them as the new entry. */
  knownIds: ReadonlySet<string>;
  /** Pre-picked account (e.g. from the bulk screen). */
  offsetAccountId?: string | null;
  branchId?: string | null;
  /** A saved rule's suggestion, applied once after the dialog has loaded its lists. */
  prefill?: CreateEntryPrefill | null;
}

/** Data handed to the bulk dialog. */
export interface CreateEntryBulkData {
  lines: StatementLine[];
  accountId: string;
  accountName?: string;
  privileges: EntryPrivileges;
  period?: { from: string; to: string } | null;
  loadedRange?: { from: string; to: string } | null;
  knownIds: ReadonlySet<string>;
  /** Called once per created line, as soon as it is created, so partial progress is never lost. */
  onLineResult: (line: StatementLine, outcome: CreateOutcome) => void;
  /** A saved rule's suggestion for ALL the lines (type and offset account only), applied once after the lists are loaded. */
  prefill?: CreateEntryPrefill | null;
}
