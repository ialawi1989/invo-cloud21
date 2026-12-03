import { Component, ElementRef, HostBinding, HostListener, Input, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { NgApexchartsModule } from 'ng-apexcharts';
import { MycurrencyPipe, MynumberPipe } from '../../../../core/pipes';
import { ProductsService, ProductMovementPage, ProductMovementRow } from '../../../../features/products/services/products.service';
import { getTransactionRoute, LINKED_TYPES } from '../../../utils/linked-types';
import { VisibleDirective } from '../../../directives/visible.directive';
import { DatePickerComponent, DateRange, DatePreset } from '../../datepicker';
import { BranchConnectionService, BranchConnection } from '../../../../core/layout/services/branch.service';

/**
 * Paginated product-movement table for the Product Movement tab.
 * Self-loads via IntersectionObserver. Supports branch + date-range filters.
 */
@Component({
  selector: 'app-product-movement',
  standalone: true,
  imports: [CommonModule, TranslateModule, DatePipe, MycurrencyPipe, MynumberPipe, DatePickerComponent, NgApexchartsModule],
  hostDirectives: [VisibleDirective],
  templateUrl: './product-movement.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './product-movement.component.scss',
})
export class ProductMovementComponent implements OnInit {
  @Input() productId: string | null = null;
  @Input() pageLimit = 15;

  private svc = inject(ProductsService);
  private visibility = inject(VisibleDirective);
  private branchSvc = inject(BranchConnectionService);
  private host = inject(ElementRef<HTMLElement>);

  hasLoaded = false;
  @HostBinding('class.loaded') get loadedClass() { return this.hasLoaded; }

  loading = signal(false);
  pageNum = signal(1);
  page    = signal<ProductMovementPage | null>(null);

  // ─── Chart config (populated when records load) ───────────────────
  chartSeries: any[] = [];
  chartOptions: any = {};
  chartXaxis: any = {};
  chartYaxis: any[] = [];
  chartTooltip: any = {};
  chartLegend: any = {};
  chartDataLabels: any = {};
  chartGrid: any = {};
  chartStroke: any = {};
  chartMarkers: any = {};
  chartColors: string[] = [];
  chartPlotOptions: any = {};

  /** Client-side branch filter applied to chart + metrics ('all' = no filter). */
  chartBranchFilter = signal<string>('all');

  /** Records sorted chronologically (oldest → newest). */
  private chronoRecords = computed<ProductMovementRow[]>(() => {
    const rows = this.page()?.records ?? [];
    return [...rows].sort((a, b) => {
      const ta = new Date(a.createdAt ?? 0).getTime();
      const tb = new Date(b.createdAt ?? 0).getTime();
      return ta - tb;
    });
  });

  /** Unique branch names present in the current page. */
  availableBranches = computed<string[]>(() => {
    const set = new Set<string>();
    for (const r of this.page()?.records ?? []) {
      if (r.branchName) set.add(r.branchName);
    }
    return Array.from(set).sort();
  });

  /** Records visible to the chart + metrics — filtered by `chartBranchFilter`. */
  private chartRecords = computed<ProductMovementRow[]>(() => {
    const filter = this.chartBranchFilter();
    const rows = this.chronoRecords();
    if (filter === 'all') return rows;
    return rows.filter(r => r.branchName === filter);
  });

  /** 4 KPI metrics — recomputed when filter or data changes. */
  metrics = computed(() => {
    const rows = this.chartRecords();
    if (!rows.length) {
      return { startBalance: 0, endBalance: 0, netMovement: 0, costImpact: 0 };
    }
    const startBalance = Number(rows[0].qtyBalance ?? 0);
    const endBalance   = Number(rows[rows.length - 1].qtyBalance ?? 0);
    const netMovement  = endBalance - startBalance;
    const costImpact   = rows.reduce((s, r) => s + Number(r.cost ?? 0), 0);
    return { startBalance, endBalance, netMovement, costImpact };
  });

  trendOf(v: number): 'up' | 'down' | 'neutral' {
    if (!v) return 'neutral';
    return v > 0 ? 'up' : 'down';
  }


  // ─── Filters ──────────────────────────────────────────────────────
  dateRange = signal<DateRange | null>(this.defaultRange());
  selectedBranches = signal<string[]>([]);
  branchMenuOpen = signal(false);

  /**
   * Quick-pick presets shown in the date-picker sidebar. Each `range` is a
   * thunk so values like "Today" stay accurate every time the panel opens.
   */
  datePresets: DatePreset[] = [
    { label: 'Today',         range: () => this.preset(0, 0)                          },
    { label: 'Yesterday',     range: () => this.preset(-1, -1)                        },
    { label: 'Last 7 days',   range: () => this.preset(-6, 0)                         },
    { label: 'Last 30 days',  range: () => this.preset(-29, 0)                        },
    { label: 'This month',    range: () => this.presetMonth(0)                        },
    { label: 'Last month',    range: () => this.presetMonth(-1)                       },
    { label: 'This year',     range: () => this.presetYear(0)                         },
    { label: 'Year to date',  range: () => ({ start: this.startOfYear(), end: this.startOfDay(new Date()) }) },
  ];

  private startOfDay(d: Date): Date {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  }

  private endOfDay(d: Date): Date {
    const x = new Date(d);
    x.setHours(23, 59, 59, 999);
    return x;
  }

  private startOfYear(): Date {
    const now = new Date();
    return new Date(now.getFullYear(), 0, 1);
  }

  /** Range relative to today, in whole days. `(0, 0)` = today; `(-6, 0)` = last 7 days. */
  private preset(startOffsetDays: number, endOffsetDays: number): DateRange {
    const now = new Date();
    const start = new Date(now); start.setDate(now.getDate() + startOffsetDays);
    const end   = new Date(now); end.setDate(now.getDate() + endOffsetDays);
    return { start: this.startOfDay(start), end: this.endOfDay(end) };
  }

  /** Whole-month range: `(0)` = this month, `(-1)` = last month. */
  private presetMonth(monthOffset: number): DateRange {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
    const end   = new Date(now.getFullYear(), now.getMonth() + monthOffset + 1, 0);
    return { start: this.startOfDay(start), end: this.endOfDay(end) };
  }

  /** Whole-year range: `(0)` = this year, `(-1)` = last year. */
  private presetYear(yearOffset: number): DateRange {
    const now = new Date();
    const start = new Date(now.getFullYear() + yearOffset, 0, 1);
    const end   = new Date(now.getFullYear() + yearOffset, 11, 31);
    return { start: this.startOfDay(start), end: this.endOfDay(end) };
  }

  branches = computed<BranchConnection[]>(() => this.branchSvc.branches());

  /** "All" mode = no explicit selection → every branch is implicitly included. */
  allBranchesMode = computed(() => this.selectedBranches().length === 0);

  branchLabel = computed(() => {
    const sel = this.selectedBranches();
    if (!sel.length) return 'All branches';
    if (sel.length === 1) {
      return this.branches().find(b => b.id === sel[0])?.name ?? '1 branch';
    }
    return `${sel.length} branches`;
  });

  hasActiveFilters = computed(() => {
    const r = this.dateRange();
    const def = this.defaultRange();
    const rangeChanged = !r || !r.start || !r.end ||
      r.start.getTime() !== def.start!.getTime() ||
      r.end.getTime()   !== def.end!.getTime();
    return rangeChanged || this.selectedBranches().length > 0;
  });

  ngOnInit(): void {
    if (!this.branchSvc.loaded()) void this.branchSvc.load();
    this.visibility.visible.subscribe(() => {
      if (!this.hasLoaded) this.load();
    });
  }

  // ─── Filter handlers ──────────────────────────────────────────────
  onDateRangeChange(v: DateRange | null): void {
    this.dateRange.set(v);
  }

  /** Chart-only branch filter (single-select). Doesn't trigger an API reload. */
  onChartBranchChange(v: string): void {
    this.chartBranchFilter.set(v || 'all');
    this.buildChart();
  }

  toggleBranchMenu(): void {
    this.branchMenuOpen.update(o => !o);
  }

  isBranchSelected(id: string): boolean {
    // In "All" mode every branch shows as checked, even though the underlying
    // selection list is empty (which the backend interprets as no filter).
    return this.allBranchesMode() || this.selectedBranches().includes(id);
  }

  toggleBranch(id: string): void {
    if (this.allBranchesMode()) {
      // Switching from "all" → explicit: keep every branch except the one
      // the user just unchecked.
      const explicit = this.branches().map(b => b.id).filter(x => x !== id);
      this.selectedBranches.set(explicit);
      return;
    }
    this.selectedBranches.update(arr => {
      const next = arr.includes(id) ? arr.filter(x => x !== id) : [...arr, id];
      // If the explicit list now matches the full branch list, collapse back
      // to "all" mode so the master checkbox toggles on.
      const allIds = this.branches().map(b => b.id);
      if (next.length === allIds.length && allIds.every(x => next.includes(x))) {
        return [];
      }
      return next;
    });
  }

  /** Master "All branches" checkbox handler. */
  toggleAllBranches(): void {
    if (this.allBranchesMode()) {
      // Currently "all" — uncheck every branch (explicit empty selection).
      // We use a non-empty sentinel-free state by leaving the list empty AND
      // marking that the user cleared explicitly. To keep things simple, we
      // pick "no individual checked" by selecting all then immediately
      // signalling none — which we can't with `[]` (that's "all" too).
      // Practical compromise: leave it as "all" — clicking the already-checked
      // master is a no-op. Users uncheck individual branches to opt out.
      return;
    }
    // Returning from explicit selection back to "all" mode.
    this.selectedBranches.set([]);
  }

  applyFilters(): void {
    this.branchMenuOpen.set(false);
    this.pageNum.set(1);
    void this.load();
  }

  clearFilters(): void {
    this.dateRange.set(this.defaultRange());
    this.selectedBranches.set([]);
    this.branchMenuOpen.set(false);
    this.pageNum.set(1);
    void this.load();
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(ev: MouseEvent): void {
    if (!this.branchMenuOpen()) return;
    if (!this.host.nativeElement.contains(ev.target as Node)) {
      this.branchMenuOpen.set(false);
    }
  }

  // ─── Pagination ───────────────────────────────────────────────────
  async prev(): Promise<void> {
    if (this.pageNum() > 1) {
      this.pageNum.update(n => n - 1);
      await this.load();
    }
  }

  async next(): Promise<void> {
    const total = this.page()?.pageCount ?? 1;
    if (this.pageNum() < total) {
      this.pageNum.update(n => n + 1);
      await this.load();
    }
  }

  linkFor(row: ProductMovementRow): string | null {
    if (!row.transactionId || !row.type) return null;
    if (!LINKED_TYPES.includes(row.type)) return null;
    return getTransactionRoute(row.type, row.transactionId);
  }

  // ─── Data load ────────────────────────────────────────────────────
  private async load(): Promise<void> {
    if (!this.productId) return;
    this.loading.set(true);
    try {
      const r = this.dateRange();
      const def = this.defaultRange();
      const from = r?.start ?? def.start!;
      const to   = r?.end   ?? def.end!;

      const data = await this.svc.getProductMovement({
        route: 'productMovementReport',
        page: this.pageNum(),
        limit: this.pageLimit,
        filter: {
          productId: this.productId,
          fromDate: this.fmt(from),
          toDate:   this.fmt(to),
          branches: this.selectedBranches(),
        },
      });
      this.page.set(data);
      this.chartBranchFilter.set('all');
      this.buildChart();
    } catch (e) {
      console.error('[product-movement] load failed', e);
    } finally {
      this.loading.set(false);
      this.hasLoaded = true;
    }
  }

  private typeColor(type?: string): string {
    if (!type) return '#888780';
    const t = type.toLowerCase();
    if (t.includes('kit build')) return '#97C459';
    if (t.includes('kit break')) return '#E24B4A';
    if (t.includes('as of'))     return '#888780';
    return '#32acc1';
  }

  private buildChart(): void {
    const rows = this.chartRecords();
    if (!rows.length) {
      this.chartSeries = [];
      return;
    }

    const xLabels = rows.map(r => this.fmtAxisDate(r.createdAt));
    // Per-point bar data — `fillColor` overrides the series color per data point.
    const usageData = rows.map((r, i) => ({
      x: xLabels[i],
      y: Number(r.qtyUsage ?? 0),
      fillColor: this.typeColor(r.type),
    }));
    // Line uses {x, y} format too so both series share the same category axis.
    const balanceData = rows.map((r, i) => ({
      x: xLabels[i],
      y: Number(r.qtyBalance ?? 0),
    }));

    this.chartSeries = [
      { name: 'Qty Usage',   type: 'column', data: usageData },
      { name: 'Qty Balance', type: 'line',   data: balanceData },
    ];

    // Series-level colors — line uses the second entry; bars use per-point fillColor.
    this.chartColors = ['#32acc1', '#0e7490'];

    this.chartOptions = {
      height: 320,
      width: '100%',
      type: 'line',
      stacked: false,
      toolbar: {
        show: true,
        offsetY: 0,
        tools: { download: true, selection: false, zoom: true, zoomin: true, zoomout: true, pan: false, reset: true },
      },
      zoom: { enabled: true },
      fontFamily: 'Inter, sans-serif',
    };

    this.chartPlotOptions = {
      bar: { columnWidth: '55%', borderRadius: 3 },
    };

    this.chartStroke = { width: [0, 3], curve: 'smooth' };
    this.chartMarkers = { size: [0, 4], hover: { size: 6 } };

    this.chartXaxis = {
      type: 'category',
      labels: {
        rotate: -45,
        rotateAlways: true,
        trim: false,
        hideOverlappingLabels: false,
        maxHeight: 60,
        offsetY: 0,
        style: { fontSize: '11px', colors: '#64748b' },
      },
      axisBorder: { show: false },
      axisTicks: { show: true },
    };

    this.chartYaxis = [
      {
        seriesName: 'Qty Usage',
        title: { text: 'Qty Usage', style: { fontSize: '11px', color: '#64748b' } },
        labels: { style: { fontSize: '11px', colors: '#64748b' }, formatter: (v: number) => this.formatShort(v) },
      },
      {
        seriesName: 'Qty Balance',
        opposite: true,
        title: { text: 'Qty Balance', style: { fontSize: '11px', color: '#64748b' } },
        labels: { style: { fontSize: '11px', colors: '#64748b' }, formatter: (v: number) => this.formatShort(v) },
      },
    ];

    this.chartTooltip = { shared: true, intersect: false, y: { formatter: (v: number) => v?.toFixed(2) ?? '0' } };
    // Built-in legend hidden — we render a custom HTML legend above the chart.
    this.chartLegend = { show: false };
    this.chartDataLabels = { enabled: false };
    this.chartGrid = {
      borderColor: '#f1f5f9',
      row: { colors: ['#f8fafc', 'transparent'], opacity: 0.5 },
    };
  }

  private formatShort(v: number): string {
    if (Math.abs(v) >= 1_000_000) return (v / 1_000_000).toFixed(1) + 'M';
    if (Math.abs(v) >= 1_000)     return (v / 1_000).toFixed(1) + 'K';
    return v.toFixed(0);
  }

  private fmtAxisDate(s?: string): string {
    if (!s) return '';
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return s;
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${dd}/${mm}/${yyyy} ${hh}:${mi}`;
  }

  private defaultRange(): DateRange {
    const end   = new Date();
    const start = new Date();
    start.setDate(end.getDate() - 30);
    return { start, end };
  }

  private fmt(d: Date): string {
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }
}
