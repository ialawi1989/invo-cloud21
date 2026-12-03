import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, of, switchMap } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';

import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';

import { SparklineComponent } from '../../components/sparkline/sparkline.component';
import { WidgetFrameComponent } from '../../components/widget-frame/widget-frame.component';
import { DashboardService } from '../../services/dashboard.service';
import { loadOnScope } from '../../services/load-on-scope';
import { DashboardScope, DashboardSummary } from '../../services/dashboard.types';

const EMPTY: DashboardSummary = {
  costOfGoodsSold: { balance: 0, trail: [] },
  payable: { balance: 0, trail: [] },
  receivable: { balance: 0, trail: [] },
  netProfit: 0,
};

/**
 * Financial summary — three balances with six-month trend, plus net profit.
 *
 * The sparkline colour encodes trend direction (last vs first point), which is
 * a *status* signal, not a categorical one — so it uses the reserved good/bad
 * pair and never a series hue. The balance is always printed beside it, so the
 * colour is reinforcement rather than the sole carrier of meaning.
 */
@Component({
  selector: 'app-summary-blocks-widget',
  standalone: true,
  imports: [CommonModule, TranslateModule, MycurrencyPipe, WidgetFrameComponent, SparklineComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './summary-blocks.component.html',
  styleUrl: './summary-blocks.component.scss',
})
export class SummaryBlocksWidgetComponent {
  private service = inject(DashboardService);

  readonly title = input.required<string>();
  readonly scope = input.required<DashboardScope>();

  /** Reserved status colours — never reused as categorical series hues. */
  readonly UP = '#10b981';
  readonly DOWN = '#ef4444';

  private readonly res = loadOnScope(this.scope, (s) => this.service.summary(s), EMPTY);

  readonly loading = this.res.loading;
  readonly failed = this.res.failed;
  readonly data = this.res.data;

  readonly blocks = computed(() => {
    const d = this.data();
    const mk = (label: string, b: { balance: number; trail: number[] }) => ({
      label,
      balance: b.balance,
      trail: b.trail,
      trend: trendOf(b.trail),
    });
    return [
      { ...mk('DASHBOARD.COGS', d.costOfGoodsSold), tone: 'coral', icon: 'cogs' },
      { ...mk('DASHBOARD.PAYABLE', d.payable), tone: 'violet', icon: 'payable' },
      { ...mk('DASHBOARD.RECEIVABLE', d.receivable), tone: 'green', icon: 'receivable' },
    ];
  });

  /**
   * Branch-scoped but date-independent, so these ride their own stream keyed on
   * the branch alone — re-fetching them on every date change would be waste.
   */
  private readonly branch = computed(() => this.scope().branchId);
  readonly openInvoices = toSignal(
    toObservable(this.branch).pipe(
      switchMap((b) => this.service.openInvoicesCount(b).pipe(catchError(() => of(0)))),
    ), { initialValue: 0 });
  readonly openCashiers = toSignal(
    toObservable(this.branch).pipe(
      switchMap((b) => this.service.openCashiersCount(b).pipe(catchError(() => of(0)))),
    ), { initialValue: 0 });

  retry(): void { this.res.retry(); }
}

/** Direction of travel across the trail: positive = rising. */
function trendOf(trail: number[]): number {
  if (trail.length < 2) return 0;
  return trail[trail.length - 1] - trail[0];
}
