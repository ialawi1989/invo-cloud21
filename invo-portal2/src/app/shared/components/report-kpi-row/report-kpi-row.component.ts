import { Component, input, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { MynumberPipe } from '@core/pipes/mynumber.pipe';
import { ReportKpi } from '../../../features/reports/models/report.model';

/**
 * Stat-tile row shown above a report's table — an enhancement over the legacy
 * system, which rendered only raw tables. Values are pre-computed by the
 * service (summed across rows or read from `totals`).
 */
@Component({
  selector: 'app-report-kpi-row',
  standalone: true,
  imports: [CommonModule, TranslateModule, MycurrencyPipe, MynumberPipe],
  templateUrl: './report-kpi-row.component.html',
  // A custom element is `display: inline` by default; the tile row is a block.
  host: { style: 'display: block' },
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './report-kpi-row.component.scss',
})
export class ReportKpiRowComponent {
  kpis = input<ReportKpi[]>([]);
  /** A fixed number of tiles per row on wide screens (2 on tablets, 1 on phones); default: as many as fit. */
  columns = input<number | null>(null);
  abs(n: number): number { return Math.abs(n); }
}
