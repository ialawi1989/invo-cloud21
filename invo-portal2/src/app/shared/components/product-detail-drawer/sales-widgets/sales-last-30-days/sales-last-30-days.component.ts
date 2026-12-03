import { Component, HostBinding, Input, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { MycurrencyPipe, MynumberPipe } from '../../../../../core/pipes';
import { ProductsService, SalesByDayRow } from '../../../../../features/products/services/products.service';
import { VisibleDirective } from '../../../../directives/visible.directive';

/**
 * "Sales last 30 days" daily breakdown.
 * - Fully responsive table with horizontal scroll on narrow widths.
 * - Skeleton rows while loading.
 * - Empty state icon when the product has no sales.
 * - Uses global `mycurrency` / `mynumber` pipes → honours company locale.
 */
@Component({
  selector: 'app-sales-last-30-days',
  standalone: true,
  imports: [CommonModule, TranslateModule, DatePipe, MycurrencyPipe, MynumberPipe],
  hostDirectives: [VisibleDirective],
  templateUrl: './sales-last-30-days.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './sales-last-30-days.component.scss',
})
export class SalesLast30DaysComponent implements OnInit {
  @Input() productId: string | null = null;

  private svc = inject(ProductsService);
  private visibility = inject(VisibleDirective);

  hasLoaded = false;
  @HostBinding('class.loaded') get loadedClass() { return this.hasLoaded; }
  loading = signal(false);
  rows    = signal<SalesByDayRow[]>([]);

  ngOnInit(): void {
    this.visibility.visible.subscribe(() => {
      if (!this.hasLoaded) this.load();
    });
  }

  private async load(): Promise<void> {
    if (!this.productId) return;
    this.loading.set(true);
    try {
      const data = await this.svc.getProductSalesByDay(this.productId);
      this.rows.set(data);
    } catch (e) {
      console.error('[sales-last-30-days] load failed', e);
    } finally {
      this.loading.set(false);
      this.hasLoaded = true;
    }
  }
}
