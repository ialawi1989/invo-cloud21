import { BankRule, RuleMatch, RuleAction } from '../models/bank-rules.types';

export { MemoryStorage } from '../../duplicate-warning/utils/duplicate-warning.test-utils';

export const NOW = '2026-11-30T09:00:00.000Z';

/** A valid rule (as the store keeps it). */
export function mkRule(over: { id?: string; name?: string; enabled?: boolean; match?: Partial<RuleMatch>; action?: Partial<RuleAction> } = {}): BankRule {
  const id = over.id ?? 'r1';
  return {
    id,
    name: over.name ?? `Rule ${id}`,
    enabled: over.enabled ?? true,
    match: { mode: 'contains', text: 'pos', side: 'any', minMinor: null, maxMinor: null, ...over.match },
    action: { type: 'expense', offsetAccount: { id: 'acc-1', name: 'Bank charges', code: '5100' }, description: null, vatTaxId: null, ...over.action },
    createdAt: NOW,
    updatedAt: NOW,
  };
}

/** The same rule as plain untrusted input (what a form or an import file would hold). */
export function rawRule(over: Parameters<typeof mkRule>[0] = {}): Record<string, unknown> {
  const r = mkRule(over);
  return JSON.parse(JSON.stringify({ name: r.name, enabled: r.enabled, match: r.match, action: r.action }));
}

let n = 0;
export const testId = (): string => `gen-${++n}`;
export const resetIds = (): void => { n = 0; };
