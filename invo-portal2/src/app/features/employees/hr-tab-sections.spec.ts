import { describe, expect, it } from 'vitest';

import {
  HR_TAB_SECTIONS,
  HrVisibilityContext,
  hrAnyEntries,
  leaveNeedsSetup,
  payrollNeedsSetup,
  tabByKey,
  timePayNeedsSetup,
  visibleSections,
  visibleTabs,
} from './hr-tab-sections';

type Over = { isNew?: boolean; isOwnRecord?: boolean; grants?: string[]; flags?: string[]; all?: boolean };

const ctx = (o: Over = {}): HrVisibilityContext => ({
  isNew: o.isNew ?? false,
  isOwnRecord: o.isOwnRecord ?? false,
  flagOn: (f) => (o.flags ?? []).includes(f),
  hasGrant: (g, a) => o.all === true || (o.grants ?? []).includes(`${g}.${a}`),
});

const ALL_FLAGS = ['hr.leave', 'hr.payroll', 'hr.eos', 'hr.performance', 'hr.disciplinary', 'hr.benefits'];
const keys = (tab: 'time-pay' | 'performance', c: HrVisibilityContext) =>
  visibleSections(tabByKey(tab), c).map(s => s.key);

describe('visibleSections', () => {
  it('needs the flag AND the grant', () => {
    expect(keys('time-pay', ctx({ flags: ['hr.payroll'], grants: [] }))).toEqual([]);
    expect(keys('time-pay', ctx({ flags: [], grants: ['employeePayrollSecurity.viewPay'] }))).toEqual([]);
    expect(keys('time-pay', ctx({ flags: ['hr.payroll'], grants: ['employeePayrollSecurity.viewPay'] }))).toEqual(['payroll']);
  });

  it('asks for the exact group and action (payroll is viewPay, not view)', () => {
    expect(keys('time-pay', ctx({ flags: ['hr.payroll'], grants: ['employeePayrollSecurity.view'] }))).toEqual([]);
  });

  it('keeps declared order', () => {
    const grants = ['employeeEosSecurity.view', 'employeeLeaveSecurity.view', 'employeePayrollSecurity.viewPay'];
    expect(keys('time-pay', ctx({ flags: ALL_FLAGS, grants }))).toEqual(['leave', 'payroll', 'end-of-service']);
  });

  it('lets the subject into leave and disciplinary only, and never past the flag', () => {
    const own = { isOwnRecord: true, flags: ALL_FLAGS };
    expect(keys('time-pay', ctx(own))).toEqual(['leave']);
    expect(keys('performance', ctx(own))).toEqual(['disciplinary']);
    expect(keys('time-pay', ctx({ isOwnRecord: true, flags: [] }))).toEqual([]);
  });

  it('does not extend the waiver to someone else’s record', () => {
    expect(keys('time-pay', ctx({ isOwnRecord: false, flags: ALL_FLAGS }))).toEqual([]);
  });

  it('shows nothing for a new employee', () => {
    expect(keys('time-pay', ctx({ isNew: true, flags: ALL_FLAGS, all: true }))).toEqual([]);
  });

  it('a performance grant opens evaluations and training together', () => {
    expect(keys('performance', ctx({ flags: ['hr.performance'], grants: ['employeePerformanceSecurity.view'] })))
      .toEqual(['evaluations', 'training']);
  });
});

describe('visibleTabs', () => {
  const tabKeys = (c: HrVisibilityContext) => visibleTabs(HR_TAB_SECTIONS, c).map(t => t.key);

  it('Profile is always there, even with nothing granted', () => {
    expect(tabKeys(ctx())).toEqual(['profile']);
  });

  it('a tab is visible iff at least one section is', () => {
    expect(tabKeys(ctx({ flags: ['hr.eos'], grants: ['employeeEosSecurity.view'] }))).toEqual(['profile', 'time-pay']);
    expect(tabKeys(ctx({ flags: ['hr.eos'], grants: [] }))).toEqual(['profile']);
  });

  it('benefits stays unrouted and out of the strip even when fully granted', () => {
    expect(tabKeys(ctx({ flags: ALL_FLAGS, all: true }))).toEqual(['profile', 'time-pay', 'performance']);
    expect(tabByKey('benefits').ready).toBe(false);
  });

  it('no tabs for a new employee', () => {
    expect(tabKeys(ctx({ isNew: true, flags: ALL_FLAGS, all: true }))).toEqual([]);
  });
});

describe('hrAnyEntries (route data)', () => {
  it('derives one entry per distinct grant, carrying self', () => {
    expect(hrAnyEntries(tabByKey('time-pay'))).toEqual([
      { group: 'employeeLeaveSecurity', action: 'view', self: true },
      { group: 'employeePayrollSecurity', action: 'viewPay' },
      { group: 'employeeEosSecurity', action: 'view' },
    ]);
    expect(hrAnyEntries(tabByKey('performance'))).toEqual([
      { group: 'employeePerformanceSecurity', action: 'view' },
      { group: 'employeeDisciplinarySecurity', action: 'view', self: true },
    ]);
  });
});

describe('Time & Pay setup dot', () => {
  const leaveOk = { annualEntitlementDays: 30 };

  it('leaveNeedsSetup: undefined = not offered, null / no entitlement = needs setup', () => {
    expect(leaveNeedsSetup(undefined)).toBe(false);
    expect(leaveNeedsSetup(null)).toBe(true);
    expect(leaveNeedsSetup({ annualEntitlementDays: null })).toBe(true);
    expect(leaveNeedsSetup(leaveOk)).toBe(false);
  });

  it('payrollNeedsSetup: only a loaded-and-empty record counts', () => {
    expect(payrollNeedsSetup(undefined)).toBe(false);
    expect(payrollNeedsSetup(null)).toBe(true);
    expect(payrollNeedsSetup({ id: 1 })).toBe(false);
  });

  it('is on when leave OR payroll needs setup, each only if its section is visible', () => {
    expect(timePayNeedsSetup(['leave', 'payroll'], { leave: leaveOk, payroll: null })).toBe(true);
    expect(timePayNeedsSetup(['leave', 'payroll'], { leave: null, payroll: {} })).toBe(true);
    expect(timePayNeedsSetup(['leave', 'payroll'], { leave: leaveOk, payroll: {} })).toBe(false);
  });

  it('ignores a section the viewer cannot see', () => {
    expect(timePayNeedsSetup(['leave'], { leave: leaveOk, payroll: null })).toBe(false);
    expect(timePayNeedsSetup(['payroll'], { leave: null, payroll: {} })).toBe(false);
    expect(timePayNeedsSetup([], { leave: null, payroll: null })).toBe(false);
  });
});
