import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, convertToParamMap } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';

import { AuthService } from '@core/auth/services/auth.service';
import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';

import { anyGrant, hasHrGrant, hrPrivilegeGuard } from './hr-privilege';

const grant = (group: string, action: string) => ({ [group]: { actions: { [action]: { access: true } } } });

describe('anyGrant — any-of semantics', () => {
  const entries = [
    { group: 'employeeLeaveSecurity', action: 'view', self: true },
    { group: 'employeePayrollSecurity', action: 'viewPay' },
  ];
  const ctx = (held: string[], isOwnRecord = false) => ({
    hasGrant: (g: string, a: string) => held.includes(`${g}.${a}`),
    isOwnRecord,
  });

  it('passes when only the first entry is granted', () => {
    expect(anyGrant(entries, ctx(['employeeLeaveSecurity.view']))).toBe(true);
  });

  it('passes when only the last entry is granted', () => {
    expect(anyGrant(entries, ctx(['employeePayrollSecurity.viewPay']))).toBe(true);
  });

  it('fails when none is granted (default deny)', () => {
    expect(anyGrant(entries, ctx([]))).toBe(false);
  });

  it('fails for an empty or missing list', () => {
    expect(anyGrant([], ctx(['x.y']))).toBe(false);
    expect(anyGrant(undefined, ctx(['x.y']))).toBe(false);
  });

  it('waives the grant for the subject only on a self entry', () => {
    expect(anyGrant(entries, ctx([], true))).toBe(true);
    expect(anyGrant([entries[1]], ctx([], true))).toBe(false);
  });

  it('does not waive it for someone else’s record', () => {
    expect(anyGrant(entries, ctx([], false))).toBe(false);
  });

  it('asks for the exact group and action', () => {
    const seen: string[] = [];
    anyGrant(entries, { isOwnRecord: false, hasGrant: (g, a) => { seen.push(`${g}.${a}`); return false; } });
    expect(seen).toEqual(['employeeLeaveSecurity.view', 'employeePayrollSecurity.viewPay']);
  });
});

describe('hasHrGrant', () => {
  it('requires access === true', () => {
    expect(hasHrGrant(grant('a', 'b'), 'a', 'b')).toBe(true);
    expect(hasHrGrant({ a: { actions: { b: { access: false } } } }, 'a', 'b')).toBe(false);
    expect(hasHrGrant({}, 'a', 'b')).toBe(false);
  });
});

describe('hrPrivilegeGuard', () => {
  let navigated: unknown[][] = [];

  function run(opts: { data: any; employee?: any; privileges?: any; id?: string }): boolean {
    const id = opts.id ?? 'emp-9';
    navigated = [];
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: Router, useValue: { navigate: (c: unknown[]) => { navigated.push(c); return Promise.resolve(true); } } }],
    });
    const auth = TestBed.inject(AuthService) as any;
    Object.defineProperty(auth, 'currentEmployee', {
      get: () => opts.employee ?? { id: 'emp-1', admin: false, superAdmin: false },
      configurable: true,
    });
    (TestBed.inject(PrivilegeService) as any)._privileges = opts.privileges ?? {};
    const route = {
      data: opts.data,
      paramMap: convertToParamMap({}),
      parent: { paramMap: convertToParamMap({ id }) },
    } as unknown as ActivatedRouteSnapshot;
    return TestBed.runInInjectionContext(() => hrPrivilegeGuard(route, {} as any)) as boolean;
  }

  beforeEach(() => TestBed.resetTestingModule());

  const ANY = [
    { group: 'employeeLeaveSecurity', action: 'view', self: true },
    { group: 'employeePayrollSecurity', action: 'viewPay' },
  ];

  it('hrAny: opens on any one grant', () => {
    expect(run({ data: { hrAny: ANY }, privileges: grant('employeePayrollSecurity', 'viewPay') })).toBe(true);
  });

  it('hrAny: default-denies and returns the user to the record', () => {
    expect(run({ data: { hrAny: ANY }, privileges: {} })).toBe(false);
    expect(navigated).toEqual([['/employees', 'emp-9']]);
  });

  it('hrAny: the subject enters through a self entry with no grant', () => {
    expect(run({ data: { hrAny: ANY }, privileges: {}, id: 'emp-1' })).toBe(true);
  });

  it('hrAny: a self entry does not help on someone else’s record', () => {
    expect(run({ data: { hrAny: ANY }, privileges: {}, id: 'emp-2' })).toBe(false);
  });

  it('admin bypasses both forms', () => {
    const admin = { id: 'emp-7', admin: true, superAdmin: false };
    expect(run({ data: { hrAny: ANY }, employee: admin, privileges: {} })).toBe(true);
    expect(run({ data: { hrGroup: 'employeeEosSecurity', hrAction: 'view' }, employee: admin, privileges: {} })).toBe(true);
  });

  it('single hrGroup/hrAction still works, with hrSelfAllowed', () => {
    const data = { hrGroup: 'employeeLeaveSecurity', hrAction: 'view', hrSelfAllowed: true };
    expect(run({ data, privileges: {}, id: 'emp-1' })).toBe(true);
    expect(run({ data, privileges: {}, id: 'emp-2' })).toBe(false);
    expect(run({ data, privileges: grant('employeeLeaveSecurity', 'view'), id: 'emp-2' })).toBe(true);
  });

  it('denies a route with neither form of data', () => {
    expect(run({ data: {} })).toBe(false);
  });
});
