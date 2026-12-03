import { EffectRef, Injector, effect, inject, untracked } from '@angular/core';

import { AuthService } from '@core/auth/services/auth.service';
import { CompanyService } from '@core/auth/services/company.service';
import { MathUtils } from '@core/math/math-helpers';
import { BankRulesStore, RulesScope } from './bank-rules.store';

/**
 * The scope of the saved rules for the store: the company (`CompanyService.currentCompany()?.id`), the signed-in employee
 * (`AuthService.currentEmployee?.id`) and the bank account. Call it where `inject()` works (a field initialiser). The two services are
 * looked up when the scope is READ and a failed look-up (a host that does not provide them) simply gives an unknown part, which makes
 * the store inert.
 */
export function rulesScopeFrom(accountId: () => string | null | undefined): () => RulesScope {
  const injector = inject(Injector);
  return () => {
    let companyId: string | null = null;
    let employeeId: string | null = null;
    try { companyId = injector.get(CompanyService).currentCompany()?.id ?? null; } catch { companyId = null; }
    try { employeeId = injector.get(AuthService).currentEmployee?.id ?? null; } catch { employeeId = null; }
    return { companyId, employeeId, accountId: accountId() };
  };
}

/** The company's number of decimals (the size of a minor unit). */
export const companyDp = (): number => MathUtils.afterDecimal;

/**
 * Keeps a rules store on the right rules while the bank account becomes known or changes (the page learns its account after it is
 * created): whenever the account changes the store reloads for the new scope. Call it where `effect()` works (a field initialiser).
 */
export function keepRulesInSync(store: BankRulesStore, accountId: () => string | null | undefined): EffectRef {
  return effect(() => {
    accountId();
    untracked(() => { store.syncScope(); });
  });
}
