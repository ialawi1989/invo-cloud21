import { Component, HostBinding, Input, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { MycurrencyPipe, MynumberPipe } from '../../../../../core/pipes';
import { ProductsService, ProductSalesStats } from '../../../../../features/products/services/products.service';
import { VisibleDirective } from '../../../../directives/visible.directive';

/**
 * Sales KPI strip for the Sales tab. Three cards: Sales Figure / Total Sales
 * / Units Sold, each showing a value + percent change vs. last month with an
 * up/down arrow and a colour-coded pill (green / red / neutral).
 */
@Component({
  selector: 'app-sales-stats',
  standalone: true,
  imports: [CommonModule, TranslateModule, MycurrencyPipe, MynumberPipe],
  hostDirectives: [VisibleDirective],
  templateUrl: './sales-stats.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './sales-stats.component.scss',
})
export class SalesStatsComponent implements OnInit {
  @Input() productId: string | null = null;

  private svc = inject(ProductsService);
  private visibility = inject(VisibleDirective);

  hasLoaded = false;
  @HostBinding('class.loaded') get loadedClass() { return this.hasLoaded; }
  loading = signal(false);
  stats   = signal<ProductSalesStats | null>(null);

  ngOnInit(): void {
    this.visibility.visible.subscribe(() => {
      if (!this.hasLoaded) this.load();
    });
  }

  private async load(): Promise<void> {
    if (!this.productId) return;
    this.loading.set(true);
    try {
      const data = await this.svc.getProductStats(this.productId);
      this.stats.set(data);
    } catch (e) {
      console.error('[sales-stats] load failed', e);
    } finally {
      this.loading.set(false);
      this.hasLoaded = true;
    }
  }

  trend(pct: number | null | undefined): 'up' | 'down' | 'neutral' {
    if (pct == null || pct === 0) return 'neutral';
    return pct > 0 ? 'up' : 'down';
  }

  arrow(pct: number | null | undefined): string {
    if (pct == null || pct === 0) return 'ui-icon-arrow-right';
    return pct > 0 ? 'ui-icon-external' : 'ui-icon-arrow-down-right';
  }

  formatPct(pct: number | null | undefined): string {
    if (pct == null) return '0%';
    const sign = pct > 0 ? '+' : '';
    return `${sign}${pct.toFixed(1)}%`;
  }
}
