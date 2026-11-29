import { inject } from '@angular/core';
import { CanActivateFn, RedirectFunction, Router, Routes } from '@angular/router';
import { LanguageService } from '@core/i18n/language.service';
import { privilegeGuard } from '@core/guards/privilege.guard';
import { unsavedChangesGuard } from '@core/guards/unsaved-changes.guard';
import { hrPrivilegeGuard } from './hr-privilege';
import { hrAnyEntries, tabByKey } from './hr-tab-sections';
import { employeeEarningsGuard } from './employee-earnings.guard';

/**
 * Employees — team members, invitations, schedules, privileges & attendance.
 * Top-level feature (sidebar "Employees" group), living at `/employees/*`.
 *
 *   /employees                 → list
 *   /employees/access-requests         → requests sent from the 403 page
 *   /employees/privileges              → privilege-set list
 *   /employees/privileges/:id/dashboard → role default-dashboard editor
 *   /employees/privileges/:id          → privilege-set form (0 = new)
 *   /employees/attendance      → attendance log
 *   /employees/attendance/:id  → attendance adjust form
 *   /employees/schedule        → team schedule board
 *   /employees/gosi-settings   → GOSI contribution-rate & tier-3 gratuity policy
 *   /employees/payouts         → commission / tips payouts (needs commission or tips switched on)
 *   /employees/payouts/view/:id → one payout
 *   /employees/payouts/:id     → payout form (0 = new)
 *   /employees/tips            → pool-tip distribution (needs tips switched on)
 *   /employees/my-account      → the signed-in employee's own account
 *   /employees/acknowledgements/:assignmentId → asset acknowledgement + signature (subject, or `sign`)
 *   /employees/invitation/:id  → invite / edit invited employee (0 = new)
 *   /employees/new              → add-employee form (single page)
 *   /employees/:id             → employee record shell; redirects to the form
 *   /employees/:id/edit        → Profile: the form. `?view=basic|employment` picks the pane
 *                                (assets live in the Employment pane, `focus=assets`);
 *                                `?section=` narrows it to one card
 *   /employees/:id/time-pay    → Time & Pay: `?view=leave|payroll|end-of-service`
 *                                (leave reachable by the subject with no grant)
 *   /employees/:id/performance → Performance: `?view=evaluations|training|disciplinary`
 *                                (disciplinary: the subject may read their own)
 *
 *   The record is THREE tabs; the old per-module paths are redirects, kept so
 *   bookmarks and links still land on the right section:
 *     :id/assets → edit?view=employment&focus=assets      :id/leave → time-pay?view=leave
 *     :id/payroll → time-pay?view=payroll                 :id/end-of-service → time-pay?view=end-of-service
 *     :id/disciplinary → performance?view=disciplinary
 *
 * Static segments are declared before `:id` so they win the match.
 */
const translationsLoaded: CanActivateFn = async () => {
  const lang = inject(LanguageService);
  await lang.loadFeature('employees');
  return true;
};

/** Service Team's strings live in the Appointments i18n namespace, not Employees'. */
const serviceTeamTranslationsLoaded: CanActivateFn = async () => {
  const lang = inject(LanguageService);
  await Promise.all([lang.loadFeature('employees'), lang.loadFeature('appointments')]);
  return true;
};

/**
 * Redirect an old record sub-path to its new home, keeping the employee id.
 *
 * Built from the URL being navigated (Router.currentNavigation()): the last
 * segment is swapped (/employees/42/leave -> /employees/42/time-pay) and the
 * query params are merged over whatever the old link carried. A plain relative
 * redirect string was tried first and drops the query string, which is where the
 * section lives. Falls back to that string if no navigation is in flight.
 * Exported for the route spec, which pins every target.
 */
export function redirectTo(path: string, query: Record<string, string>): RedirectFunction {
  return () => {
    const router = inject(Router);
    const tree = router.currentNavigation()?.extractedUrl;
    const segments = tree?.root.children['primary']?.segments.map(s => s.path);
    if (!tree || !segments?.length) {
      return `${path}?${new URLSearchParams(query).toString()}`;
    }
    return router.createUrlTree(['/', ...segments.slice(0, -1), path], {
      queryParams: { ...tree.queryParams, ...query },
    });
  };
}

export const EMPLOYEES_ROUTES: Routes = [
  {
    path: '',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { permissionPath: 'employeeSecurity.actions.view' },
    loadComponent: () =>
      import('./pages/employees-list/employees-list.component').then(m => m.EmployeesListComponent),
  },
  {
    path: 'access-requests',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { permissionPath: 'privilegeSecurity.actions.view' },
    loadComponent: () =>
      import('./pages/access-requests/access-requests.component').then(m => m.AccessRequestsComponent),
  },
  {
    path: 'privileges',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { permissionPath: 'privilegeSecurity.actions.view' },
    loadComponent: () =>
      import('./pages/privileges-list/privileges-list.component').then(m => m.PrivilegesListComponent),
  },
  {
    // Declared before `privileges/:id` so the deeper `.../dashboard` path wins.
    path: 'privileges/:id/dashboard',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { permissionPath: 'privilegeSecurity.actions.add.access' },
    loadComponent: () =>
      import('./pages/privilege-dashboard/privilege-dashboard.component').then(m => m.PrivilegeDashboardComponent),
  },
  {
    path: 'privileges/:id',
    canActivate: [translationsLoaded, privilegeGuard],
    canDeactivate: [unsavedChangesGuard],
    data: { pageWidth: 'form', permissionPath: 'privilegeSecurity.actions.add.access' },
    loadComponent: () =>
      import('./pages/privilege-form/privilege-form.component').then(m => m.PrivilegeFormComponent),
  },
  {
    path: 'attendance',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { permissionPath: 'employeeAttendenceSecurity.actions.view' },
    loadComponent: () =>
      import('./pages/attendance-list/attendance-list.component').then(m => m.AttendanceListComponent),
  },
  {
    path: 'attendance/:id',
    canActivate: [translationsLoaded, privilegeGuard],
    canDeactivate: [unsavedChangesGuard],
    data: { pageWidth: 'form', permissionPath: 'employeeAttendenceSecurity.actions.view' },
    loadComponent: () =>
      import('./pages/attendance-form/attendance-form.component').then(m => m.AttendanceFormComponent),
  },
  {
    path: 'schedule',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { permissionPath: 'employeeScheduleSecurity.actions.view' },
    loadComponent: () =>
      import('./pages/employee-schedule/employee-schedule.component').then(m => m.EmployeeScheduleComponent),
  },
  {
    // Holiday calendars — the last piece of Leave. Gated on the same view
    // grant as leave itself: a calendar is leave configuration, and someone
    // who may not see leave has no reason to see which days are public
    // holidays for every branch.
    path: 'holiday-calendars',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { pageWidth: 'form', permissionPath: 'employeeLeaveSecurity.actions.view' },
    loadComponent: () =>
      import('./pages/holiday-calendars/holiday-calendars.component')
        .then(m => m.HolidayCalendarsComponent),
  },
  {
    // The company's own list of leave types and entitlements. Country rules
    // supply the starting values; HR with the leave EDIT grant changes them.
    // Default-deny (`hrPrivilegeGuard`), like GOSI: this edits what every
    // employee is entitled to.
    path: 'payroll-run',
    canActivate: [translationsLoaded, hrPrivilegeGuard],
    data: { hrGroup: 'employeePayrollSecurity', hrAction: 'viewPay' },
    loadComponent: () =>
      import('./pages/payroll-run/payroll-run.component').then(m => m.PayrollRunComponent),
  },
  {
    // A payout pays out commission, tips or both, so either feature opens it.
    path: 'payouts',
    canActivate: [translationsLoaded, employeeEarningsGuard, privilegeGuard],
    data: { earningsFeature: ['commission', 'tips'], permissionPath: 'employeePayoutSecurity.actions.view' },
    loadComponent: () =>
      import('./pages/employee-payouts-list/employee-payouts-list.component').then(m => m.EmployeePayoutsListComponent),
  },
  {
    path: 'payouts/view/:id',
    canActivate: [translationsLoaded, employeeEarningsGuard, privilegeGuard],
    data: { pageWidth: 'form', earningsFeature: ['commission', 'tips'], permissionPath: 'employeePayoutSecurity.actions.view' },
    loadComponent: () =>
      import('./pages/employee-payout-view/employee-payout-view.component').then(m => m.EmployeePayoutViewComponent),
  },
  {
    path: 'payouts/:id',
    canActivate: [translationsLoaded, employeeEarningsGuard, privilegeGuard],
    canDeactivate: [unsavedChangesGuard],
    data: { pageWidth: 'form', earningsFeature: ['commission', 'tips'], permissionPath: 'employeePayoutSecurity.actions.add' },
    loadComponent: () =>
      import('./pages/employee-payout-form/employee-payout-form.component').then(m => m.EmployeePayoutFormComponent),
  },
  {
    path: 'tips',
    canActivate: [translationsLoaded, employeeEarningsGuard, privilegeGuard],
    data: { pageWidth: 'form', earningsFeature: 'tips', permissionPath: 'tipsSecurity.actions.view' },
    loadComponent: () =>
      import('./pages/employee-tips/employee-tips.component').then(m => m.EmployeeTipsComponent),
  },
  {
    path: 'leave-types',
    canActivate: [translationsLoaded, hrPrivilegeGuard],
    data: { pageWidth: 'form', hrGroup: 'employeeLeaveSecurity', hrAction: 'edit' },
    loadComponent: () =>
      import('./pages/leave-types/leave-types.component').then(m => m.LeaveTypesComponent),
  },
  {
    // GOSI (Bahrain social insurance) contribution-rate & tier-3 gratuity
    // policy storage. Company-wide statutory configuration, not personal
    // employee data, so it lives as a standalone employees page rather than
    // an employee-record tab. Gated like the other HR modules on
    // `hrPrivilegeGuard` (default-deny) — see hr-privilege.ts — because
    // `employeeGosiSecurity` has no `access` filled in by default and a
    // `privilegeGuard` (default-allow) gate would show the page to everyone
    // while every request inside it was refused by the API.
    path: 'gosi-settings',
    canActivate: [translationsLoaded, hrPrivilegeGuard],
    data: { hrGroup: 'employeeGosiSecurity', hrAction: 'view' },
    loadComponent: () =>
      import('./pages/gosi-settings/gosi-settings.component').then(m => m.GosiSettingsComponent),
  },
  {
    // Services × staff capability matrix for Appointments — lives under
    // Employees (not Appointments) because it's staff configuration, same
    // as schedule/attendance. Gated on Appointments' own `serviceTeam`
    // action rather than an employees privilege.
    path: 'service-team',
    canActivate: [serviceTeamTranslationsLoaded, privilegeGuard],
    data: { pageWidth: 'form', permissionPath: 'salonSecurity.actions.serviceTeam.access' },
    loadComponent: () =>
      import('./pages/service-team/service-team.component').then(m => m.ServiceTeamComponent),
  },
  { data: { pageWidth: 'form' },
    path: 'my-account',
    canActivate: [translationsLoaded],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/my-account/my-account.component').then(m => m.MyAccountComponent),
  },
  {
    // The page for ONE asset's acknowledgement. No HR grant guard on purpose: the
    // id names an assignment, not an employee, so "is this the subject" cannot be
    // known here. The server answers who may read and who may sign (`canSign`),
    // and refuses anyone who is neither the subject nor a viewer.
    path: 'acknowledgements/:assignmentId',
    canActivate: [translationsLoaded],
    data: { pageWidth: 'form' },
    loadComponent: () =>
      import('./pages/asset-acknowledgement/asset-acknowledgement.component')
        .then(m => m.AssetAcknowledgementComponent),
  },
  {
    path: 'invitation/:id',
    canActivate: [translationsLoaded, privilegeGuard],
    canDeactivate: [unsavedChangesGuard],
    data: { pageWidth: 'form', permissionPath: 'employeeInvitationSecurity.actions.add.access' },
    loadComponent: () =>
      import('./pages/employee-invitation/employee-invitation.component').then(m => m.EmployeeInvitationComponent),
  },
  {
    /**
     * View employee: read-only record page in the customer-view layout (rail,
     * header, cards). Additional to the form; the list still opens the form.
     * Two segments, so it cannot be mistaken for `:id`.
     */
    path: 'view/:id',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { pageWidth: 'bleed', permissionPath: 'employeeSecurity.actions.view' },
    loadComponent: () =>
      import('./pages/employee-view/employee-view.component').then(m => m.EmployeeViewComponent),
  },
  {
    /**
     * Creating an employee, declared BEFORE `:id` so the literal wins the
     * match. It bypasses the record shell entirely: there is no record yet, so
     * a tab strip would point at tabs that cannot load. The single-page form
     * supplies its own header instead.
     */
    path: 'new',
    canActivate: [translationsLoaded, privilegeGuard],
    canDeactivate: [unsavedChangesGuard],
    data: { pageWidth: 'form', permissionPath: 'employeeSecurity.actions.add.access' },
    loadComponent: () =>
      import('./pages/employee-form/employee-form.component').then(m => m.EmployeeFormComponent),
  },
  {
    /**
     * The employee record. `:id` gained children in HR phase 2 — the shell
     * renders a tab strip and an outlet.
     *
     * The DEFAULT CHILD is now the read-only overview rather than the form:
     * opening a person is far more often a lookup than an edit, and each
     * overview card's pencil opens `edit?section=…` for the one section it
     * owns. `/employees/:id` therefore still resolves for every existing link
     * and bookmark — it just answers with the record instead of a form.
     *
     * `unsavedChangesGuard` sits on the `edit` child, deliberately. On the
     * parent it would fire when switching tabs — which is not leaving the
     * record, so prompting there is noise. On the child it fires exactly when
     * the form is dirty and the user navigates away from it, including to
     * another tab, which is the case worth interrupting.
     */
    path: ':id',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { pageWidth: 'form', permissionPath: 'employeeSecurity.actions.add.access' },
    loadComponent: () =>
      import('./pages/employee-record/employee-record.component').then(m => m.EmployeeRecordComponent),
    children: [
      {
        // Opening a person goes straight to the (tabbed) form — no read-only
        // overview page in between. The overview component is kept but unrouted.
        path: '',
        pathMatch: 'full',
        redirectTo: 'edit',
      },
      { data: { pageWidth: 'form' },
        // The form, reached from an overview pencil. `?section=` narrows it to
        // one card; without it the whole form renders, which is what a direct
        // link or a bookmark to `/employees/:id/edit` still gets.
        path: 'edit',
        canDeactivate: [unsavedChangesGuard],
        loadComponent: () =>
          import('./pages/employee-form/employee-form.component').then(m => m.EmployeeFormComponent),
      },
      /**
       * HR module tabs land here, one per commit, each alongside its component
       * and its entry flipped to `ready` in employee-record.component.ts.
       *
       * They are guarded with `hrPrivilegeGuard`, NOT `privilegeGuard`: the
       * latter is default-allow and would admit everyone to routes whose every
       * request the API refuses. See features/employees/hr-privilege.ts.
       *
       * The guard is a backstop for a typed or bookmarked URL — the primary
       * control is that the tab is absent from the strip for anyone without the
       * grant.
       */
      {
        // Time & Pay: Leave, Payroll and End of Service as sections. Opens on ANY
        // of their grants (`hrAny`, derived from the same config the tab strip
        // uses); the subject also gets in through Leave's self entry. The page
        // shows only the sections the viewer may see.
        path: 'time-pay',
        canActivate: [hrPrivilegeGuard],
        data: { hrAny: hrAnyEntries(tabByKey('time-pay')) },
        loadComponent: () =>
          import('./pages/employee-time-pay/employee-time-pay.component')
            .then(m => m.EmployeeTimePayComponent),
      },
      {
        // Performance: Evaluations, Training and Disciplinary. A viewer with no
        // performance grant (the subject) enters through Disciplinary's self
        // entry and sees that section only.
        path: 'performance',
        canActivate: [hrPrivilegeGuard],
        data: { hrAny: hrAnyEntries(tabByKey('performance')) },
        loadComponent: () =>
          import('./pages/employee-performance-tab/employee-performance-tab.component')
            .then(m => m.EmployeePerformanceTabComponent),
      },
      // ── Old per-module paths, redirected to where the section now lives ──────
      { path: 'assets', pathMatch: 'full', redirectTo: redirectTo('edit', { view: 'employment', focus: 'assets' }) },
      { path: 'leave', pathMatch: 'full', redirectTo: redirectTo('time-pay', { view: 'leave' }) },
      { path: 'payroll', pathMatch: 'full', redirectTo: redirectTo('time-pay', { view: 'payroll' }) },
      { path: 'end-of-service', pathMatch: 'full', redirectTo: redirectTo('time-pay', { view: 'end-of-service' }) },
      { path: 'disciplinary', pathMatch: 'full', redirectTo: redirectTo('performance', { view: 'disciplinary' }) },
    ],
  },
];
