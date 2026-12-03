import { HelpHintComponent } from '@shared/components/help-hint/help-hint.component';
import { Component, computed, inject, input, output, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { MynumberPipe } from '@core/pipes/mynumber.pipe';
import { RouterLink } from '@angular/router';
import { ReportCellLink, ReportColumn, ReportLinkContext, ReportTable } from '../../models/report.model';
import { ReportEmptyComponent } from '../report-empty/report-empty.component';

/**
 * Generic renderer for a normalized `ReportTable`. Handles value formatting
 * (currency via `mycurrency`, numbers, percent, date), an optional totals
 * footer, client-side sorting, and RTL-safe alignment. One table for every
 * report — replaces ~90 bespoke tables in the legacy system.
 */
@Component({
  selector: 'app-report-data-table',
  standalone: true,
  imports: [HelpHintComponent, ReportEmptyComponent, CommonModule, TranslateModule, MycurrencyPipe, MynumberPipe, RouterLink],
  templateUrl: './report-data-table.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './report-data-table.component.scss',
})
export class ReportDataTableComponent {
  table = input.required<ReportTable>();
  /** The period and branches a linked cell carries to the report it opens. */
  linkContext = input<ReportLinkContext>({});

  /** Emits when the user sorts (report-view may push it to the URL/backend). */
  sortChange = output<{ key: string; direction: 'asc' | 'desc' } | null>();

  sortKey = signal<string | null>(null);
  sortDir = signal<'asc' | 'desc'>('asc');

  columns = computed(() => this.table().columns);

  /** Client-side sorted rows (backend sort can override by pre-sorting). */
  rows = computed(() => {
    const key = this.sortKey();
    const rows = this.table().rows;
    if (!key) return rows;
    const dir = this.sortDir() === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const av = a[key], bv = b[key];
      const an = Number(av), bn = Number(bv);
      const numeric = !isNaN(an) && !isNaN(bn) && av !== '' && bv !== '';
      if (numeric) return (an - bn) * dir;
      return String(av ?? '').localeCompare(String(bv ?? '')) * dir;
    });
  });

  onSort(col: ReportColumn): void {
    if (this.sortKey() === col.key) {
      if (this.sortDir() === 'asc') {
        this.sortDir.set('desc');
      } else {
        this.sortKey.set(null); // third click clears
        this.sortChange.emit(null);
        return;
      }
    } else {
      this.sortKey.set(col.key);
      this.sortDir.set('asc');
    }
    this.sortChange.emit({ key: col.key, direction: this.sortDir() });
  }

  /** Where a cell links to, when its column has a link and the row has something to open. */
  linkOf(row: Record<string, any>, col: ReportColumn): ReportCellLink | null {
    return col.link && row[col.key] ? col.link(row, this.linkContext()) : null;
  }

  private translate = inject(TranslateService);
  /** A status-like code through its translation (`col.i18n` + code); the code itself when nothing is translated. */
  translateCode(col: ReportColumn, v: unknown): string {
    const key = `${col.i18n}${v}`;
    const t = this.translate.instant(key);
    return t === key ? String(v) : t;
  }

  cellValue(row: Record<string, any>, col: ReportColumn): any {
    return row[col.key];
  }

  isEmpty = computed(() => this.table().rows.length === 0);
}
