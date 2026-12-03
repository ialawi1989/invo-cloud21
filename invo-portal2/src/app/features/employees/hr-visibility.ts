import { Signal, computed, inject } from '@angular/core';

import { AuthService } from '@core/auth/services/auth.service';
import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';

import {
  HR_ASSETS,
  HR_BENEFITS,
  HR_DISCIPLINARY,
  HR_EOS,
  HR_LEAVE,
  HR_PAYROLL,
  HR_PERFORMANCE,
  hrModuleEnabled,
} from './employee-feature-flags';
import { hrGrantFor } from './hr-privilege';
import type { HrVisibilityContext } from './hr-tab-sections';

/**
 * The live inputs to `visibleSections` / `visibleTabs` for the record in view.
 *
 * Call from an injection context (a field initializer). The result is a signal,
 * so it re-evaluates when the company payload hydrates the feature flags —
 * sections appear without a reload. The grant check is `hrGrantFor`
 * (default-deny, admin bypass), never `PrivilegeService.check()`.
 *
 * Shared by the record shell and the tabs it hosts, so "which sections may this
 * viewer see" is answered by the same code in both places.
 */
export function injectHrVisibility(employeeId: Signal<string>): Signal<HrVisibilityContext> {
  const privileges = inject(PrivilegeService);
  const auth = inject(AuthService);

  const flags: Record<string, Signal<boolean>> = {};
  for (const key of [HR_ASSETS, HR_LEAVE, HR_PERFORMANCE, HR_DISCIPLINARY, HR_PAYROLL, HR_BENEFITS, HR_EOS]) {
    flags[key] = hrModuleEnabled(key);
  }

  return computed<HrVisibilityContext>(() => {
    const id = employeeId();
    const me = (auth.currentEmployee as any)?.id ?? null;
    return {
      isNew: id === 'new' || id === '0' || !id,
      isOwnRecord: !!me && String(me) === String(id),
      flagOn: (flag) => flags[flag]?.() ?? false,
      hasGrant: (group, action) => hrGrantFor(privileges, auth, group, action),
    };
  });
}
