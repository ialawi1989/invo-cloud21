import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { NgStyle, TitleCasePipe } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MycurrencyPipe } from '../../../../core/pipes';
import { ProductsService } from '../../../../features/products/services/products.service';
import { buildChildrenBody } from '../../../../features/products/services/product-list-requests';
import { getProductTypeBadgeStyle } from '../../../../features/products/utils/product-type-badge';
import { productTypeKey, treePillKey } from '../../../../features/products/utils/product-labels';

/** Same page size the list's tree uses for one expanded node (treeConfig.pageSize). */
const CHILD_PAGE_SIZE = 15;

/**
 * "Units" / "Variants" section of the product details drawer (Overview tab).
 *
 * Loads the children of one product lazily, with the SAME endpoint, request body and paging as the Products list's
 * tree (`productChildsList` via `buildChildrenBody`), and shows them as compact rows: name, SKU chip, type, qty, price.
 * A child's quantity belongs to that child: nothing here is summed into the parent's numbers.
 */
@Component({
  selector: 'app-product-children',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgStyle, TitleCasePipe, TranslateModule, MycurrencyPipe],
  templateUrl: './product-children.component.html',
  styleUrl: './product-children.component.scss',
})
export class ProductChildrenComponent implements OnInit {
  private svc = inject(ProductsService);
  private translate = inject(TranslateService);

  /** Parent product id (the `id` sent to productChildsList). */
  parentId = input.required<string>();
  /** Parent type: picks the section wording (matrix -> Variants, otherwise Units). */
  parentType = input<string | null | undefined>(null);
  /** A child row was chosen: the drawer opens it like any product. */
  opened = output<any>();

  rows = signal<any[]>([]);
  status = signal<'loading' | 'ready' | 'error'>('loading');
  total = signal<number | null>(null);
  hasNext = signal(false);
  loadingMore = signal(false);
  moreError = signal(false);
  private page = 1;
  private seq = 0;

  private key = computed(() => treePillKey(this.parentType()));
  title = computed(() => this.translate.instant('PRODUCTS.TREE.' + this.key()));
  countLabel = computed(() => {
    const n = this.total();
    if (n === null) return '';
    return this.translate.instant('PRODUCTS.TREE.' + this.key() + (n === 1 ? '_ONE' : '_N'), { count: n });
  });

  typeStyle(type: string) { return getProductTypeBadgeStyle(type); }
  typeLabel(type: string): string { return this.translate.instant('PRODUCTS.TYPES.' + productTypeKey(type)); }

  ngOnInit(): void { void this.load(true); }

  /** First page (or a retry of it). */
  async load(reset: boolean): Promise<void> {
    const seq = ++this.seq;
    if (reset) { this.page = 1; this.status.set('loading'); this.moreError.set(false); }
    try {
      const res = await this.svc.productChildsList(this.body(1));
      if (seq !== this.seq) return;
      this.rows.set(res.list ?? []);
      this.total.set(res.count === undefined || res.count === null ? null : Number(res.count));
      this.hasNext.set(res.hasNext === true);
      this.status.set('ready');
    } catch {
      if (seq !== this.seq) return;
      this.status.set('error');
    }
  }

  async loadMore(): Promise<void> {
    if (this.loadingMore() || !this.hasNext()) return;
    const seq = this.seq;
    this.loadingMore.set(true);
    this.moreError.set(false);
    try {
      const res = await this.svc.productChildsList(this.body(this.page + 1));
      if (seq !== this.seq) return;
      this.page += 1;
      this.rows.update(r => [...r, ...(res.list ?? [])]);
      this.hasNext.set(res.hasNext === true);
    } catch {
      if (seq === this.seq) this.moreError.set(true);
    } finally {
      this.loadingMore.set(false);
    }
  }

  /** Same body the list's tree sends: no search, no sort, no filters. */
  private body(page: number) {
    return buildChildrenBody(this.parentId(), { page, limit: CHILD_PAGE_SIZE });
  }
}
