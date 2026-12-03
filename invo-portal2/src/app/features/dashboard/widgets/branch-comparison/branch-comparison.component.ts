import {
  ChangeDetectionStrategy, Component, computed, inject, input,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { DashboardService } from '../../services/dashboard.service';
import { DashboardScope, BranchSalesRow } from '../../services/dashboard.types';
import { loadOnScope } from '../../services/load-on-scope';
import { WidgetFrameComponent } from '../../components/widget-frame/widget-frame.component';

/**
 * Branch comparison — net sales, invoice count and share per branch for the
 * selected period, ranked. The all-branches view managers and owners ask for;
 * data comes from the existing `dashboard/BranchSales` endpoint.
 */
@Component({
  selector: 'app-branch-comparison-widget',
  standalone: true,
  imports: [CommonModule, TranslateModule, MycurrencyPipe, WidgetFrameComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './branch-comparison.component.html',
  styleUrl: './branch-comparison.component.scss',
})
export class BranchComparisonWidgetComponent {
  private service = inject(DashboardService);

  readonly title = input.required<string>();
  readonly scope = input.required<DashboardScope>();

  readonly res = loadOnScope<BranchSalesRow[]>(
    computed(() => this.scope()),
    (s) => this.service.branchSales(s, true),
    [],
  );

  /** Ranked by net sales, highest first. */
  readonly rows = computed(() =>
    [...this.res.data()].sort((a, b) => b.netSales - a.netSales));

  readonly isEmpty = computed(() => this.res.data().length === 0);
}
