import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import {
  SegmentedToggleComponent,
  SegmentedToggleOption,
} from '@shared/components/segmented-toggle/segmented-toggle.component';

import { DashChartComponent } from '../../components/dash-chart/dash-chart.component';
import { KpiTileComponent } from '../../components/kpi-tile/kpi-tile.component';
import { WidgetFrameComponent } from '../../components/widget-frame/widget-frame.component';
import { DashboardService } from '../../services/dashboard.service';
import { loadOnScope } from '../../services/load-on-scope';
import { DashboardScope, PaymentsFlow } from '../../services/dashboard.types';

const EMPTY: PaymentsFlow = {
  openingBalance: 0, incoming: 0, outgoing: 0, closingBalance: 0, points: [],
};

type Channel = 'all' | 'cash' | 'bank';

/**
 * Payments flow — opening/closing balances with monthly cash and bank movement.
 *
 * The cash/bank filter uses the shared segmented toggle rather than the legacy
 * hand-rolled pill strip, so it behaves like every other filter in the app.
 */
@Component({
  selector: 'app-payments-flow-widget',
  standalone: true,
  imports: [
    CommonModule, TranslateModule, MycurrencyPipe,
    WidgetFrameComponent, KpiTileComponent, DashChartComponent, SegmentedToggleComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MycurrencyPipe],
  templateUrl: './payments-flow.component.html',
  styleUrl: './payments-flow.component.scss',
})
export class PaymentsFlowWidgetComponent {
  private service = inject(DashboardService);
  private currency = inject(MycurrencyPipe);

  readonly title = input.required<string>();
  readonly scope = input.required<DashboardScope>();

  readonly channel = signal<Channel>('all');
  readonly channels: SegmentedToggleOption<Channel>[] = [
    { value: 'all',  label: 'DASHBOARD.CHANNEL_ALL' },
    { value: 'cash', label: 'DASHBOARD.CHANNEL_CASH' },
    { value: 'bank', label: 'DASHBOARD.CHANNEL_BANK' },
  ];

  private readonly res = loadOnScope(this.scope, (s) => this.service.paymentsFlow(s), EMPTY);

  readonly loading = this.res.loading;
  readonly failed = this.res.failed;
  readonly data = this.res.data;
  readonly isEmpty = computed(() => this.data().points.length === 0);

  readonly categories = computed(() => this.data().points.map((p) => p.label));

  /** The channel filter is a client-side view of data already fetched. */
  readonly series = computed(() => {
    const pts = this.data().points;
    const cash = { name: 'Cash', data: pts.map((p) => p.cash) };
    const bank = { name: 'Bank', data: pts.map((p) => p.bank) };
    switch (this.channel()) {
      case 'cash': return [cash];
      case 'bank': return [bank];
      default:     return [cash, bank];
    }
  });

  fmt = (v: number) => String(this.currency.transform(v));

  /** Period bounds, formatted for the opening/closing captions. */
  readonly fromLabel = computed(() => fmtDate(this.scope().from));
  readonly toLabel = computed(() => fmtDate(this.scope().to));

  retry(): void { this.res.retry(); }
}

/** '01 Jul 2026' — the form legacy used in these captions. */
function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}
