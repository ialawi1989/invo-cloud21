import { AfterViewInit, Component, ElementRef, HostListener, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule, TitleCasePipe } from '@angular/common';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MODAL_DATA, MODAL_REF } from '../../modal/utils/modal.tokens';
import { ModalRef } from '../../modal/services/modal.service';
import { DatePipe } from '@angular/common';
import { MycurrencyPipe, MynumberPipe } from '../../../core/pipes';
import { environment } from '../../../../environments/environment';
import { PrivilegeService } from '../../../core/auth/privileges/services/privilege.service';
import { ProductsService, BranchSummary, ProductActivity } from '../../../features/products/services/products.service';
import { getTransactionRoute } from '../../utils/linked-types';
import { TooltipDirective } from '../../directives/tooltip.directive';
import { productTypeKey } from '../../../features/products/utils/product-labels';
import { ProductChildrenComponent } from './product-children/product-children.component';
import { SalesStatsComponent }           from './sales-widgets/sales-stats/sales-stats.component';
import { SalesLast30DaysComponent }      from './sales-widgets/sales-last-30-days/sales-last-30-days.component';
import { SalesLast12MonthComponent }     from './sales-widgets/sales-last-12-month/sales-last-12-month.component';
import { SalesByServiceComponent }       from './sales-widgets/sales-by-service/sales-by-service.component';
import { SalesTransactionsComponent }    from './sales-widgets/sales-transactions/sales-transactions.component';
import { PurchaseHistoryComponent }      from './purchase-history/purchase-history.component';
import { ProductMovementComponent }      from './product-movement/product-movement.component';

export interface ProductDetailDrawerData {
  productId: string;
  /** Whether the clicked row was an expanded child (matrix variant). */
  isChild?: boolean;
  /** The raw row that was clicked, if the caller wants to hand over more
   *  context than just an id (name/barcode/etc). */
  row?: any;
  /** Previous / Next navigation over the products currently loaded in the list. */
  nav?: ProductDrawerNav;
}

/** What the list hands the drawer so it can step through the rows the list is showing, without closing. */
export interface ProductDrawerNav {
  /** The rows currently visible in the list, in list order. Read inside a computed, so it stays current. */
  rows: () => any[];
  /** The drawer moved to another product: the list highlights that row and scrolls it into view. */
  activated: (row: any) => void;
}

interface TabOption {
  slug:    'productOverview' | 'purchaseHistory' | 'productMovement' | 'productSales';
  name:    string;
  visible: boolean;
}

/**
 * Product details drawer — tabbed layout mirroring the legacy sidenav:
 *   1. Overview  (Basic info + Branch Stock)     ← implemented
 *   2. Purchase History                          ← placeholder
 *   3. Product Movement                          ← placeholder
 *   4. Sales                                     ← placeholder
 *
 * Content for tabs 2–4 is staged to be ported incrementally once the
 * corresponding backend endpoints are confirmed. The shell + Overview tab
 * is fully wired to `ProductsService` and the existing stock-availability
 * endpoint (same as the Qty modal).
 */
@Component({
  selector: 'app-product-detail-drawer',
  standalone: true,
  imports: [
    CommonModule, TranslateModule, DatePipe, MycurrencyPipe, MynumberPipe,
    SalesStatsComponent, SalesLast30DaysComponent, SalesLast12MonthComponent,
    SalesByServiceComponent, SalesTransactionsComponent,
    PurchaseHistoryComponent, ProductMovementComponent,
    TitleCasePipe, TooltipDirective, ProductChildrenComponent,
  ],
  providers: [MycurrencyPipe],
  host: { tabindex: '-1' },
  templateUrl: './product-detail-drawer.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './product-detail-drawer.component.scss',
})
export class ProductDetailDrawerComponent implements OnInit, AfterViewInit {
  data = inject<ProductDetailDrawerData>(MODAL_DATA);
  ref  = inject<ModalRef>(MODAL_REF);
  private svc    = inject(ProductsService);
  private privs  = inject(PrivilegeService);
  private router = inject(Router);
  private translate = inject(TranslateService);
  private pricePipe = inject(MycurrencyPipe);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private titleCase = new TitleCasePipe();

  /** The product on screen. Starts as the clicked one and moves with Previous / Next or a child row. */
  currentId  = signal<string>(this.data.productId);
  /** The list row for the current product (it carries `isParent`, which the single-product GET does not). */
  currentRow = signal<any | null>(this.data.row ?? null);
  /** True while another product loads after the first one (the old content stays, dimmed). */
  switching  = signal(false);
  navError   = signal<string | null>(null);
  private loadSeq = 0;

  // ─── Primary state ─────────────────────────────────────────
  loading  = signal(true);
  error    = signal<string | null>(null);
  product  = signal<any | null>(null);
  imgError = signal(false);

  // Tabs
  tabs: TabOption[] = [
    { slug: 'productOverview', name: 'PRODUCTS.DRAWER.TABS.OVERVIEW', visible: true },
    { slug: 'purchaseHistory', name: 'PRODUCTS.DRAWER.TABS.PURCHASE', visible: true },
    { slug: 'productMovement', name: 'PRODUCTS.DRAWER.TABS.MOVEMENT', visible: true },
    { slug: 'productSales',    name: 'PRODUCTS.DRAWER.TABS.SALES',    visible: true },
  ];
  visibleTabs = computed(() => this.tabs.filter(t => t.visible));
  selectedTab = signal<TabOption['slug']>('productOverview');

  // ─── Branch stock (Overview tab) ───────────────────────────
  stockLoading   = signal(false);
  branchSummary  = signal<BranchSummary[]>([]);

  // ─── Recent activity (Overview tab) ────────────────────────
  activityLoading = signal(false);
  activity        = signal<ProductActivity | null>(null);

  /** Typed-as-`any` view of the activity record so template bracket-access
   *  (`act()['Last PO']` …) doesn't trip the strict index-signature check. */
  act = computed<any>(() => this.activity());

  /** Wraps the linked-types helper so the template can call it inline. */
  getLink(type: string, id: string | null | undefined): string | null {
    if (!id) return null;
    return getTransactionRoute(type, id);
  }
  totalOnHand       = computed(() => this.branchSummary().reduce((s, r) => s + Number(r.onHand     ?? 0), 0));
  totalStockValue   = computed(() => this.branchSummary().reduce((s, r) => s + Number(r.stockValue ?? 0), 0));
  totalReorderLevel = computed(() => this.branchSummary().reduce((s, r) => s + Number((r as any).reorderLevel ?? 0), 0));

  overallStatus = computed(() => {
    const rows = this.branchSummary();
    if (!rows.length) return '';
    const total = this.totalOnHand();
    if (total === 0) return 'Out Of Stock';
    // Below sum of reorder levels → low
    if (total < this.totalReorderLevel()) return 'Low Stock';
    return 'Normal';
  });

  get canViewStockValue(): boolean {
    return this.privs.check('productSecurity.actions.viewStockValue.access');
  }

  showBranchStock = computed(() => {
    const p = this.product();
    if (!p) return false;
    return ['inventory', 'batch', 'serialized', 'kit'].includes(p.type);
  });

  /** Resolve the product image from whichever field the backend provides. */
  productImage = computed(() => {
    const p = this.product();
    if (!p) return null;
    const url = p.mediaUrl;
    if (!url || typeof url !== 'string' || url.trim() === '') return null;
    // The API may return localhost URLs that aren't reachable from the
    // browser when the app runs against a remote backend. Replace
    // localhost with the actual backend host so images resolve correctly.
    try {
      const backendOrigin = new URL(environment.backendUrl).origin;
      const imgUrl = new URL(url);
      if (imgUrl.hostname === 'localhost' || imgUrl.hostname === '127.0.0.1') {
        imgUrl.host = new URL(environment.backendUrl).host;
        return imgUrl.toString();
      }
    } catch { /* URL parsing failed — return as-is */ }
    return url;
  });

  // ─── Basic info rows (computed from product signal) ────────
  basicInfoRows = computed(() => {
    const p = this.product();
    if (!p) return [];
    const rows: { label: string; value: string }[] = [];
    const push = (label: string, value: any) => {
      if (value !== '' && value !== null && value !== undefined) {
        rows.push({ label, value: String(value) });
      }
    };
    push('Name',        typeof p.name === 'string' ? this.titleCase.transform(p.name) : p.name);   // same casing as the list
    push('Type',        p.type ? this.typeLabelOf(p.type) : p.type);
    push('UOM',         p.UOM);
    push('Barcode',     p.barcode);
    push('SKU',         p.sku);
    push('Brand',       p.brandName);
    push('Department',  p.departmentName);
    push('Category',    p.categoryName);
    // Money goes through `mycurrency` like the list's money columns (company symbol + decimals, e.g. "BHD 10.000").
    if (p.defaultPrice !== undefined && p.defaultPrice !== null) {
      push('Price', this.pricePipe.transform(p.defaultPrice));
    }
    push('Description', p.description?.trim?.() ?? p.description);
    return rows;
  });

  // ─── Children (Units / Variants) ───────────────────────────
  /** A parent product (the list row's `isParent`) or a matrix owns children. Own stock is never summed with theirs. */
  hasChildren = computed(() => {
    const p = this.product();
    if (!p) return false;
    return p.type === 'matrix' || this.currentRow()?.isParent === true;
  });

  /** Same capitalised, translated label the list's type chip shows. */
  typeLabel = computed(() => {
    const t = this.product()?.type;
    return t ? this.typeLabelOf(t) : '';
  });
  private typeLabelOf(type: string): string {
    const key = 'PRODUCTS.TYPES.' + productTypeKey(type);
    const v = this.translate.instant(key);
    return v === key ? type : v;
  }

  // ─── Previous / Next over the list's loaded rows ────────────
  private navRows  = computed<any[]>(() => this.data.nav?.rows() ?? []);
  private navIndex = computed(() => {
    const id = this.currentId();
    return this.navRows().findIndex(r => (r?.id ?? r?._id) === id);
  });
  hasPrev = computed(() => this.navIndex() > 0);
  hasNext = computed(() => { const i = this.navIndex(); return i >= 0 && i < this.navRows().length - 1; });

  /** Step to the previous (-1) or next (+1) product in the list, without closing the drawer. */
  go(delta: -1 | 1): void {
    const i = this.navIndex();
    const row = i < 0 ? undefined : this.navRows()[i + delta];
    const id = row?.id ?? row?._id;
    if (!id) return;
    this.show(id, row);
    // The button just used may now be disabled (end of the loaded page): keep keyboard focus inside the drawer.
    setTimeout(() => {
      const a = document.activeElement as HTMLElement | null;
      if (!a || a === document.body || (a as HTMLButtonElement).disabled) this.host.nativeElement.focus({ preventScroll: true });
    });
  }

  /** A child row in the Units / Variants section: opens in this drawer like any product. */
  openChild(row: any): void {
    const id = row?.id ?? row?._id;
    if (id) this.show(id, row);
  }

  retryNav(): void { void this.fetch(this.currentId(), false); }

  private show(id: string, row: any): void {
    this.currentId.set(id);
    this.currentRow.set(row ?? null);
    this.navError.set(null);
    this.data.nav?.activated(row);
    void this.fetch(id, false);
  }

  /** Alt+ArrowUp / Alt+ArrowDown while the drawer has focus. Not while typing in a field (Alt+Arrow moves the caret on macOS). */
  @HostListener('keydown', ['$event'])
  onKeydown(e: KeyboardEvent): void {
    if (!this.data.nav || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    e.preventDefault();
    this.go(e.key === 'ArrowUp' ? -1 : 1);
  }

  // ─── Lifecycle ─────────────────────────────────────────────
  async ngOnInit(): Promise<void> {
    await this.fetch(this.data.productId, true);
  }

  ngAfterViewInit(): void {
    // Give the drawer focus so Alt+Arrow works straight away (only when it has Previous / Next to offer).
    if (this.data.nav) this.host.nativeElement.focus({ preventScroll: true });
  }

  /** Loads one product and its stock + activity. Only the newest request may write state (rapid Previous / Next). */
  private async fetch(id: string, initial: boolean): Promise<void> {
    const seq = ++this.loadSeq;
    if (!initial) this.switching.set(true);
    try {
      const p = await this.svc.getProduct(id);
      if (seq !== this.loadSeq) return;
      if (!p) throw new Error('Product not found.');

      // Nothing from the previous product may linger under the new one.
      this.branchSummary.set([]);
      this.activity.set(null);
      this.imgError.set(false);
      this.product.set(p);
      this.loading.set(false);
      this.switching.set(false);

      // Fire branch-stock + activity loads in parallel. They're independent
      // and the header/basic-info block is already on screen.
      if (['inventory', 'batch', 'serialized', 'kit'].includes(p.type)) {
        this.loadBranchStock(p.id);
      }
      this.loadActivity(p.id);
    } catch (e: any) {
      if (seq !== this.loadSeq) return;
      if (initial) {
        this.error.set(e?.message ?? 'Failed to load product.');
        this.loading.set(false);
      } else {
        this.navError.set(e?.message ?? 'Failed to load product.');
        this.switching.set(false);
      }
    }
  }

  private async loadBranchStock(productId: string): Promise<void> {
    this.stockLoading.set(true);
    try {
      const rows = await this.svc.getProductAvailability(productId);
      if (this.product()?.id === productId) this.branchSummary.set(rows);
    } catch (e) {
      console.error('[product-detail-drawer] branch stock failed', e);
    } finally {
      if (this.product()?.id === productId) this.stockLoading.set(false);
    }
  }

  private async loadActivity(productId: string): Promise<void> {
    this.activityLoading.set(true);
    try {
      const data = await this.svc.getProductActivity(productId);
      if (this.product()?.id === productId) this.activity.set(data);
    } catch (e) {
      console.error('[product-detail-drawer] activity failed', e);
    } finally {
      if (this.product()?.id === productId) this.activityLoading.set(false);
    }
  }

  onEdit(): void {
    const p = this.product();
    if (!p) return;
    // Close the drawer first so the user lands on the edit route cleanly.
    this.ref.dismiss();
    if (p.type === 'matrix' && !(p as any).parentId && !(p as any).parent_id) {
      this.router.navigate(['/matrix-item', p.id]);
      return;
    }
    this.router.navigate(['/products/form', p.type || 'inventory', p.id]);
  }
}

