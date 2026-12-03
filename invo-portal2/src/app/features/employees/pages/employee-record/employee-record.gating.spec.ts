import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { of } from 'rxjs';
import { convertToParamMap } from '@angular/router';

import { AuthService } from '@core/auth/services/auth.service';
import { FeatureService } from '@core/auth/services/feature.service';
import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';

import {
  HR_ASSETS,
  HR_EOS,
  HR_DISCIPLINARY,
  HR_LEAVE,
  HR_PAYROLL,
  HR_PERFORMANCE,
  HR_PROFILE,
} from '../../employee-feature-flags';
import { EmployeeRecordComponent, HR_TAB_SECTIONS, visibleSections } from './employee-record.component';

/**
 * The record shell's gating.
 *
 * ── WHAT THIS IS GUARDING AGAINST ────────────────────────────────────────────
 * A tab must be hidden unless BOTH are true: the feature flag is on for the
 * company, and this user holds an explicit grant. Either alone is the wrong
 * gate, and the failure is asymmetric — showing a tab the API refuses produces
 * a screen that loads and then errors on every request, which reads as a broken
 * product rather than a missing permission.
 *
 * The grant check is `hrGrantFor`, which is default-DENY. The portal's usual
 * `PrivilegeService.check()` is default-ALLOW; if anyone swaps it in, the
 * "hidden without a grant" tests below start failing, which is the point.
 *
 * Admins bypass, exactly as the server does — and that bypass is why these
 * tests use a NON-admin employee. An admin sees everything, so an admin-shaped
 * test would pass against a completely broken gate.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const NON_ADMIN = { id: 'emp-1', name: 'Sara', admin: false, superAdmin: false };
const ADMIN = { id: 'emp-2', name: 'Admin', admin: true, superAdmin: false };

function grant(group: string, action: string) {
  return { [group]: { actions: { [action]: { access: true } } } };
}

async function mount(opts: {
  employeeId?: string;
  features?: string[];
  employee?: any;
  privileges?: any;
}): Promise<ComponentFixture<EmployeeRecordComponent>> {
  const id = opts.employeeId ?? 'emp-9';

  await TestBed.configureTestingModule({
    imports: [EmployeeRecordComponent, TranslateModule.forRoot()],
    providers: [
      {
        provide: ActivatedRoute,
        useValue: {
          paramMap: of(convertToParamMap({ id })),
          snapshot: { paramMap: convertToParamMap({ id }) },
        },
      },
    ],
  }).compileComponents();

  TestBed.inject(FeatureService).setFeatures(opts.features ?? []);

  const auth = TestBed.inject(AuthService) as any;
  Object.defineProperty(auth, 'currentEmployee', {
    get: () => opts.employee ?? NON_ADMIN,
    configurable: true,
  });

  const privileges = TestBed.inject(PrivilegeService) as any;
  // `privileges` is a getter over a private field; setting the field directly
  // is how the service is populated at sign-in.
  privileges._privileges = opts.privileges ?? {};

  const fixture = TestBed.createComponent(EmployeeRecordComponent);
  fixture.detectChanges();
  return fixture;
}

const tabKeys = (f: ComponentFixture<EmployeeRecordComponent>) =>
  f.componentInstance.tabs().map(t => t.key);

const sectionKeys = (f: ComponentFixture<EmployeeRecordComponent>, tab: 'time-pay' | 'performance') =>
  visibleSections(HR_TAB_SECTIONS.find(t => t.key === tab)!, f.componentInstance.visibility()).map(s => s.key);

describe('employee record shell — tab gating', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('shows no tab strip when nothing but the profile is available', async () => {
    const f = await mount({ features: [] });
    expect(f.componentInstance.showTabs()).toBe(false);
    expect(f.nativeElement.querySelector('.record-tabs')).toBeNull();
  });

  it('always keeps the profile tab in the list', async () => {
    const f = await mount({ features: [] });
    expect(tabKeys(f)).toContain('profile');
  });

  it('shows no tabs at all for a new employee', async () => {
    const f = await mount({ employeeId: '0', features: [HR_PROFILE, HR_LEAVE], employee: ADMIN });
    expect(f.componentInstance.isNew()).toBe(true);
    expect(tabKeys(f)).toEqual([]);
  });
});

/**
 * One key per section. Each case enables EXACTLY ONE key (as an admin, so the
 * flag is what is measured) — a section wired to the wrong flag would turn a tab
 * on for a merchant who did not buy it.
 */
describe('employee record shell — one feature key per section', () => {
  beforeEach(() => TestBed.resetTestingModule());

  const CASES: { key: string; tab: 'time-pay' | 'performance' | null; sections: string[] }[] = [
    { key: HR_LEAVE, tab: 'time-pay', sections: ['leave'] },
    { key: HR_PAYROLL, tab: 'time-pay', sections: ['payroll'] },
    { key: HR_EOS, tab: 'time-pay', sections: ['end-of-service'] },
    { key: HR_PERFORMANCE, tab: 'performance', sections: ['evaluations', 'training'] },
    { key: HR_DISCIPLINARY, tab: 'performance', sections: ['disciplinary'] },
    // Assets are a section of the Profile form now, not a record tab.
    { key: HR_ASSETS, tab: null, sections: [] },
  ];

  for (const { key, tab, sections } of CASES) {
    it(`${key} alone -> ${tab ?? 'no HR tab'}`, async () => {
      const f = await mount({ features: [key], employee: ADMIN, privileges: {} });
      expect(tabKeys(f).filter(k => k !== 'profile')).toEqual(tab ? [tab] : []);
      if (tab) expect(sectionKeys(f, tab)).toEqual(sections);
    });
  }

  it('shows no HR tab when only hr.profile is enabled', async () => {
    const f = await mount({ features: [HR_PROFILE], employee: ADMIN, privileges: {} });
    expect(tabKeys(f).filter(k => k !== 'profile')).toEqual([]);
  });

  it('shows both HR tabs when every key is enabled', async () => {
    const f = await mount({
      features: [HR_PROFILE, ...CASES.map(c => c.key)],
      employee: ADMIN,
      privileges: {},
    });
    expect(tabKeys(f)).toEqual(['profile', 'time-pay', 'performance']);
  });

  it('a non-admin needs a grant: the flag alone shows nothing', async () => {
    const f = await mount({ features: [HR_PAYROLL], privileges: {} });
    expect(tabKeys(f)).toEqual(['profile']);
  });

  it('a payroll viewer sees Time & Pay with the payroll section only', async () => {
    const f = await mount({
      features: [HR_PAYROLL, HR_LEAVE],
      privileges: grant('employeePayrollSecurity', 'viewPay'),
    });
    expect(tabKeys(f)).toEqual(['profile', 'time-pay']);
    expect(sectionKeys(f, 'time-pay')).toEqual(['payroll']);
  });

  it('the subject sees their own Leave and Disciplinary with no grant', async () => {
    const f = await mount({
      employeeId: 'emp-1', // === NON_ADMIN.id
      features: [HR_LEAVE, HR_DISCIPLINARY, HR_PAYROLL, HR_PERFORMANCE],
      privileges: {},
    });
    expect(sectionKeys(f, 'time-pay')).toEqual(['leave']);
    expect(sectionKeys(f, 'performance')).toEqual(['disciplinary']);
  });

  it('never renders a tab whose route does not exist yet', async () => {
    const f = await mount({ features: [HR_PROFILE], employee: ADMIN, privileges: {} });
    for (const tab of f.componentInstance.tabs()) expect(tab.ready).toBe(true);
  });
});

describe('employee record shell — links and offboarding', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('links the profile tab at the record URL itself', async () => {
    const f = await mount({ employeeId: 'emp-9', features: [] });
    const profile = f.componentInstance.tabs().find(t => t.key === 'profile')!;
    expect(f.componentInstance.linkFor(profile)).toEqual(['/employees', 'emp-9']);
  });

  it('links the other tabs at their own segment', async () => {
    const f = await mount({ employeeId: 'emp-9', features: [HR_LEAVE, HR_PERFORMANCE], employee: ADMIN });
    const links = f.componentInstance.tabs().map(t => f.componentInstance.linkFor(t));
    expect(links).toEqual([
      ['/employees', 'emp-9'],
      ['/employees', 'emp-9', 'time-pay'],
      ['/employees', 'emp-9', 'performance'],
    ]);
  });

  it('offers Start offboarding only where the End of Service section is visible', async () => {
    const withEos = await mount({ features: [HR_EOS], employee: ADMIN });
    expect(withEos.componentInstance.moreActions()).toHaveLength(1);
    TestBed.resetTestingModule();
    const without = await mount({ features: [HR_LEAVE], employee: ADMIN });
    expect(without.componentInstance.moreActions()).toEqual([]);
  });
});
