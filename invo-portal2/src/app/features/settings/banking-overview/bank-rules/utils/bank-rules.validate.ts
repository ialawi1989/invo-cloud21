import { checkPattern } from '../../pages/file-reconciliation/utils/reference-extraction-plan';
import { cleanLabel, stripInvisible } from './bank-rules.normalise';
import { BankRule, LIMITS, RuleEntryType, RuleIssue, RuleIssueCode, RuleMode, RuleRefCondition, RuleSide } from '../models/bank-rules.types';
import { joinWords, needlesOf, parseWords } from './bank-rules.words';

const MODES: readonly RuleMode[] = ['contains', 'pattern'];
const SIDES: readonly RuleSide[] = ['any', 'statement-debit', 'statement-credit'];
const TYPES: readonly RuleEntryType[] = ['expense', 'journal'];
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Reads an OWN property only: inherited names (`constructor`, `__proto__` getters...) are never read. */
export function own(obj: unknown, key: string): unknown {
  return obj !== null && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key) ? (obj as Record<string, unknown>)[key] : undefined;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** How many unbounded quantifiers (`*`, `+`, `{n,}`) a pattern has. Escapes and character classes are not counted. */
export function countUnbounded(pattern: string): number {
  let n = 0;
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\') { i++; continue; }
    if (inClass) { if (c === ']') inClass = false; continue; }
    if (c === '[') { inClass = true; continue; }
    if (c === '*' || c === '+') n++;
    else if (c === '{' && /^\{\d+,\}/.test(pattern.slice(i))) n++;
  }
  return n;
}

/**
 * The pattern rule for bank rules: Phase R's `checkPattern` first (valid, short, not empty, no nested or overlapping repeats, no
 * back-reference, not matching the empty text), then at most {@link LIMITS.MAX_UNBOUNDED} unbounded quantifiers. The second check
 * is what keeps one test short (measured in the 3A report). Phase R itself is not changed.
 */
export function checkRulePattern(pattern: string): RuleIssueCode | null {
  const base = checkPattern(pattern);
  if (base) return `PATTERN_${base}` as RuleIssueCode;
  if (countUnbounded(pattern.trim()) > LIMITS.MAX_UNBOUNDED) return 'PATTERN_TOO_MANY_QUANTIFIERS';
  return null;
}

interface Condition { text: string; set: boolean }

/**
 * One text condition (the description's or the reference's), from untrusted input. An empty text is "not set". A 'contains' text is
 * rebuilt from its words: invisible characters out, empty and repeated words dropped, at most {@link LIMITS.MAX_WORDS} words, each
 * and all together within {@link LIMITS.TEXT}. A pattern gets the 3A pattern checks (Phase R checkPattern, the 2-unbounded-quantifier
 * limit): a reference pattern is held to exactly the same rules as a description pattern.
 */
function condition(mode: RuleMode, rawText: unknown, field: string, err: (code: RuleIssueCode, field: string) => void): Condition {
  const text = typeof rawText === 'string' ? (mode === 'pattern' ? stripInvisible(rawText).trim() : cleanLabel(rawText)) : '';
  if (!text) return { text: '', set: false };
  if (mode === 'pattern') {
    const issue = checkRulePattern(text);
    if (issue) err(issue, field);
    return { text, set: true };
  }
  const words = parseWords(text);
  if (!words.length) { err('TEXT_EMPTY', field); return { text, set: true }; }
  if (words.length > LIMITS.MAX_WORDS) err('TOO_MANY_WORDS', field);
  if (words.some(w => w.length > LIMITS.TEXT) || words.reduce((n, w) => n + w.length, 0) > LIMITS.TEXT) err('TEXT_TOO_LONG', field);
  return { text: joinWords(words), set: true };
}

export interface SanitiseContext {
  /** new / import: a fresh id and fresh timestamps. storage: the stored id and timestamps are kept when they are well formed. */
  mode: 'new' | 'import' | 'storage';
  now: string;
  newId: () => string;
  /** Ids already used in the list being built (storage mode: a repeated id gets a new one). */
  usedIds?: ReadonlySet<string>;
}

export interface SanitiseResult { rule: BankRule | null; issues: RuleIssue[] }

const isIso = (v: unknown): v is string => typeof v === 'string' && v.length <= 40 && Number.isFinite(Date.parse(v));

function minorField(raw: unknown, field: string, issues: RuleIssue[]): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 0 || raw > LIMITS.MAX_MINOR) {
    issues.push({ code: field.endsWith('minMinor') ? 'MIN_INVALID' : 'MAX_INVALID', field, severity: 'error' });
    return null;
  }
  return raw;
}

/**
 * Builds a rule from UNTRUSTED input: only the known keys are read (own properties only) and copied into a fresh object, every
 * value is type and length checked, invisible and bidi characters are stripped from the texts, and the pattern is checked. A rule
 * with any error is not returned at all (never half-accepted). Warnings never block.
 */
export function sanitiseRule(raw: unknown, ctx: SanitiseContext): SanitiseResult {
  const issues: RuleIssue[] = [];
  const err = (code: RuleIssueCode, field: string) => issues.push({ code, field, severity: 'error' });
  if (!isPlainObject(raw)) return { rule: null, issues: [{ code: 'NOT_OBJECT', field: '', severity: 'error' }] };

  // name
  const rawName = own(raw, 'name');
  const name = typeof rawName === 'string' ? cleanLabel(rawName) : '';
  if (!name) err('NAME_EMPTY', 'name');
  else if (name.length > LIMITS.NAME) err('NAME_TOO_LONG', 'name');

  // enabled
  const rawEnabled = own(raw, 'enabled');
  let enabled = true;
  if (rawEnabled !== undefined) { if (typeof rawEnabled === 'boolean') enabled = rawEnabled; else err('ENABLED_INVALID', 'enabled'); }

  // match
  const m = own(raw, 'match');
  let mode: RuleMode = 'contains';
  let text = '';
  let reference: RuleRefCondition | null = null;
  let side: RuleSide = 'any';
  let minMinor: number | null = null;
  let maxMinor: number | null = null;
  if (!isPlainObject(m)) err('MATCH_MISSING', 'match');
  else {
    const rawMode = own(m, 'mode');
    if (typeof rawMode === 'string' && (MODES as readonly string[]).includes(rawMode)) mode = rawMode as RuleMode;
    else err('MODE_INVALID', 'match.mode');
    const desc = condition(mode, own(m, 'text'), 'match.text', err);
    text = desc.text;
    const rawRef = own(m, 'reference');
    let refSet = false;
    if (rawRef !== undefined && rawRef !== null) {
      if (!isPlainObject(rawRef)) err('REFERENCE_INVALID', 'match.reference');
      else {
        const rm = own(rawRef, 'mode');
        let refMode: RuleMode = 'contains';
        if (typeof rm === 'string' && (MODES as readonly string[]).includes(rm)) refMode = rm as RuleMode;
        else err('MODE_INVALID', 'match.reference.mode');
        const ref = condition(refMode, own(rawRef, 'text'), 'match.reference.text', err);
        if (ref.set) { reference = { mode: refMode, text: ref.text }; refSet = true; }
      }
    }
    // At least one of the two conditions must be set; the code names the description's mode, as it always did.
    if (!desc.set && !refSet) err(mode === 'pattern' ? 'PATTERN_EMPTY' : 'TEXT_EMPTY', 'match.text');
    const rawSide = own(m, 'side');
    if (rawSide === undefined) side = 'any';
    else if (typeof rawSide === 'string' && (SIDES as readonly string[]).includes(rawSide)) side = rawSide as RuleSide;
    else err('SIDE_INVALID', 'match.side');
    minMinor = minorField(own(m, 'minMinor'), 'match.minMinor', issues);
    maxMinor = minorField(own(m, 'maxMinor'), 'match.maxMinor', issues);
    if (minMinor !== null && maxMinor !== null && minMinor > maxMinor) err('RANGE_REVERSED', 'match');
  }

  // action
  const a = own(raw, 'action');
  let type: RuleEntryType = 'expense';
  let offset: BankRule['action']['offsetAccount'] = { id: '', name: '' };
  let description: string | null = null;
  let vatTaxId: string | null = null;
  if (!isPlainObject(a)) err('ACTION_MISSING', 'action');
  else {
    const rawType = own(a, 'type');
    if (typeof rawType === 'string' && (TYPES as readonly string[]).includes(rawType)) type = rawType as RuleEntryType;
    else err('TYPE_INVALID', 'action.type');

    const o = own(a, 'offsetAccount');
    if (!isPlainObject(o)) err('OFFSET_MISSING', 'action.offsetAccount');
    else {
      const id = own(o, 'id');
      if (typeof id === 'string' && ID.test(id)) offset = { ...offset, id }; else err('OFFSET_ID_INVALID', 'action.offsetAccount.id');
      const n = own(o, 'name');
      const cleanName = typeof n === 'string' ? cleanLabel(n) : '';
      if (!cleanName || cleanName.length > LIMITS.ACCOUNT_NAME) err('OFFSET_NAME_INVALID', 'action.offsetAccount.name'); else offset = { ...offset, name: cleanName };
      const code = own(o, 'code');
      if (code !== undefined && code !== null) {
        const cleanCode = typeof code === 'string' ? cleanLabel(code) : '';
        if (!cleanCode || cleanCode.length > LIMITS.ACCOUNT_CODE) err('OFFSET_CODE_INVALID', 'action.offsetAccount.code'); else offset = { ...offset, code: cleanCode };
      }
    }

    const d = own(a, 'description');
    if (d !== undefined && d !== null) {
      if (typeof d !== 'string') err('DESCRIPTION_INVALID', 'action.description');
      else {
        const clean = cleanLabel(d);
        if (clean.length > LIMITS.DESCRIPTION) err('DESCRIPTION_TOO_LONG', 'action.description');
        else description = clean || null;
      }
    }

    const v = own(a, 'vatTaxId');
    if (v !== undefined && v !== null) {
      if (typeof v !== 'string' || !ID.test(v)) err('VAT_INVALID', 'action.vatTaxId');
      else if (type === 'journal') err('VAT_ON_JOURNAL', 'action.vatTaxId');
      else vatTaxId = v;
    }
  }

  if (issues.some(i => i.severity === 'error')) return { rule: null, issues };

  const keep = ctx.mode === 'storage';
  const rawId = own(raw, 'id');
  const id = keep && typeof rawId === 'string' && ID.test(rawId) && !ctx.usedIds?.has(rawId) ? rawId : ctx.newId();
  const rawCreated = own(raw, 'createdAt');
  const rawUpdated = own(raw, 'updatedAt');
  const rule: BankRule = {
    id, name, enabled,
    // `reference` is written only when set, so a rule without one has exactly the shape it always had.
    match: { mode, text, ...(reference ? { reference } : {}), side, minMinor, maxMinor },
    action: { type, offsetAccount: offset, description, vatTaxId },
    createdAt: keep && isIso(rawCreated) ? rawCreated : ctx.now,
    updatedAt: keep && isIso(rawUpdated) ? rawUpdated : ctx.now,
  };
  return { rule, issues };
}

/** The key two rules share when they are the same condition and scope (the action is not part of it). */
export function conditionKey(rule: BankRule): string {
  const m = rule.match;
  const part = (mode: RuleMode, text: string) => (mode === 'contains' ? [mode, needlesOf(text).sort()] : [mode, text]);
  return JSON.stringify([part(m.mode, m.text), m.reference ? part(m.reference.mode, m.reference.text) : null, m.side, m.minMinor, m.maxMinor]);
}

/** Rules with the same condition and scope as an earlier rule: a WARNING (the later one can never win), never a block. */
export function duplicateWarnings(rules: readonly BankRule[]): { index: number; duplicateOf: number; issue: RuleIssue }[] {
  const seen = new Map<string, number>();
  const out: { index: number; duplicateOf: number; issue: RuleIssue }[] = [];
  rules.forEach((r, index) => {
    const key = conditionKey(r);
    const first = seen.get(key);
    if (first === undefined) seen.set(key, index);
    else out.push({ index, duplicateOf: first, issue: { code: 'DUPLICATE', field: 'match', severity: 'warning' } });
  });
  return out;
}
