import {
  ChangeDetectionStrategy, Component, computed, inject, input,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { DashboardService } from '../../services/dashboard.service';
import { DashboardScope } from '../../services/dashboard.types';
import { loadOnScope } from '../../services/load-on-scope';
import { WidgetFrameComponent } from '../../components/widget-frame/widget-frame.component';

/**
 * Live operations — as-of-now counts of open orders and open cashier sessions.
 * Both ignore the date filter (`scope: 'global'`); they answer "what's live
 * right now" for cashiers, waiters and supervisors. Data from the existing
 * `dashboard/getOpenInvoices` + `dashboard/numberOfOpenCashiers` endpoints.
 */
@Component({
  selector: 'app-live-operations-widget',
  standalone: true,
  imports: [CommonModule, TranslateModule, WidgetFrameComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './live-operations.component.html',
  styleUrl: './live-operations.component.scss',
})
export class LiveOperationsWidgetComponent {
  private service = inject(DashboardService);

  readonly title = input.required<string>();
  readonly scope = input.required<DashboardScope>();

  readonly openOrders = loadOnScope<number>(
    computed(() => this.scope()),
    (s) => this.service.openInvoicesCount(s.branchId),
    0,
  );
  readonly openCashiers = loadOnScope<number>(
    computed(() => this.scope()),
    (s) => this.service.openCashiersCount(s.branchId),
    0,
  );

  readonly loading = computed(() => this.openOrders.loading() || this.openCashiers.loading());
  readonly failed  = computed(() => this.openOrders.failed() && this.openCashiers.failed());
  retry(): void { this.openOrders.retry(); this.openCashiers.retry(); }
}
