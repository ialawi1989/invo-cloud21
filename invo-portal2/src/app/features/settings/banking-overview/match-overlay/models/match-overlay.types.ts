import { CsvRow, MatchedBy, MatchedPair, ReconciliationResult } from '../../pages/file-reconciliation/utils/file-reconciliation-engine';

/**
 * The side of a line. A STATEMENT line is a Credit or a Debit of the bank; a LEDGER row is a Debit or a Credit of the books.
 * The sides mirror: a statement Credit pairs with a ledger Debit, and a statement Debit with a ledger Credit.
 */
export type Side = 'credit' | 'debit';

/** The ledger side that mirrors a statement side. */
export const ledgerSideFor = (statement: Side): Side => (statement === 'credit' ? 'debit' : 'credit');

/** One statement line, as the matching engine received it. `minor` is its size in integer minor units (never negative). */
export interface StatementLine {
  /** Stable across re-runs: a fingerprint of the line plus its occurrence number, so identical lines stay distinct. */
  key: string;
  /** The very object handed to the engine: the overlay recognises engine results by identity. */
  row: CsvRow;
  /** null: the file gives no Credit/Debit side (an unsigned single amount column). */
  side: Side | null;
  minor: number;
  /** `yyyy-MM-dd`, or null when unreadable. */
  dateIso: string | null;
  reference: string;
  description: string;
}

/** One ledger row. `key` is the ledger id. */
export interface LedgerLine {
  key: string;
  row: CsvRow;
  side: Side;
  minor: number;
  dateIso: string | null;
  reference: string;
  description: string;
  /** Already belongs to a reconciliation period: matching it by hand needs an explicit confirm, and Save never sends it. */
  taggedElsewhere: boolean;
}

export type GroupOrigin = 'engine' | 'manual' | 'fee' | 'suggestion';
export type GroupShape = '1:1' | '1:n' | 'n:1';

/** One match: 1:1, one statement line to several ledger rows (1:n) or several statement lines to one ledger row (n:1). Never n:n. */
export interface MatchGroup {
  id: string;
  origin: GroupOrigin;
  shape: GroupShape;
  statement: string[];
  ledger: string[];
  /** Totals in minor units. `difference` is statement total minus ledger total (0 = they agree). */
  statementTotal: number;
  ledgerTotal: number;
  difference: number;
  /** The sides of the group, named in the difference chip (statement side is null when the file gives none). */
  statementSide: Side | null;
  ledgerSide: Side;
  /** Fee groups only: what the bank kept, in minor units (0 for every other group). */
  fee: number;
  /** How the ENGINE matched it (engine groups only). */
  matchedBy: MatchedBy | null;
  /** An engine pair whose sides do not mirror (statement Credit with ledger Credit, or Debit with Debit). Flagged, not changed. */
  sideMismatch: boolean;
  taggedElsewhere: boolean;
  /** A statement line with no side took part: the user confirmed the side. */
  unsigned: boolean;
}

/** What a host hands over with each engine result. */
export interface OverlayInput {
  /** The state belongs to this file: another object means another statement, and the state starts empty. */
  scope: object;
  /** Dates are undecided: the overlay does nothing (the engine result passes through untouched). */
  idle: boolean;
  /** The company's decimals: the size of a minor unit. */
  afterDecimal: number;
  /** Amount+date window of the run in days: a bank-fee pair must lie within it. */
  dateWindow?: number;
  /** The run's amount tolerance in major units (what the user typed): suggested groups may differ by this much. 0/absent = exact. */
  amountTolerance?: number;
  statement: readonly StatementLine[];
  ledger: readonly LedgerLine[];
  /** Runs the engine again over a subset (same mapping, method, tolerance and window as the original run). */
  rerun: (statement: CsvRow[], ledger: CsvRow[]) => ReconciliationResult;
}

export interface OverlayInfo {
  idle: boolean;
  groups: MatchGroup[];
  manualGroups: number;
  /** Manual groups dropped because one of their rows is no longer loaded. */
  stale: number;
  /** Rows the user unmatched, kept out of auto-matching until a reset. */
  vetoed: number;
  /** Engine pairs whose sides do not mirror. */
  mismatched: number;
  /** Pairs found by the bank-fee pass. */
  feeGroups: number;
  /** Suggested groups the user dismissed (until "Reset manual changes"). */
  dismissed: number;
  /** The statement has lines with no side. */
  unsigned: boolean;
}

export type MatchRefusal =
  | 'NO_RESULT' | 'EMPTY' | 'MANY_TO_MANY' | 'UNKNOWN_ROW' | 'ALREADY_MATCHED' | 'ZERO_AMOUNT'
  | 'MIXED_STATEMENT_SIDES' | 'MIXED_LEDGER_SIDES' | 'SIDES_DO_NOT_MIRROR'
  | 'NEEDS_TAGGED_CONFIRM' | 'NEEDS_UNSIGNED_CONFIRM' | 'STALE';

export type MatchOutcome = { ok: true; group: MatchGroup } | { ok: false; reason: MatchRefusal };

export interface MatchRequest {
  statement: string[];
  ledger: string[];
  confirmTagged?: boolean;
  confirmUnsigned?: boolean;
}

/** A row the picker offers. */
export interface Candidate {
  key: string;
  dateIso: string | null;
  reference: string;
  description: string;
  minor: number;
  side: Side | null;
  taggedElsewhere: boolean;
  /** Whole days from the anchor's date; null when either date is unreadable. */
  days: number | null;
}

export type { CsvRow, MatchedPair, ReconciliationResult };
