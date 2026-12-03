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
 * Company-wide KPI strip (super-admin only). Consolidates the period totals
 * across ALL branches — orders, net sales, discounts and returns — from the
 * existing `dashboard/BranchSales` endpoint (summed client-side). The owner's
 * single-glance health line, above any per-branch drill-down.
 */
@Component({
  selector: 'app-company-kpis-widget',
  standalone: true,
  imports: [CommonModule, TranslateModule, MycurrencyPipe, WidgetFrameComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './company-kpis.component.html',
  styleUrl: './company-kpis.component.scss',
})
export class CompanyKpisWidgetComponent {
  private service = inject(DashboardService);

  readonly title = input.required<string>();
  readonly scope = input.required<DashboardScope>();

  readonly res = loadOnScope<BranchSalesRow[]>(
    computed(() => this.scope()),
    (s) => this.service.branchSales(s, true),
    [],
  );

  readonly totals = computed(() => {
    const rows = this.res.data();
    return {
      orders:   rows.reduce((n, r) => n + r.numberOfInvoices, 0),
      netSales: rows.reduce((n, r) => n + r.netSales, 0),
      discount: rows.reduce((n, r) => n + r.discountTotal, 0),
      returns:  rows.reduce((n, r) => n + r.totalReturn, 0),
      branches: rows.length,
    };
  });
}
