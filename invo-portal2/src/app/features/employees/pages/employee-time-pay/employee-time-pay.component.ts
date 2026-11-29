import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';

import { HrSectionTab, HrSectionTabsComponent } from '../../components/hr-section-tabs/hr-section-tabs.component';
import { tabByKey, visibleSections } from '../../hr-tab-sections';
import { injectHrVisibility } from '../../hr-visibility';
import { EmployeeEosComponent } from '../employee-eos/employee-eos.component';
import { EmployeeLeaveComponent } from '../employee-leave/employee-leave.component';
import { EmployeePayrollComponent } from '../employee-payroll/employee-payroll.component';

/**
 * Time & Pay — Leave, Payroll and End of Service as sections of one record tab.
 *
 * Which sections show is `visibleSections` over the shared config (flag + grant,
 * subject allowed on Leave), the same function the record shell uses for the
 * tab itself. `?view=` picks the section; the default is the first visible one.
 * The employee id comes from the parent `:id` route once, and is passed down.
 */
@Component({
  selector: 'app-employee-time-pay',
  standalone: true,
  imports: [HrSectionTabsComponent, EmployeeLeaveComponent, EmployeePayrollComponent, EmployeeEosComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './employee-time-pay.component.html',
  styleUrl: './employee-time-pay.component.scss',
})
export class EmployeeTimePayComponent {
  private readonly route = inject(ActivatedRoute);

  readonly employeeId = toSignal(
    (this.route.parent ?? this.route).paramMap.pipe(map(p => p.get('id') ?? '0')),
    { initialValue: (this.route.parent ?? this.route).snapshot.paramMap.get('id') ?? '0' },
  );

  private readonly visibility = injectHrVisibility(this.employeeId);

  readonly sections = computed(() => visibleSections(tabByKey('time-pay'), this.visibility()));
  readonly sectionTabs = computed<HrSectionTab[]>(() =>
    this.sections().map(s => ({ key: s.key, label: s.labelKey })));

  /** The active section key, written by the sub-tab bar from `?view=`. */
  readonly view = signal<string | null>(null);

}
