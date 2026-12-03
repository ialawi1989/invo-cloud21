import { upgradeRuleV1 } from './bank-rules.migrate';
import { rescaleRule } from './bank-rules.money';
import { BankRule, LIMITS, RuleIssue } from '../models/bank-rules.types';
import { duplicateWarnings, own, sanitiseRule } from './bank-rules.validate';

// Import and export of rules as JSON. An import is parsed with JSON.parse ONLY (nothing is ever evaluated or executed), is size and
// count capped, and every rule is rebuilt from the known keys into a fresh object: unknown keys (including `__proto__`,
// `constructor`, `prototype`) are ignored, ids are generated here, invisible and bidi characters are stripped, and a rule with any
// invalid value is rejected whole and reported (never half-imported).
// Files are written as v2 (Phase 4B). A v1 file is still accepted and its rules are upgraded (see bank-rules.migrate.ts).

export const EXPORT_FORMAT = 'invo-bank-rules';

export function exportRules(env: { dp: number; rules: readonly BankRule[] }, now: string): string {
  return JSON.stringify({ format: EXPORT_FORMAT, v: 2, exportedAt: now, dp: env.dp, rules: env.rules }, null, 2);
}

export type ImportFileError = 'TOO_LARGE' | 'NOT_JSON' | 'NOT_RULES' | 'UNSUPPORTED_VERSION' | 'TOO_MANY';

export interface ImportReport {
  fileError: ImportFileError | null;
  accepted: BankRule[];
  rejected: { index: number; issues: RuleIssue[] }[];
  /** The file's decimals differed from the company's and the amount ranges were rescaled. */
  rescaled: boolean;
}

export interface ImportContext {
  /** The company's decimals now. */
  dp: number;
  now: string;
  newId: () => string;
}

const failed = (fileError: ImportFileError): ImportReport => ({ fileError, accepted: [], rejected: [], rescaled: false });

const byteLength = (text: string): number => new TextEncoder().encode(text).length;

export function parseImport(text: string, ctx: ImportContext): ImportReport {
  if (typeof text !== 'string' || text.length > LIMITS.IMPORT_BYTES || byteLength(text) > LIMITS.IMPORT_BYTES) return failed('TOO_LARGE');
  let root: unknown;
  try { root = JSON.parse(text); } catch { return failed('NOT_JSON'); }
  if (root === null || typeof root !== 'object' || Array.isArray(root) || own(root, 'format') !== EXPORT_FORMAT) return failed('NOT_RULES');
  const version = own(root, 'v');
  if (typeof version !== 'number') return failed('NOT_RULES');
  if (version !== 1 && version !== 2) return failed('UNSUPPORTED_VERSION');
  const dp = own(root, 'dp');
  const rules = own(root, 'rules');
  if (typeof dp !== 'number' || !Number.isInteger(dp) || dp < 0 || dp > LIMITS.MAX_DP || !Array.isArray(rules)) return failed('NOT_RULES');
  if (rules.length > LIMITS.MAX_RULES) return failed('TOO_MANY');

  const accepted: BankRule[] = [];
  const rejected: ImportReport['rejected'] = [];
  rules.forEach((raw, index) => {
    const res = sanitiseRule(version === 1 ? upgradeRuleV1(raw) : raw, { mode: 'import', now: ctx.now, newId: ctx.newId });
    if (res.rule) accepted.push(rescaleRule(res.rule, dp, ctx.dp));
    else rejected.push({ index, issues: res.issues });
  });
  return { fileError: null, accepted, rejected, rescaled: dp !== ctx.dp };
}

export type ImportMode = 'merge' | 'replace';

export interface ApplyResult {
  rules: BankRule[];
  /** Rules left out because the list would pass the cap (merge keeps the existing rules first). */
  overflow: number;
  /** Rules that repeat the condition and scope of an earlier rule: warnings only. */
  duplicates: { index: number; duplicateOf: number }[];
}

/** Merge (default): the existing rules keep their order and priority and the imported ones follow; Replace: only the imported ones. The cap applies afterwards. */
export function applyImport(existing: readonly BankRule[], accepted: readonly BankRule[], mode: ImportMode = 'merge'): ApplyResult {
  const all = mode === 'replace' ? [...accepted] : [...existing, ...accepted];
  const rules = all.slice(0, LIMITS.MAX_RULES);
  return {
    rules,
    overflow: all.length - rules.length,
    duplicates: duplicateWarnings(rules).map(d => ({ index: d.index, duplicateOf: d.duplicateOf })),
  };
}
