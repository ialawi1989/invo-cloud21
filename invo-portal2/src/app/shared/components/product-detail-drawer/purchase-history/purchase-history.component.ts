import { Component, HostBinding, Input, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { MycurrencyPipe, MynumberPipe } from '../../../../core/pipes';
import { ProductsService, PurchaseHistoryPage, PurchaseHistoryRow } from '../../../../features/products/services/products.service';
import { getTransactionRoute } from '../../../utils/linked-types';
import { VisibleDirective } from '../../../directives/visible.directive';
import { SupplierService, SupplierMini } from '../../../../features/suppliers';
import { SearchDropdownComponent } from '../../dropdown';

/**
 * Paginated purchase-history table for the Purchase History tab.
 * Self-loads via IntersectionObserver (VisibleDirective host directive).
 */
@Component({
  selector: 'app-purchase-history',
  standalone: true,
  imports: [CommonModule, TranslateModule, DatePipe, MycurrencyPipe, MynumberPipe, SearchDropdownComponent],
  hostDirectives: [VisibleDirective],
  templateUrl: './purchase-history.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './purchase-history.component.scss',
})
export class PurchaseHistoryComponent implements OnInit {
  @Input() productId: string | null = null;
  @Input() pageLimit = 15;

  private svc = inject(ProductsService);
  private visibility = inject(VisibleDirective);
  private supplierSvc = inject(SupplierService);

  hasLoaded = false;
  @HostBinding('class.loaded') get loadedClass() { return this.hasLoaded; }
  loading = signal(false);
  pageNum = signal(1);
  page    = signal<PurchaseHistoryPage | null>(null);

  // ─── Supplier filter ─────────────────────────────────────────
  selectedSupplier = signal<SupplierMini | null>(null);
  selectedSupplierName = computed(() => this.selectedSupplier()?.name ?? '');

  /** Display + equality helpers passed to `app-search-dropdown`. */
  supplierLabel  = (s: SupplierMini) => s.name;
  supplierEquals = (a: SupplierMini, b: SupplierMini) => a?.id === b?.id;

  /**
   * Server-backed page loader for the supplier dropdown. The dropdown calls
   * this on open, on every (debounced) search keystroke, and again whenever
   * the user scrolls past the loaded list. Bound as an arrow so `this` stays
   * the component when the dropdown invokes it.
   */
  loadSuppliers = async (params: { page: number; pageSize: number; search: string }) => {
    return this.supplierSvc.getMiniListPage({
      page:   params.page,
      limit:  params.pageSize,
      search: params.search,
    });
  };

  onSupplierChange(s: SupplierMini | null): void {
    this.selectedSupplier.set(s);
    this.pageNum.set(1);
    void this.load();
  }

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
    const total = this.page()?.pageCount ?? 1;
    if (this.pageNum() < total) {
      this.pageNum.update(n => n + 1);
      await this.load();
    }
  }

  linkFor(row: PurchaseHistoryRow): string | null {
    if (!row.billId) return null;
    return getTransactionRoute('Billing', row.billId);
  }

  private async load(): Promise<void> {
    if (!this.productId) return;
    this.loading.set(true);
    try {
      const filter: any = { productId: this.productId };
      const supplier = this.selectedSupplier();
      if (supplier?.id) filter.supplierId = supplier.id;

      const data = await this.svc.getProductPurchaseHistory({
        page: this.pageNum(),
        limit: this.pageLimit,
        filter,
      });
      this.page.set(data);
    } catch (e) {
      console.error('[purchase-history] load failed', e);
    } finally {
      this.loading.set(false);
      this.hasLoaded = true;
    }
  }
}
