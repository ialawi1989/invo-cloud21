import {
  HR_BENEFITS,
  HR_DISCIPLINARY,
  HR_EOS,
  HR_LEAVE,
  HR_PAYROLL,
  HR_PERFORMANCE,
} from './employee-feature-flags';
import type { HrAnyEntry } from './hr-privilege';

/**
 * What the employee record offers, as data.
 *
 * The record strip has THREE tabs — Profile, Time & Pay, Performance — and the
 * HR modules are SECTIONS inside the last two (switched with a sub-tab bar).
 * Each section keeps its own feature flag and its own grant, so the gating that
 * used to live on seven separate tabs is unchanged; only where it renders moved.
 *
 *   • A SECTION is visible when its flag is on AND (the viewer holds the grant,
 *     OR the section allows the subject on their own record).
 *   • A TAB is visible when at least one of its sections is. Profile has no
 *     sections and is always there.
 *
 * Everything here is pure — no injection — so it can be tested directly, and so
 * the route table (`hrAny`) and the UI read the same config and cannot drift.
 */
export interface HrSection {
  /** Query-param value (`?view=`) and the key used for counts. */
  key: string;
  /** i18n key of the sub-tab label. */
  labelKey: string;
  /** Feature key, e.g. `hr.leave`. */
  flag: string;
  /** Privilege group, spelled exactly as the API checks it. */
  group: string;
  action: string;
  /** The subject reaches this on their OWN record with no grant. */
  self?: boolean;
}

export interface HrTab {
  key: 'profile' | 'time-pay' | 'performance' | 'benefits';
  /** Route segment under `/employees/:id`. Empty string = the Profile default child. */
  path: string;
  labelKey: string;
  sections: HrSection[];
  /** Is the route registered? A tab whose route is not would be a dead link. */
  ready: boolean;
}

export const HR_TAB_SECTIONS: HrTab[] = [
  { key: 'profile', path: '', labelKey: 'EMPLOYEES.TABS.PROFILE', sections: [], ready: true },
  {
    key: 'time-pay', path: 'time-pay', labelKey: 'EMPLOYEES.TABS.TIME_PAY', ready: true,
    sections: [
      // The subject is the author of their own leave; the server admits them on isSelf.
      { key: 'leave', labelKey: 'EMPLOYEES.TABS.LEAVE', flag: HR_LEAVE,
        group: 'employeeLeaveSecurity', action: 'view', self: true },
      // viewPay, not view — pay and bank details are separate grants.
      { key: 'payroll', labelKey: 'EMPLOYEES.TABS.PAYROLL', flag: HR_PAYROLL,
        group: 'employeePayrollSecurity', action: 'viewPay' },
      { key: 'end-of-service', labelKey: 'EMPLOYEES.TABS.EOS', flag: HR_EOS,
        group: 'employeeEosSecurity', action: 'view' },
    ],
  },
  {
    key: 'performance', path: 'performance', labelKey: 'EMPLOYEES.TABS.PERFORMANCE', ready: true,
    sections: [
      { key: 'evaluations', labelKey: 'EMPLOYEES.PERFORMANCE.REVIEWS', flag: HR_PERFORMANCE,
        group: 'employeePerformanceSecurity', action: 'view' },
      { key: 'training', labelKey: 'EMPLOYEES.PERFORMANCE.TRAININGS', flag: HR_PERFORMANCE,
        group: 'employeePerformanceSecurity', action: 'view' },
      // The subject may READ their own warnings (server `mayRead` opens with isSelf).
      { key: 'disciplinary', labelKey: 'EMPLOYEES.TABS.DISCIPLINARY', flag: HR_DISCIPLINARY,
        group: 'employeeDisciplinarySecurity', action: 'view', self: true },
    ],
  },
  {
    // STAGED, NOT LIVE: no route, no strip entry. See the git history of the
    // old tab list for what has to land together before this flips.
    key: 'benefits', path: 'benefits', labelKey: 'EMPLOYEES.TABS.BENEFITS', ready: false,
    sections: [
      { key: 'benefits', labelKey: 'EMPLOYEES.TABS.BENEFITS', flag: HR_BENEFITS,
        group: 'employeeBenefitSecurity', action: 'view' },
    ],
  },
];

export interface HrVisibilityContext {
  isNew: boolean;
  isOwnRecord: boolean;
  /** Is the module's feature key on for this company? */
  flagOn: (flag: string) => boolean;
  /** Explicit grant only (`hrGrantFor`), never the default-allow `check()`. */
  hasGrant: (group: string, action: string) => boolean;
}

export function isSectionVisible(section: HrSection, ctx: HrVisibilityContext): boolean {
  if (!ctx.flagOn(section.flag)) return false;
  if (section.self && ctx.isOwnRecord) return true;
  return ctx.hasGrant(section.group, section.action);
}

/** The sections of a tab this viewer may see, in declared order. */
export function visibleSections(tab: HrTab, ctx: HrVisibilityContext): HrSection[] {
  if (ctx.isNew) return [];
  return tab.sections.filter(s => isSectionVisible(s, ctx));
}

/** The tabs this viewer sees. Profile always; others when they keep >= 1 section. */
export function visibleTabs(tabs: readonly HrTab[], ctx: HrVisibilityContext): HrTab[] {
  if (ctx.isNew) return [];
  return tabs.filter(tab => {
    if (!tab.ready) return false;
    if (tab.sections.length === 0) return true;
    return visibleSections(tab, ctx).length > 0;
  });
}

export function tabByKey(key: HrTab['key']): HrTab {
  return HR_TAB_SECTIONS.find(t => t.key === key)!;
}

/** The `hrAny` route data for a tab: one entry per distinct grant its sections need. */
export function hrAnyEntries(tab: HrTab): HrAnyEntry[] {
  const out: HrAnyEntry[] = [];
  for (const s of tab.sections) {
    const dup = out.some(e => e.group === s.group && e.action === s.action && !!e.self === !!s.self);
    if (!dup) out.push({ group: s.group, action: s.action, ...(s.self ? { self: true } : {}) });
  }
  return out;
}

// ── Setup dot ──────────────────────────────────────────────────────────────
// `undefined` = not loaded (the section is not offered); `null` = loaded and
// empty / not set up. The distinction keeps a hidden section from raising a dot.

export function leaveNeedsSetup(
  profile: { annualEntitlementDays?: number | null } | null | undefined,
): boolean {
  return profile !== undefined && (profile === null || profile.annualEntitlementDays == null);
}

export function payrollNeedsSetup(current: unknown | null | undefined): boolean {
  return current !== undefined && current === null;
}

/**
 * Dot on the Time & Pay tab: leave not set up OR payroll not set up — each only
 * counted when its section is visible to this viewer.
 */
export function timePayNeedsSetup(
  visibleKeys: readonly string[],
  state: {
    leave: { annualEntitlementDays?: number | null } | null | undefined;
    payroll: unknown | null | undefined;
  },
): boolean {
  return (visibleKeys.includes('leave') && leaveNeedsSetup(state.leave))
    || (visibleKeys.includes('payroll') && payrollNeedsSetup(state.payroll));
}
