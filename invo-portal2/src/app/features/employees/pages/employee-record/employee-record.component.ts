import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  ActivatedRoute,
  NavigationEnd,
  Router,
  RouterLink,
  RouterOutlet,
} from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map, startWith } from 'rxjs';

import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { BreadcrumbsComponent } from '@shared/components/breadcrumbs/breadcrumbs.component';
import type { BreadcrumbItem } from '@shared/components/breadcrumbs/models/breadcrumbs.types';
import { EmployeeService } from '../../services/employee.service';
import { DropdownMenuBtnComponent, DropdownMenuBtnItem } from '@shared/components/dropdown-menu-btn/dropdown-menu-btn.component';
import { EmployeeLeaveService } from '../../services/employee-leave.service';
import { EmployeePayrollService } from '../../services/employee-payroll.service';
import { EmployeeEosService } from '../../services/employee-eos.service';
import type { EmployeeDetails } from '../../models/employee.types';
import type { EosRecord } from '../../services/employee-eos.types';
import { GuidedTourService } from '@shared/services/guided-tour.service';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { EMPLOYEE_TOUR_KEY, visibleTourSteps } from '../employee-form/utils/employee-form.tour';
import { AuthService } from '@core/auth/services/auth.service';

import { injectHrVisibility } from '../../hr-visibility';
import {
  HR_TAB_SECTIONS,
  HrTab,
  timePayNeedsSetup,
  visibleSections,
  visibleTabs,
} from '../../hr-tab-sections';

// The gating is pure data + functions in hr-tab-sections.ts; re-exported here
// because the shell is where it is consumed (and where its specs have always looked).
export { HR_TAB_SECTIONS, visibleSections, visibleTabs } from '../../hr-tab-sections';
export type RecordTab = HrTab;

/**
 * The employee record shell — the tab strip and the outlet its tabs render into.
 *
 * ── THE DEFAULT TAB IS TODAY'S FORM, AT TODAY'S URL ──────────────────────────
 * `/employees/:id` still renders the employee form, unchanged. It is now a
 * child route rather than the leaf, but the path is identical, so every
 * existing link, bookmark and redirect keeps working. Nothing about the profile
 * form changed in this commit.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * ── TABS ARE HIDDEN, NOT DISABLED ────────────────────────────────────────────
 * A tab someone may not open is absent, not greyed out. A disabled tab tells
 * them the feature exists and that they are excluded from it — which for
 * disciplinary records or salary is itself information, and for a merchant who
 * has not bought the module it is an advert they did not ask for.
 *
 * Two independent conditions, both required:
 *
 *   • the FEATURE FLAG — is the module sold to this company at all;
 *   • the GRANT — may this particular user see it.
 *
 * They are not the same question and either alone is the wrong gate. The grant
 * is checked with `hrGrantFor`, the explicit-grant helper, NOT with
 * `PrivilegeService.check()` — see hr-privilege.ts. Using `check()` here would
 * show every tab to everyone and every request inside would be refused.
 *
 * **Admins and super admins bypass the grant**, exactly as the server does.
 * That is correct, and it is also what hides a broken gate: anyone verifying
 * this must sign in as a non-admin holding a known grant.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * THREE TABS, SECTIONS INSIDE: Profile, Time & Pay, Performance. The HR modules
 * are sub-tabs (sections) of the last two; each section keeps its own flag and
 * grant, and a tab shows only while it has at least one visible section — see
 * hr-tab-sections.ts.
 *
 * New employees (`:id === 'new'`) get no tabs. There is no record to hang a
 * document or a leave request on until the profile has been saved once, and
 * offering the tabs would produce a set of screens that all fail the same way.
 */
@Component({
  selector: 'app-employee-record',
  standalone: true,
  imports: [CommonModule, RouterOutlet, RouterLink, TranslateModule, BreadcrumbsComponent, DropdownMenuBtnComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './employee-record.component.html',
  styleUrls: ['./employee-record.component.scss'],
})
export class EmployeeRecordComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly employees = inject(EmployeeService);
  private readonly translate = inject(TranslateService);

  private readonly leave = inject(EmployeeLeaveService);
  private readonly payroll = inject(EmployeePayrollService);
  private readonly eosSvc = inject(EmployeeEosService);
  private readonly tour = inject(GuidedTourService);
  private readonly toast = inject(ToastService);

  /** The employee shown in the persistent header. */
  readonly employee = signal<EmployeeDetails | null>(null);
  readonly recordName = computed(() => this.employee()?.name ?? '');

  /**
   * Raw setup state behind the Time & Pay dot. `undefined` = the section is not
   * offered so nothing was loaded; `null` = loaded and empty / not set up.
   * No count badges on the strip: counts live on the section sub-tabs.
   */
  private readonly leaveState = signal<{ annualEntitlementDays?: number | null } | null | undefined>(undefined);
  private readonly payrollState = signal<unknown | null | undefined>(undefined);
  private readonly eos = signal<EosRecord | null>(null);

  /**
   * Employment status chip, derived from data: Terminated once the exit is
   * finalised (or a termination date is on the record), Serving notice once
   * notice is given but the exit is not finalised, Active otherwise.
   */
  readonly status = computed<'active' | 'notice' | 'terminated'>(() => {
    const eos = this.eos();
    if (eos?.completedAt || this.employee()?.terminationDate) return 'terminated';
    if (eos?.noticeGivenDate) return 'notice';
    return 'active';
  });

  readonly primaryBranch = computed<string>(() => {
    const e = this.employee();
    if (!e) return '';
    const list = Array.isArray(e.branches) ? e.branches : [];
    return list.find((b: any) => b?.id === e.branchId)?.name ?? list[0]?.name ?? '';
  });

  readonly roleChips = computed<string[]>(() => {
    const e = this.employee();
    if (!e) return [];
    const keys: string[] = [];
    if (e.superAdmin) keys.push('EMPLOYEES.FORM.SUPER_ADMIN');
    if (e.admin) keys.push('EMPLOYEES.FORM.CLOUD_ADMIN');
    if (e.user) keys.push('EMPLOYEES.FORM.POS_USER');
    if (e.isDriver) keys.push('EMPLOYEES.FORM.IS_DRIVER');
    if (e.isSalesPerson) keys.push('EMPLOYEES.FORM.IS_SALES_PERSON');
    return keys;
  });

  /** Is the profile form (and so its tour anchors) the page on screen? */
  readonly tourAvailable = computed(() => {
    this.childSegment();
    const url = this.router.url;
    const seg = this.childSegment();
    return (seg === '' || seg === 'edit') && !/[?&]section=/.test(url);
  });

  async startTour(): Promise<void> {
    const shown = await this.tour.run(visibleTourSteps(), { tourKey: EMPLOYEE_TOUR_KEY });
    if (shown === 0) this.toast.error('EMPLOYEES.TOUR.NOTHING_TO_SHOW');
  }

  /** "email · branch · roles" under the name. */
  readonly metaLine = computed<string>(() => {
    const e = this.employee();
    if (!e) return '';
    const roles = this.roleChips().map((k) => this.translate.instant(k)).join(', ');
    return [e.email, this.primaryBranch(), roles].filter(Boolean).join(' · ');
  });

  /** Items behind the "more actions" button. Offboarding only if the tab exists. */
  readonly moreActions = computed<DropdownMenuBtnItem[]>(() => {
    const id = this.employeeId();
    if (!this.sectionKeys('time-pay').includes('end-of-service')) return [];
    return [{
      label: this.translate.instant('EMPLOYEES.START_OFFBOARDING'),
      click: () => void this.router.navigate(['/employees', id, 'time-pay'], { queryParams: { view: 'end-of-service' } }),
    }];
  });

  /** Arrow keys / Home / End move between tabs; Enter follows the link. */
  onTabKey(event: KeyboardEvent): void {
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    const nav = event.currentTarget as HTMLElement;
    const tabs = Array.from(nav.querySelectorAll<HTMLElement>('[role="tab"]'));
    if (!tabs.length) return;
    const rtl = getComputedStyle(nav).direction === 'rtl';
    const current = tabs.indexOf(document.activeElement as HTMLElement);
    let next = current < 0 ? 0 : current;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else {
      const step = (event.key === 'ArrowRight') !== rtl ? 1 : -1;
      next = (next + step + tabs.length) % tabs.length;
    }
    event.preventDefault();
    tabs[next].focus();
  }

  readonly initials = computed<string>(() => {
    const parts = this.recordName().trim().split(/\s+/).filter(Boolean);
    return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  });

  /** Dot on the Time & Pay tab: leave OR payroll not set up (only visible sections count). */
  readonly timePayDot = computed(() =>
    timePayNeedsSetup(this.sectionKeys('time-pay'), { leave: this.leaveState(), payroll: this.payrollState() }));

  needsSetup(tab: RecordTab): boolean {
    return tab.key === 'time-pay' && this.timePayDot();
  }

  /** Keys of the sections of a tab the viewer may see. */
  private sectionKeys(tab: RecordTab['key']): string[] {
    const def = HR_TAB_SECTIONS.find(t => t.key === tab);
    return def ? visibleSections(def, this.visibility()).map(s => s.key) : [];
  }

  readonly breadcrumbs = computed<BreadcrumbItem[]>(() => [
    { label: this.translate.instant('EMPLOYEES.DASHBOARD'), routerLink: '/dashboard' },
    { label: this.translate.instant('EMPLOYEES.TITLE'), routerLink: '/employees' },
    { label: this.recordName() || this.translate.instant('EMPLOYEES.FORM.EDIT_TITLE') },
  ]);

  constructor() {
    // Header + tab indicators. Re-run on every tab change so a count bumped on
    // one tab (a document added, a warning issued) is fresh when you return.
    effect(() => {
      const id = this.employeeId();
      this.childSegment();
      if (!id || id === '0' || id === 'new') { this.employee.set(null); return; }
      untracked(() => void this.loadMeta(id));
    });
  }

  private async loadMeta(id: string): Promise<void> {
    const keys = this.sectionKeys('time-pay');
    const has = (k: string) => keys.includes(k);
    const ok = <T>(p: Promise<T>) => p.catch(() => null as T | null);
    const [emp, leave, pay, eos] = await Promise.all([
      ok(this.employees.getOne(id)),
      has('leave') ? ok(this.leave.profile(id)) : Promise.resolve(undefined),
      has('payroll') ? ok(this.payroll.current(id)) : Promise.resolve(undefined),
      has('end-of-service') ? ok(this.eosSvc.get(id)) : Promise.resolve(null),
    ]);
    if (id !== this.employeeId()) return; // the user already moved on
    this.employee.set(emp ?? null);
    this.leaveState.set(leave as any);
    this.payrollState.set(pay);
    this.eos.set(eos);
  }

  /** The record being viewed. `'0'` means a new employee. */
  readonly employeeId = toSignal(
    this.route.paramMap.pipe(map(p => p.get('id') ?? '0')),
    { initialValue: this.route.snapshot.paramMap.get('id') ?? '0' },
  );

  readonly isNew = computed(() => this.employeeId() === 'new' || this.employeeId() === '0');

  /** Is this the signed-in employee's own record? Leave turns on this. */
  readonly isOwnRecord = computed(() => {
    const me = (this.auth.currentEmployee as any)?.id ?? null;
    return !!me && String(me) === String(this.employeeId());
  });

  /** The inputs to every visibility decision (flags + explicit grants + own-record). */
  readonly visibility = injectHrVisibility(this.employeeId);

  /** The tabs this user actually sees: Profile always, the rest while they keep a section. */
  readonly tabs = computed<RecordTab[]>(() => visibleTabs(HR_TAB_SECTIONS, this.visibility()));

  /**
   * Whether to show the strip at all.
   *
   * One tab is not a tab strip — if every HR module is off or ungranted, the
   * record looks exactly as it did before this commit rather than growing a
   * lone "Profile" tab that does nothing.
   */
  readonly showTabs = computed(() => this.tabs().length > 1);

  /** `routerLink` for a tab. The default child is the record URL itself. */
  linkFor(tab: RecordTab): unknown[] {
    return tab.path
      ? ['/employees', this.employeeId(), tab.path]
      : ['/employees', this.employeeId()];
  }

  // ── Which tab is current ─────────────────────────────────────────────────
  /**
   * The child segment after `/employees/:id`, or `''` at the record root.
   *
   * `routerLinkActive` cannot answer this on its own. The profile tab's URL is
   * a prefix of every other tab's, so it needs `exact: true` — but the profile
   * FORM now lives at `.../edit`, which `exact` does not match. The result was
   * a strip with nothing highlighted whenever the form was open: the user
   * could see seven tabs and no indication of where they were.
   *
   * Reading the segment directly answers both cases and keeps the rule in one
   * place instead of splitting it across seven template bindings.
   */
  private readonly childSegment = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.segmentFromUrl()),
      startWith(this.segmentFromUrl()),
    ),
    { initialValue: '' },
  );

  private segmentFromUrl(): string {
    const id = this.employeeId();
    if (!id) return '';
    const path = this.router.url.split('?')[0];
    const after = path.split(`/employees/${id}`)[1] ?? '';
    return after.replace(/^\//, '').split('/')[0] ?? '';
  }

  /**
   * Is this the tab on screen?
   *
   * `edit` counts as the profile tab: it is the profile form, reached from an
   * overview pencil, and the record has not changed underneath the user.
   */
  isActiveTab(tab: RecordTab): boolean {
    const seg = this.childSegment();
    return tab.path ? seg === tab.path : seg === '' || seg === 'edit';
  }
}
