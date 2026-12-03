import { Component, HostBinding, Input, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { NgApexchartsModule } from 'ng-apexcharts';
import { ProductsService, Last12MonthRow } from '../../../../../features/products/services/products.service';
import { VisibleDirective } from '../../../../directives/visible.directive';

/**
 * "Sales in last 12 months" — grouped bar (Sales / Returns) + net line overlay.
 * Uses ApexCharts for zoom, tooltips, responsive, RTL, and export.
 */
@Component({
  selector: 'app-sales-last-12-month',
  standalone: true,
  imports: [CommonModule, TranslateModule, NgApexchartsModule],
  hostDirectives: [VisibleDirective],
  templateUrl: './sales-last-12-month.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './sales-last-12-month.component.scss',
})
export class SalesLast12MonthComponent implements OnInit {
  @Input() productId: string | null = null;

  private svc = inject(ProductsService);
  private visibility = inject(VisibleDirective);

  hasLoaded = false;
  @HostBinding('class.loaded') get loadedClass() { return this.hasLoaded; }
  loading = signal(false);
  points  = signal<Last12MonthRow[]>([]);

  // ─── Chart config (populated after data loads) ─────────────
  chartSeries: any[] = [];
  chartOptions: any = {};
  chartXaxis: any = {};
  chartYaxis: any = {};
  chartTooltip: any = {};
  chartLegend: any = {};
  chartDataLabels: any = {};
  chartGrid: any = {};
  chartStroke: any = {};
  chartMarkers: any = {};
  chartColors: string[] = [];
  chartPlotOptions: any = {};

  ngOnInit(): void {
    this.visibility.visible.subscribe(() => {
      if (!this.hasLoaded) this.load();
    });
  }

  private async load(): Promise<void> {
    if (!this.productId) return;
    this.loading.set(true);
    try {
      const rows = await this.svc.getProductLast12MonthSales(this.productId);
      // Hide the chart entirely if there's no data or all values are zero.
      const hasData = rows.length > 0 && rows.some(r =>
        (Number(r.sales_amount) || 0) !== 0 ||
        (Number(r.return_amount) || 0) !== 0 ||
        (Number(r.net_amount) || 0) !== 0
      );
      this.points.set(hasData ? rows : []);
      if (hasData) this.buildChart(rows);
    } catch (e) {
      console.error('[sales-last-12-month] load failed', e);
    } finally {
      this.loading.set(false);
      this.hasLoaded = true;
    }
  }

  private buildChart(rows: Last12MonthRow[]): void {
    const categories   = rows.map(r => r.month_label);
    const salesAmounts  = rows.map(r => Number(r.sales_amount)  || 0);
    const returnAmounts = rows.map(r => Number(r.return_amount) || 0);
    const netAmounts    = rows.map(r => Number(r.net_amount)    || 0);

    this.chartSeries = [
      { name: 'Sales',   data: salesAmounts,  type: 'column' },
      { name: 'Returns', data: returnAmounts, type: 'column' },
      { name: 'Net',     data: netAmounts,    type: 'line'   },
    ];

    this.chartColors = ['#32acc1', '#f59e0b', '#0f172a'];

    this.chartOptions = {
      height: 380,
      type: 'line',
      toolbar: {
        show: true,
        offsetY: -8,
        tools: {
          download: true,
          selection: false,
          zoom: true,
          zoomin: true,
          zoomout: true,
          pan: false,
          reset: true,
        },
      },
      zoom: { enabled: true },
      fontFamily: 'Inter, sans-serif',
    };

    this.chartPlotOptions = {
      bar: {
        columnWidth: '55%',
        borderRadius: 3,
      },
    };

    this.chartStroke = {
      width: [0, 0, 3],
      curve: 'smooth',
    };

    this.chartMarkers = {
      size: [0, 0, 5],
      hover: { size: 7 },
    };

    this.chartXaxis = {
      categories,
      labels: {
        rotate: -45,
        style: { fontSize: '11px', colors: '#64748b' },
      },
    };

    this.chartYaxis = {
      labels: {
        style: { fontSize: '11px', colors: '#64748b' },
        formatter: (v: number) => this.formatShort(v),
      },
    };

    this.chartTooltip = {
      shared: true,
      intersect: false,
      y: {
        formatter: (v: number) => v?.toFixed(2) ?? '0',
      },
    };

    this.chartLegend = {
      position: 'top',
      horizontalAlign: 'left',
      fontSize: '12px',
      fontWeight: 500,
      labels: { colors: '#475569' },
      markers: {
        width: 10,
        height: 10,
        radius: 3,
        offsetX: -2,
      },
      itemMargin: {
        horizontal: 12,
        vertical: 4,
      },
    };

    this.chartDataLabels = { enabled: false };

    this.chartGrid = {
      borderColor: '#f1f5f9',
      row: {
        colors: ['#f8fafc', 'transparent'],
        opacity: 0.5,
      },
    };
  }

  private formatShort(v: number): string {
    if (v >= 1_000_000) return (v / 1_000_000).toFixed(1) + 'M';
    if (v >= 1_000)     return (v / 1_000).toFixed(1)     + 'K';
    return v.toFixed(0);
  }
}
