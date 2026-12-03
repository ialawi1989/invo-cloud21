// ────────────────────────────────────────────────────────────────────
// Bank Rules: the data model. A rule SUGGESTS how a "Not in books" statement line could be recorded; it never creates anything.
// (Phase 3A: model, matcher, validation, store, import/export. No UI.)
// ────────────────────────────────────────────────────────────────────

import { MAX_PATTERN_LENGTH } from '../../pages/file-reconciliation/utils/reference-extraction-plan';

export type RuleMode = 'contains' | 'pattern';
/** Statement side scope: a statement Debit or a statement Credit. 'any' also matches a line whose side is unknown. */
export type RuleSide = 'any' | 'statement-debit' | 'statement-credit';
export type RuleEntryType = 'expense' | 'journal';

/** A condition on the line's REFERENCE (Phase 4B). Same two modes as the description condition; same words rule for 'contains'. */
export interface RuleRefCondition {
  mode: RuleMode;
  text: string;
}

export interface RuleMatch {
  mode: RuleMode;
  /**
   * The DESCRIPTION condition. contains: up to 5 words or phrases separated by | that must ALL appear (a literal | is written \|);
   * pattern: ONE regular expression source. Empty = no description condition (then a reference condition is required).
   */
  text: string;
  /** Phase 4B: the condition on the line's reference. Absent / null = none. Combines with the description condition by AND. */
  reference?: RuleRefCondition | null;
  side: RuleSide;
  /** Inclusive amount range in integer minor units (company decimals), either end optional. */
  minMinor: number | null;
  maxMinor: number | null;
}

export interface OffsetAccount { id: string; name: string; code?: string }

export interface RuleAction {
  type: RuleEntryType;
  offsetAccount: OffsetAccount;
  /** Fixed text, or null = keep the statement's own description. */
  description: string | null;
  /** Expense only. */
  vatTaxId: string | null;
}

export interface BankRule {
  /** Generated here. Never taken from an import. */
  id: string;
  name: string;
  enabled: boolean;
  match: RuleMatch;
  action: RuleAction;
  createdAt: string;
  updatedAt: string;
}

/** What is stored per company + employee + bank account. Order of `rules` = priority. */
export interface RulesEnvelope {
  v: 2;
  /** Bumped by every write: a different value than the one loaded means another tab wrote meanwhile. */
  rev: number;
  /** Decimals the minor units of the amount ranges were stored with. */
  dp: number;
  rules: BankRule[];
}

/** What the matcher reads of one statement line. */
export interface RuleSubject {
  description: string;
  /** The line's reference. Absent / null / empty: a rule with a reference condition does not match this line. */
  reference?: string | null;
  /** Size in integer minor units (never negative). */
  minor: number;
  /** The line's side as the statement names it; null when the file gives none. */
  side: 'credit' | 'debit' | null;
}

export const LIMITS = {
  MAX_RULES: 100,
  /** A 'contains' condition may hold at most this many words or phrases (all must appear). */
  MAX_WORDS: 5,
  NAME: 80,
  TEXT: MAX_PATTERN_LENGTH,
  DESCRIPTION: 200,
  ACCOUNT_ID: 64,
  ACCOUNT_NAME: 120,
  ACCOUNT_CODE: 40,
  VAT_ID: 64,
  /** An import file larger than this (bytes) is refused before it is parsed. */
  IMPORT_BYTES: 256 * 1024,
  /** A statement description is cut to this many characters before it is normalised (a bound on the work, not a limit users meet). */
  RAW_TEXT: 4000,
  /** Pattern mode tests only the first this-many characters of the NORMALISED text. */
  PATTERN_TEXT: 200,
  /** A pattern may have at most this many unbounded quantifiers (`*`, `+`, `{n,}`). */
  MAX_UNBOUNDED: 2,
  /** A rule whose single test takes longer than this is skipped for the rest of the run. */
  TEST_MS: 5,
  /** A run stops after this long and says it is incomplete. */
  RUN_MS: 150,
  MAX_MINOR: 1e15,
  MAX_DP: 6,
} as const;

export type RuleIssueCode =
  | 'NOT_OBJECT'
  | 'NAME_EMPTY' | 'NAME_TOO_LONG'
  | 'ENABLED_INVALID'
  | 'MATCH_MISSING' | 'MODE_INVALID' | 'TEXT_EMPTY' | 'TEXT_TOO_LONG' | 'TOO_MANY_WORDS' | 'REFERENCE_INVALID'
  | 'PATTERN_EMPTY' | 'PATTERN_TOO_LONG' | 'PATTERN_INVALID' | 'PATTERN_UNSAFE' | 'PATTERN_MATCHES_EMPTY' | 'PATTERN_TOO_MANY_QUANTIFIERS'
  | 'SIDE_INVALID' | 'MIN_INVALID' | 'MAX_INVALID' | 'RANGE_REVERSED'
  | 'ACTION_MISSING' | 'TYPE_INVALID'
  | 'OFFSET_MISSING' | 'OFFSET_ID_INVALID' | 'OFFSET_NAME_INVALID' | 'OFFSET_CODE_INVALID'
  | 'DESCRIPTION_INVALID' | 'DESCRIPTION_TOO_LONG'
  | 'VAT_INVALID' | 'VAT_ON_JOURNAL'
  | 'DUPLICATE';

export interface RuleIssue {
  code: RuleIssueCode;
  /** Where in the rule (for the future form), e.g. `match.text`. */
  field: string;
  severity: 'error' | 'warning';
}
