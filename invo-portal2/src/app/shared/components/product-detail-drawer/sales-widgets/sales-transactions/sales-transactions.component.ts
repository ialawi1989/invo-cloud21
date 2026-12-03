import { Component, HostBinding, Input, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { MynumberPipe } from '../../../../../core/pipes';
import { ProductsService, ProductSalesPage, ProductSalesRow } from '../../../../../features/products/services/products.service';
import { getTransactionRoute } from '../../../../utils/linked-types';
import { VisibleDirective } from '../../../../directives/visible.directive';

/**
 * Paginated sales-transactions table for the Sales tab.
 * Uses a cursor-style pager (Prev / Next) since the legacy endpoint returns
 * `{ list, hasNext }` without a total page count.
 */
@Component({
  selector: 'app-sales-transactions',
  standalone: true,
  imports: [CommonModule, TranslateModule, DatePipe, MynumberPipe],
  hostDirectives: [VisibleDirective],
  templateUrl: './sales-transactions.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './sales-transactions.component.scss',
})
export class SalesTransactionsComponent implements OnInit {
  @Input() productId: string | null = null;
  @Input() pageLimit = 15;

  private svc = inject(ProductsService);
  private visibility = inject(VisibleDirective);

  hasLoaded = false;
  @HostBinding('class.loaded') get loadedClass() { return this.hasLoaded; }
  loading  = signal(false);
  pageNum  = signal(1);
  page     = signal<ProductSalesPage | null>(null);

  ngOnInit(): void {
    this.visibility.visible.subscribe(() => {
      if (!this.hasLoaded) this.load();
    });
  }

  async prev(): Promise<void> {
    if (this.pageNum() > 1) {
      this.pageNum.update(n => n - 1);
      await this.load();
    }
  }

  async next(): Promise<void> {
    if (this.page()?.hasNext) {
      this.pageNum.update(n => n + 1);
      await this.load();
    }
  }

  linkFor(row: ProductSalesRow): string | null {
    if (!row.transactionType || !row.transactionId) return null;
    return getTransactionRoute(row.transactionType, row.transactionId);
  }

  txLabel(row: ProductSalesRow): string {
    const num = row.transactionNumber;
    // Avoid injecting the translate pipe here — keep the fallback label simple.
    return num && num !== '' ? num : '—';
  }

  private async load(): Promise<void> {
    if (!this.productId) return;
    this.loading.set(true);
    try {
      const data = await this.svc.getProductSales(
        { page: this.pageNum(), limit: this.pageLimit },
        this.productId,
      );
      this.page.set(data);
    } catch (e) {
      console.error('[sales-transactions] load failed', e);
    } finally {
      this.loading.set(false);
      this.hasLoaded = true;
    }
  }
}
