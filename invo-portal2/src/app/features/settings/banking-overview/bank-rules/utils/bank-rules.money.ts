import Decimal from 'decimal.js';

import { toMinor } from '../../match-overlay/utils/match-overlay.money';
import { BankRule, RuleSubject } from '../models/bank-rules.types';

/**
 * An amount range in minor units moved from one number of decimals to another: exact when the decimals grow, rounded half up when
 * they shrink. Decimal arithmetic only, never a float.
 */
export function rescaleMinor(minor: number, fromDp: number, toDp: number): number {
  if (fromDp === toDp) return minor;
  const factor = new Decimal(10).pow(toDp - fromDp);
  return new Decimal(minor).times(factor).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

export function rescaleRule(rule: BankRule, fromDp: number, toDp: number): BankRule {
  if (fromDp === toDp) return rule;
  const m = rule.match;
  return {
    ...rule,
    match: {
      ...m,
      minMinor: m.minMinor === null ? null : rescaleMinor(m.minMinor, fromDp, toDp),
      maxMinor: m.maxMinor === null ? null : rescaleMinor(m.maxMinor, fromDp, toDp),
    },
  };
}

/** A matcher subject from what the screens hold: a description, an amount in major units and a side. */
export function subjectFromAmount(description: string, amount: number | string, side: 'credit' | 'debit' | null, dp: number): RuleSubject {
  return { description, minor: toMinor(amount, dp), side };
}
