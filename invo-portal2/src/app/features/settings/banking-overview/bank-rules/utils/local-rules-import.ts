import { BankRulesStore, RulesScope } from './bank-rules.store';
import { BankRule } from '../models/bank-rules.types';

/**
 * Rules this EMPLOYEE saved in this browser before rules moved to the server (keys with the employee id, v2 or v1). They are only
 * ever read: never changed, never deleted. Once the user has imported or skipped them, a marker stops the question coming back.
 */
const MARKER = 'invo:bank-rules:imported:';

const markerKey = (s: RulesScope): string | null =>
  [s.companyId, s.employeeId, s.accountId].every(p => typeof p === 'string' && p.trim())
    ? MARKER + [s.companyId, s.employeeId, s.accountId].map(p => encodeURIComponent((p as string).trim())).join(':')
    : null;

export interface LocalImportDeps {
  scope: () => RulesScope;
  dp: () => number;
  storage: () => Storage | null;
  now: () => Date;
  newId: () => string;
}

/** The local rules still waiting for the user's answer; empty when there are none or the question was answered. */
export function pendingLocalRules(deps: LocalImportDeps): BankRule[] {
  const marker = markerKey(deps.scope());
  if (!marker) return [];
  try { if (deps.storage()?.getItem(marker) !== null) return []; } catch { return []; }
  return new BankRulesStore({ scope: deps.scope, dp: deps.dp, storage: deps.storage, now: deps.now, newId: deps.newId }).rules();
}

export function markLocalRulesAnswered(deps: LocalImportDeps): void {
  const marker = markerKey(deps.scope());
  if (!marker) return;
  try { deps.storage()?.setItem(marker, deps.now().toISOString()); } catch { /* asked again next time: harmless */ }
}
