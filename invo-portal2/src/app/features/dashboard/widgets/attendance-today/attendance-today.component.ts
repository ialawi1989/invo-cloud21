import {
  ChangeDetectionStrategy, Component, computed, inject, input,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { DashboardService } from '../../services/dashboard.service';
import { DashboardScope, AttendanceToday } from '../../services/dashboard.types';
import { loadOnScope } from '../../services/load-on-scope';
import { WidgetFrameComponent } from '../../components/widget-frame/widget-frame.component';

const EMPTY: AttendanceToday = { present: 0, onShift: 0, absent: 0, total: 0 };

/**
 * Attendance today — present / on-shift / absent out of the team total, as of
 * now (ignores the date filter). The HR/manager "who's in today" glance; data
 * from `dashboard/attendanceToday`.
 */
@Component({
  selector: 'app-attendance-today-widget',
  standalone: true,
  imports: [CommonModule, TranslateModule, WidgetFrameComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './attendance-today.component.html',
  styleUrl: './attendance-today.component.scss',
})
export class AttendanceTodayWidgetComponent {
  private service = inject(DashboardService);

  readonly title = input.required<string>();
  readonly scope = input.required<DashboardScope>();

  readonly res = loadOnScope<AttendanceToday>(
    computed(() => this.scope()),
    (s) => this.service.attendanceToday(s.branchId),
    EMPTY,
  );
  readonly d = computed(() => this.res.data());
  readonly pct = computed(() => {
    const t = this.d().total;
    return t > 0 ? Math.round((this.d().present / t) * 100) : 0;
  });
}
