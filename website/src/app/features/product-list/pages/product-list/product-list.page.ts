import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { ResolvedPage } from '../../../../core/page-types/models/page-type.types';
import { ListingApiService, ListingGroup } from '../../services/listing.api';
import { CurrencyService } from '../../../../core/currency/services/currency.service';

/**
 * Product listing — ONE component for what used to be three pages.
 *
 * The old storefront shipped `menu`, `shop` and `collections` as separate
 * routes + components + catalog entries. Diffing their settings showed eight
 * identical keys and exactly one unique key each (`show_pager_button` for menu,
 * `show_filter_by_brand` for shop); they really differed only in data source.
 *
 * So this renders any `product-list` page: the page's `source` decides where
 * products come from, its `settings` decide how they look. A merchant can have
 * `/menu` AND `/shop` — they're two rows, not two builds — which is the whole
 * point: company type now only seeds what exists, it doesn't gate it.
 */
@Component({
  selector: 'app-product-list-page',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './product-list.page.html',
  styleUrl: './product-list.page.css',
})
export class ProductListPage {
  private api    = inject(ListingApiService);
  private router = inject(Router);
  private route  = inject(ActivatedRoute);
  /** Public: templates render every price through this. */
  currency = inject(CurrencyService);

  /** The resolved page row - type, settings (defaults applied) and source. */
  page = input.required<ResolvedPage>();

  loading     = signal<boolean>(true);
  loadingMore = signal<boolean>(false);
  groups      = signal<ListingGroup[]>([]);
  count       = signal<number>(0);

  /** Paging follows the stack's `hasNext` convention: a page count is
   *  meaningless for a menu (returned whole) and unreliable for search. */
  hasNext = signal<boolean>(false);
  private pageNo = signal<number>(1);

  // Settings come from the registry, so a page saved before a field existed
  // still gets the manifest default instead of `undefined`.
  view      = computed<string>(() => String(this.page().settings['default_view'] ?? 'grid'));
  imageSize = computed<string>(() => String(this.page().settings['product_image_size'] || 'cover'));
  longName  = computed<boolean>(() => !!this.page().settings['long_product_name']);
  private limit = computed<number>(() => Number(this.page().settings['page_limit'] ?? 24) || 24);

  private loadedFor = '';

  constructor() {
    // `page` is a signal input, so the host can swap pages (/menu -> /shop)
    // without remounting this component.
    queueMicrotask(() => void this.sync());
  }

  ngOnChanges(): void { void this.sync(); }

  /**
   * The page's source, narrowed by any filter in the URL.
   *
   * Category tiles link here with `?categoryId=`, so the same listing serves
   * "everything" and "one category" — the old storefront needed a separate
   * route for that.
   */
  private source() {
    const base: any = this.page()?.source ?? { kind: 'catalog' as const };
    const categoryId = this.route.snapshot.queryParamMap.get('categoryId');
    if (!categoryId) return base;
    return { ...base, categoryIds: [categoryId] };
  }

  private async sync(): Promise<void> {
    const page = this.page();
    if (!page) return;
    // Keyed on the filter too, so navigating between categories reloads.
    const key = `${page.slug}|${this.route.snapshot.queryParamMap.get('categoryId') ?? ''}`;
    if (this.loadedFor === key) return;
    this.loadedFor = key;

    this.loading.set(true);
    this.pageNo.set(1);
    try {
      const res = await this.api.load(this.source(), { page: 1, limit: this.limit() });
      this.groups.set(res.groups);
      this.count.set(res.count);
      this.hasNext.set(res.hasNext);
    } finally {
      this.loading.set(false);
    }
  }

  /** Append the next page. Groups are merged by id so a paginated source
   *  doesn't repeat its section headings. */
  async loadMore(): Promise<void> {
    if (!this.hasNext() || this.loadingMore()) return;

    const next = this.pageNo() + 1;
    this.loadingMore.set(true);
    try {
      const res = await this.api.load(this.source(), { page: next, limit: this.limit() });
      this.groups.update(existing => mergeGroups(existing, res.groups));
      if (res.count) this.count.set(res.count);
      this.hasNext.set(res.hasNext);
      this.pageNo.set(next);
    } finally {
      this.loadingMore.set(false);
    }
  }

  /** Language-aware canonical product path. */
  productLink(id: string): any[] {
    const first = this.router.url.split('?')[0].split('/').filter(Boolean)[0] ?? '';
    const isLang = !!first && first.length <= 5;
    return isLang ? ['/', first, 'product', id] : ['/', 'product', id];
  }

  thumb(p: any): string {
    const url = typeof p?.mediaUrl === 'string'
      ? p.mediaUrl
      : (p?.mediaUrl?.defaultUrl ?? p?.medias?.[0]?.url ?? p?.medias?.[0]?.defaultUrl ?? '');
    return url ? `url("${url}")` : 'none';
  }
}

/** Append incoming products into matching groups, keeping order stable. */
function mergeGroups(existing: ListingGroup[], incoming: ListingGroup[]): ListingGroup[] {
  const out = existing.map(g => ({ ...g, products: [...g.products] }));
  for (const group of incoming) {
    const at = out.findIndex(g => g.id === group.id);
    if (at >= 0) out[at].products.push(...group.products);
    else out.push({ ...group, products: [...group.products] });
  }
  return out;
}
