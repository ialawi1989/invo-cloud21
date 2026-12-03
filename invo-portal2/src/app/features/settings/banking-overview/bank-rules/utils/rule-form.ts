import Decimal from 'decimal.js';

import type { AccountOption, TaxOption } from '../../create-entry/models/create-entry.types';
import { fromMinor, toMinor } from '../../match-overlay/utils/match-overlay.money';
import { normaliseText } from './bank-rules.normalise';
import { BankRule, LIMITS, RuleEntryType, RuleIssue, RuleIssueCode, RuleMode, RuleSide } from '../models/bank-rules.types';
import { sanitiseRule } from './bank-rules.validate';

/** What the rule editor holds while the user types (everything as the user sees it). */
export interface RuleFormModel {
  name: string;
  mode: RuleMode;
  text: string;
  /** Phase 4B: the reference condition as typed (blank = none) and its mode. */
  refMode: RuleMode;
  refText: string;
  side: RuleSide;
  /** Amount range as typed, in MAJOR units (blank = open). */
  minText: string;
  maxText: string;
  type: RuleEntryType;
  offset: AccountOption | null;
  description: string;
  vat: TaxOption | null;
  enabled: boolean;
}

export const emptyForm = (): RuleFormModel => ({
  name: '', mode: 'contains', text: '', refMode: 'contains', refText: '', side: 'any', minText: '', maxText: '', type: 'expense', offset: null, description: '', vat: null, enabled: true,
});

/** Minor units as the text a person would type (major units, the company's decimals). */
export function minorToText(minor: number | null, dp: number): string {
  return minor === null ? '' : new Decimal(fromMinor(minor, dp)).toFixed(dp);
}

export type MinorParse = { ok: true; minor: number | null } | { ok: false };

const NUMBER = /^\d+(?:\.\d+)?$/;

/**
 * Major units typed by the user to integer minor units. Blank = open end. Arabic-Indic digits and a decimal comma are accepted;
 * anything else that is not a plain non-negative number is refused (never silently read as 0). Extra decimals round half up.
 */
export function majorToMinor(text: string, dp: number): MinorParse {
  const t = normaliseText(text).replace(',', '.');
  if (!t) return { ok: true, minor: null };
  if (!NUMBER.test(t)) return { ok: false };
  return { ok: true, minor: toMinor(t, dp) };
}

export function formFromRule(rule: BankRule, dp: number, accounts: readonly AccountOption[], taxes: readonly TaxOption[]): RuleFormModel {
  const o = rule.action.offsetAccount;
  return {
    name: rule.name,
    mode: rule.match.mode,
    text: rule.match.text,
    refMode: rule.match.reference?.mode ?? 'contains',
    refText: rule.match.reference?.text ?? '',
    side: rule.match.side,
    minText: minorToText(rule.match.minMinor, dp),
    maxText: minorToText(rule.match.maxMinor, dp),
    type: rule.action.type,
    offset: accounts.find(a => a.id === o.id) ?? { id: o.id, name: o.name, code: o.code },
    description: rule.action.description ?? '',
    vat: rule.action.vatTaxId ? taxes.find(t => t.id === rule.action.vatTaxId) ?? { id: rule.action.vatTaxId, name: rule.action.vatTaxId, taxPercentage: 0 } : null,
    enabled: rule.enabled,
  };
}

export interface FormConversion {
  /** Untrusted-shaped input for the 3A validator / store (null when a typed amount is not a number). */
  input: Record<string, unknown>;
  /** Problems found while converting, before the validator runs. */
  issues: RuleIssue[];
}

/** The form as the plain object the 3A validator reads. Amounts become integer minor units here. */
export function formToInput(f: RuleFormModel, dp: number): FormConversion {
  const issues: RuleIssue[] = [];
  const min = majorToMinor(f.minText, dp);
  const max = majorToMinor(f.maxText, dp);
  if (!min.ok) issues.push({ code: 'MIN_INVALID', field: 'match.minMinor', severity: 'error' });
  if (!max.ok) issues.push({ code: 'MAX_INVALID', field: 'match.maxMinor', severity: 'error' });
  const input = {
    name: f.name,
    enabled: f.enabled,
    match: { mode: f.mode, text: f.text, ...(f.refText.trim() ? { reference: { mode: f.refMode, text: f.refText } } : {}), side: f.side, minMinor: min.ok ? min.minor : null, maxMinor: max.ok ? max.minor : null },
    action: {
      type: f.type,
      offsetAccount: f.offset ? { id: f.offset.id, name: f.offset.name, ...(f.offset.code ? { code: f.offset.code } : {}) } : undefined,
      description: f.description.trim() ? f.description : null,
      vatTaxId: f.type === 'expense' && f.vat ? f.vat.id : null,
    },
  };
  return { input, issues };
}

export interface FormCheck {
  /** The validated rule (null while there are errors). */
  rule: BankRule | null;
  /** The input to hand to the store (same data the check used). */
  input: Record<string, unknown>;
  errors: RuleIssue[];
}

/** Checks a form with the 3A validator. `now` and `newId` only matter for the throw-away rule used by the preview. */
export function checkForm(f: RuleFormModel, dp: number, now = new Date(0).toISOString(), newId = () => 'draft'): FormCheck {
  const { input, issues } = formToInput(f, dp);
  const res = sanitiseRule(input, { mode: 'new', now, newId });
  const errors = [...issues, ...res.issues.filter(i => i.severity === 'error' && !issues.some(x => x.field === i.field && x.code === i.code))];
  return { rule: errors.length ? null : res.rule, input, errors };
}

/** Which form control an issue belongs to. */
export type FormField = 'name' | 'text' | 'reference' | 'side' | 'min' | 'max' | 'type' | 'offset' | 'description' | 'vat' | 'form';

export function fieldOf(issue: RuleIssue): FormField {
  const f = issue.field;
  if (f === 'name') return 'name';
  if (f === 'match.text' || f === 'match.mode') return 'text';
  if (f === 'match.reference' || f.startsWith('match.reference.')) return 'reference';
  if (f === 'match.side') return 'side';
  if (f === 'match.minMinor') return 'min';
  if (f === 'match.maxMinor' || f === 'match') return 'max';
  if (f === 'action.type') return 'type';
  if (f.startsWith('action.offsetAccount') || f === 'action') return 'offset';
  if (f === 'action.description') return 'description';
  if (f === 'action.vatTaxId') return 'vat';
  return 'form';
}

/** i18n key of an issue's message. */
export const issueKey = (code: RuleIssueCode): string => `BANKING_OVERVIEW.BANK_RULES.ERR.${code}`;

// ─── Re-linking an account that is no longer in the company's chart ───────────────────────

/**
 * A SUGGESTION for the account a rule should point to now: the account with the same code, else the same (normalised) name. Never
 * applied by itself: the user must confirm. Null when nothing fits or the match is ambiguous.
 */
export function suggestAccount(rule: BankRule, accounts: readonly AccountOption[]): AccountOption | null {
  const o = rule.action.offsetAccount;
  const one = (list: AccountOption[]) => (list.length === 1 ? list[0] : null);
  if (o.code) {
    const byCode = one(accounts.filter(a => a.code && normaliseText(a.code) === normaliseText(o.code!)));
    if (byCode) return byCode;
  }
  const name = normaliseText(o.name);
  return name ? one(accounts.filter(a => normaliseText(a.name) === name)) : null;
}

/** The account lists a rule's offset account is looked up in: expense accounts for an Expense, the whole chart for a Journal. */
export function listFor(type: RuleEntryType, expense: readonly AccountOption[], journal: readonly AccountOption[]): readonly AccountOption[] {
  return type === 'expense' ? expense : journal;
}

/** The file name of an export: bank-rules-<account>-<yyyy-MM-dd>.json with every character a file system rejects removed. */
export function rulesFileName(accountName: string, now: Date): string {
  const raw = accountName || 'account';
  // eslint-disable-next-line no-control-regex
  const label = raw.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, '-').replace(/-{2,}/g, '-').replace(/^[-.\s]+|[-.\s]+$/g, '').slice(0, 60) || 'account';
  const p = (n: number) => String(n).padStart(2, '0');
  return `bank-rules-${label}-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.json`;
}

export const MAX_RULES = LIMITS.MAX_RULES;

/** An existing rule as the plain object the validator / store read (used to change one thing about a rule, such as its account). */
export function inputFromRule(rule: BankRule, over: { offsetAccount?: { id: string; name: string; code?: string } } = {}): Record<string, unknown> {
  return {
    name: rule.name,
    enabled: rule.enabled,
    match: { ...rule.match },
    action: { ...rule.action, offsetAccount: { ...(over.offsetAccount ?? rule.action.offsetAccount) } },
  };
}

let seq = 0;
/** A fresh id for an imported rule (the importer never takes ids from a file). */
export function newRuleId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return c?.randomUUID ? c.randomUUID() : `i${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
