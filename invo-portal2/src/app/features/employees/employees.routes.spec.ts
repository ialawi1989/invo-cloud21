import { Component, ChangeDetectionStrategy } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Route, Router, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';

import { EMPLOYEES_ROUTES } from './employees.routes';
import { hrPrivilegeGuard } from './hr-privilege';

/**
 * The record's routes and their gates.
 *
 * ── WHY THIS IS ASSERTED ON THE ROUTE TABLE ──────────────────────────────────
 * The tab strip is the primary control, and `visibleTabs` is already tested. The
 * route guard is the backstop for a typed or bookmarked URL, and it fails in a
 * way nobody notices: `privilegeGuard` — the portal's default guard — is
 * default-ALLOW, so swapping it in admits everyone and the failure only shows as
 * API refusals inside a screen that loaded fine. Asserting the exact guard
 * catches that at build time.
 *
 * The group and action strings are pinned as literals on purpose. They are
 * spelled exactly as the server's access helpers check them; a route asking for
 * `read` instead of `view`, or for `assetSecurity` instead of
 * `employeeAssetSecurity`, would deny everyone who holds the grant, and there
 * is no error message anywhere that would say why.
 *
 * The record is THREE tabs (Profile, Time & Pay, Performance). The first has no
 * HR route of its own; the other two open on ANY of their sections' grants
 * (`hrAny`). The old per-module paths are redirects.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const recordRoute = () => EMPLOYEES_ROUTES.find(r => r.path === ':id')!;

const childRoute = (path: string): Route | undefined =>
  recordRoute().children?.find(c => c.path === path);

/** The combined HR tab routes and the grants that open them. */
const HR_TABS = [
  {
    path: 'time-pay',
    hrAny: [
      { group: 'employeeLeaveSecurity', action: 'view', self: true },
      // viewPay, not view — pay and bank details are separate grants.
      { group: 'employeePayrollSecurity', action: 'viewPay' },
      { group: 'employeeEosSecurity', action: 'view' },
    ],
  },
  {
    path: 'performance',
    hrAny: [
      { group: 'employeePerformanceSecurity', action: 'view' },
      { group: 'employeeDisciplinarySecurity', action: 'view', self: true },
    ],
  },
];

/**
 * Old path -> where it lands. Written out as literals so a change is a
 * deliberate edit here.
 */
const REDIRECTS: { from: string; to: string }[] = [
  { from: 'assets', to: '/e1/edit?view=employment&focus=assets' },
  { from: 'leave', to: '/e1/time-pay?view=leave' },
  { from: 'payroll', to: '/e1/time-pay?view=payroll' },
  { from: 'end-of-service', to: '/e1/time-pay?view=end-of-service' },
  { from: 'disciplinary', to: '/e1/performance?view=disciplinary' },
];

describe('the record routes', () => {
  it('answers the record URL with a default child', () => {
    // `/employees/:id` must still resolve. Every existing link and bookmark
    // points there.
    expect(childRoute('')).toBeDefined();
  });

  it('registers the form at `edit`, so a pencil has somewhere to go', () => {
    expect(childRoute('edit')).toBeDefined();
  });

  it('keeps the unsaved-changes guard on the form child only', () => {
    // The guard belongs where there is something to lose; on the parent it
    // would fire when switching tabs, which is not leaving the record.
    expect(childRoute('edit')!.canDeactivate).toBeDefined();
    expect(childRoute('')!.canDeactivate).toBeUndefined();
    expect(recordRoute().canDeactivate).toBeUndefined();
    for (const tab of HR_TABS) {
      expect(childRoute(tab.path)!.canDeactivate).toBeUndefined();
    }
  });

  it('routes creation outside the record shell', () => {
    // `new` is declared BEFORE `:id` so the literal wins the match.
    const create = EMPLOYEES_ROUTES.findIndex(r => r.path === 'new');
    const record = EMPLOYEES_ROUTES.findIndex(r => r.path === ':id');
    expect(create).toBeGreaterThanOrEqual(0);
    expect(create).toBeLessThan(record);
    expect(EMPLOYEES_ROUTES[create].canDeactivate).toBeDefined();
  });

  for (const tab of HR_TABS) {
    describe(`/${tab.path}`, () => {
      it('is registered under the record shell', () => {
        expect(childRoute(tab.path)).toBeDefined();
      });

      it('guards with hrPrivilegeGuard, not the portal’s default-allow guard', () => {
        expect(childRoute(tab.path)!.canActivate).toEqual([hrPrivilegeGuard]);
      });

      it('opens on any of its sections’ grants, spelled as the server checks them', () => {
        expect(childRoute(tab.path)!.data).toEqual({ hrAny: tab.hrAny });
      });
    });
  }

  /**
   * The self escape hatch, asserted as an exception rather than a feature.
   * Leave (the subject is the author) and disciplinary (the subject may read
   * their own warnings) are the only two entries that waive the grant; it is
   * exactly the kind of flag that spreads by copy-paste.
   */
  it('waives the grant for the subject on only leave and disciplinary', () => {
    const selfEntries = HR_TABS
      .flatMap(t => (childRoute(t.path)!.data!['hrAny'] as any[]))
      .filter(e => e.self === true)
      .map(e => e.group);
    expect(selfEntries).toEqual(['employeeLeaveSecurity', 'employeeDisciplinarySecurity']);
  });

  it('no longer routes the per-module paths to components', () => {
    for (const r of REDIRECTS) {
      const route = childRoute(r.from)!;
      expect(route.redirectTo).toBeDefined();
      expect(route.loadComponent).toBeUndefined();
      expect(route.canActivate).toBeUndefined();
    }
  });
});

@Component({ standalone: true, changeDetection: ChangeDetectionStrategy.Eager,
 template: '' })
class Stub {}

/**
 * Redirect targets, exercised through the REAL router with the real redirect
 * entries and stub components — so the query string and the employee id are
 * proven to survive, not just the strings in the table.
 */
describe('the old record paths redirect', () => {
  beforeEach(() => TestBed.resetTestingModule());

  async function navigate(url: string): Promise<string> {
    const redirects = recordRoute().children!.filter(c => c.redirectTo);
    TestBed.configureTestingModule({
      providers: [provideRouter([{
        path: ':id',
        component: Stub,
        children: [
          { path: 'edit', component: Stub },
          { path: 'time-pay', component: Stub },
          { path: 'performance', component: Stub },
          ...redirects,
        ],
      }])],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl(url);
    return router.url;
  }

  for (const r of REDIRECTS) {
    it(`/e1/${r.from} -> ${r.to}`, async () => {
      expect(await navigate(`/e1/${r.from}`)).toBe(r.to);
    });
  }

  it('keeps the employee id it was given', async () => {
    expect(await navigate('/abc-123/leave')).toBe('/abc-123/time-pay?view=leave');
  });
});
