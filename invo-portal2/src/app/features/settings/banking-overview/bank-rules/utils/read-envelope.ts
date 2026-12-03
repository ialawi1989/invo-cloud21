import { rescaleRule } from './bank-rules.money';
import { BankRule, LIMITS } from '../models/bank-rules.types';
import { own, sanitiseRule } from './bank-rules.validate';

export interface ReadEnvelope {
  rules: BankRule[];
  rev: number;
  /** Rules the validator does not accept (or over the cap). */
  unreadable: number;
  corrupt: boolean;
  unsupported: boolean;
  rescaled: boolean;
}

const EMPTY: ReadEnvelope = { rules: [], rev: 0, unreadable: 0, corrupt: false, unsupported: false, rescaled: false };

/** An envelope from the server or from the local copy, through the 3A validator and in the company's decimals. */
export function readEnvelope(raw: unknown, dp: number, now: string, newId: () => string): ReadEnvelope {
  const version = own(raw, 'v');
  if (typeof version === 'number' && version > 2) return { ...EMPTY, unsupported: true };
  const rev = own(raw, 'rev');
  const storedDp = own(raw, 'dp');
  const list = own(raw, 'rules');
  if (version !== 2 || typeof rev !== 'number' || !Number.isSafeInteger(rev) || rev < 0
    || typeof storedDp !== 'number' || !Number.isInteger(storedDp) || storedDp < 0 || storedDp > LIMITS.MAX_DP || !Array.isArray(list)) {
    return { ...EMPTY, corrupt: true };
  }
  const used = new Set<string>();
  let unreadable = 0;
  let rules: BankRule[] = [];
  for (const item of list) {
    const res = sanitiseRule(item, { mode: 'storage', now, newId, usedIds: used });
    if (!res.rule) { unreadable++; continue; }
    used.add(res.rule.id);
    rules.push(res.rule);
  }
  if (rules.length > LIMITS.MAX_RULES) { unreadable += rules.length - LIMITS.MAX_RULES; rules = rules.slice(0, LIMITS.MAX_RULES); }
  const rescaled = storedDp !== dp;
  if (rescaled) rules = rules.map(r => rescaleRule(r, storedDp, dp));
  return { rules, rev, unreadable, corrupt: false, unsupported: false, rescaled };
}
