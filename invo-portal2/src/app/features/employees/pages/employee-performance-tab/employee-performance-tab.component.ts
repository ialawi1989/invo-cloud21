import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';

import { HrSectionTab, HrSectionTabsComponent } from '../../components/hr-section-tabs/hr-section-tabs.component';
import { tabByKey, visibleSections } from '../../hr-tab-sections';
import { injectHrVisibility } from '../../hr-visibility';
import { EmployeeDisciplinaryService } from '../../services/employee-disciplinary.service';
import { EmployeeDisciplinaryComponent } from '../employee-disciplinary/employee-disciplinary.component';
import { EmployeeEvaluationsComponent } from '../employee-evaluations/employee-evaluations.component';
import { EmployeeTrainingComponent } from '../employee-training/employee-training.component';

/**
 * Performance — Evaluations, Training and Disciplinary as sections of one tab.
 *
 * A viewer with no performance grant (the subject, reading their own warnings)
 * sees only Disciplinary: `visibleSections` drops the two performance sections
 * and the bar disappears with fewer than two. The Disciplinary sub-tab carries
 * the record count, reported by the section itself (`countChange`) so it stays
 * current after a warning is issued or removed.
 */
@Component({
  selector: 'app-employee-performance-tab',
  standalone: true,
  imports: [HrSectionTabsComponent, EmployeeEvaluationsComponent, EmployeeTrainingComponent, EmployeeDisciplinaryComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './employee-performance-tab.component.html',
  styleUrl: './employee-performance-tab.component.scss',
})
export class EmployeePerformanceTabComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly disciplinary = inject(EmployeeDisciplinaryService);

  readonly employeeId = toSignal(
    (this.route.parent ?? this.route).paramMap.pipe(map(p => p.get('id') ?? '0')),
    { initialValue: (this.route.parent ?? this.route).snapshot.paramMap.get('id') ?? '0' },
  );

  private readonly visibility = injectHrVisibility(this.employeeId);

  readonly sections = computed(() => visibleSections(tabByKey('performance'), this.visibility()));

  /** Records on the Disciplinary sub-tab; null until the section has loaded. */
  readonly disciplinaryCount = signal<number | null>(null);

  constructor() {
    // The count is wanted before the sub-tab is opened, so fetch it up front
    // (what the record strip's badge used to do). Best-effort: a failure leaves
    // the sub-tab without a number rather than breaking anything.
    effect(() => {
      const id = this.employeeId();
      const shown = this.sections().some(s => s.key === 'disciplinary');
      if (!shown || !id || id === '0') { return; }
      untracked(() => {
        this.disciplinary.records(id)
          .then(rows => { if (id === this.employeeId()) this.disciplinaryCount.set(rows.length); })
          .catch(() => undefined);
      });
    });
  }

  readonly sectionTabs = computed<HrSectionTab[]>(() =>
    this.sections().map(s => ({
      key: s.key,
      label: s.labelKey,
      count: s.key === 'disciplinary' ? this.disciplinaryCount() : null,
    })));

  /** The active section key, written by the sub-tab bar from `?view=`. */
  readonly view = signal<string | null>(null);
}
