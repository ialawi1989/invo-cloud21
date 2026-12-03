import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DomSanitizer, SafeHtml, Title, Meta } from '@angular/platform-browser';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { ProductApiService, StorefrontProduct } from '../../services/product-api.service';
import { CartApiService } from '../../../cart/services/cart.api';
import { CurrencyService } from '../../../../core/currency/services/currency.service';

/**
 * Product detail — temporary storefront page.
 * ───────────────────────────────────────────
 * Ported down from oldEco's `pages/product` to the smallest thing that
 * renders a real product: gallery, name, price, description, and the
 * identifiers a shopper checks. Cart, variants, options, kit contents,
 * alternative products and the reviews block are deliberately NOT here —
 * they carry the whole cart/session stack with them and this page exists so
 * the SEO preview link resolves to something real.
 *
 * Routed as `/menu/product/:key` (parameter mode) and
 * `/:lang/menu/product/:key` (subdirectory mode), SSR'd so the Express
 * meta-tag injection in `server.ts` has a document to inject into.
 *
 * `:key` is a product id today. It also accepts a slug so the URL shape the
 * dashboard advertises works the moment the backend resolves slugs; until
 * then a slug lands on the not-found state.
 */
@Component({
  selector: 'app-product-page',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './product.page.html',
  styleUrl: './product.page.css',
})
export class ProductPage implements OnInit {
  private route      = inject(ActivatedRoute);
  /** Public: templates render every price through this. */
  currency = inject(CurrencyService);
  private api        = inject(ProductApiService);
  private sanitizer  = inject(DomSanitizer);
  private title      = inject(Title);
  private meta       = inject(Meta);
  private destroyRef = inject(DestroyRef);
  private cart       = inject(CartApiService);

  loading = signal<boolean>(true);
  product = signal<StorefrontProduct | null>(null);

  /** Active language from the route (`/:lang/…`), for translated fields. */
  private lang = signal<string>('');

  name = computed<string>(() => {
    const p = this.product();
    if (!p) return '';
    return this.translated('name') || p.name || '';
  });

  descriptionHtml = computed<SafeHtml | null>(() => {
    const p = this.product();
    if (!p) return null;
    const html = this.translated('body') || this.translated('description') || p.description || '';
    // Server-authored product copy — same trust level as the blog body.
    return html ? this.sanitizer.bypassSecurityTrustHtml(html) : null;
  });

  image = computed<string>(() => {
    const p = this.product();
    if (!p) return '';
    if (p.mediaUrl) return p.mediaUrl;
    const first = (p.medias ?? [])[0];
    if (!first) return '';
    return typeof first === 'string' ? first : (first.url ?? first.defaultUrl ?? '');
  });

  hasCompare = computed<boolean>(() => {
    const p = this.product();
    const compare = Number(p?.comparePriceAt ?? 0);
    return compare > Number(p?.defaultPrice ?? 0);
  });

  attributes = computed<{ name: string; value: string }[]>(() =>
    (this.product()?.productAttributes ?? [])
      .map(a => ({ name: String(a?.name ?? ''), value: String(a?.value ?? '') }))
      .filter(a => a.name && a.value),
  );

  /** Listing slug the visitor came from (`?from=`), if any. */
  private from = signal<string>('');

  /** Where Back goes: the originating listing, else the store home. */
  backLink = computed<any[]>(() => {
    const lang = this.lang();
    const from = this.from();
    if (from) return lang ? ['/', lang, from] : ['/', from];
    return lang ? ['/', lang] : ['/'];
  });

  // ── Add to cart ────────────────────────────────────────────────────────
  /**
   * Does this product need the shopper to choose something first?
   *
   * Same rule as the old storefront's `productRequiresUserInput`. Such a
   * product can never be added with a bare `{productId, qty}` — a package with
   * no chosen items or a variant product with no variant is a broken order
   * line, not a sale. There is no option picker in this storefront yet, so the
   * button is disabled and says why instead of quietly sending a bad line.
   */
  requiresChoices = computed<boolean>(() => {
    const p = this.product();
    if (!p) return false;
    if ((p.optionGroups ?? []).some(g => Number(g?.minSelectable ?? 0) > 0)) return true;
    if ((p.selection ?? []).length || (p.fixedSelection ?? []).length) return true;
    if ((p.package ?? []).length || (p.fixedPackage ?? []).length) return true;
    if ((p.dimensions ?? []).length) return true;
    if (p.type === 'tailoring' && p.measurements) return true;
    return false;
  });

  /** `quantity === null` means the product isn't stock-tracked, which is not
   *  the same as "none left". */
  outOfStock = computed<boolean>(() => {
    const q = this.product()?.quantity;
    return q !== null && q !== undefined && Number(q) <= 0;
  });

  canAdd = computed<boolean>(() => !this.requiresChoices() && !this.outOfStock());

  qty      = signal<number>(1);
  adding   = signal<boolean>(false);
  added    = signal<boolean>(false);
  addError = signal<string>('');

  /** The cart page, language-prefixed the same way backLink is. */
  cartLink = computed<any[]>(() => {
    const lang = this.lang();
    return lang ? ['/', lang, 'cart'] : ['/', 'cart'];
  });

  stepQty(delta: number): void {
    this.qty.update(q => Math.max(1, q + delta));
  }

  async addToCart(): Promise<void> {
    const p = this.product();
    if (!p?.id || this.adding()) return;

    this.adding.set(true);
    this.addError.set('');
    this.added.set(false);
    try {
      const res = await this.cart.addItem(p.id, this.qty());
      if (res.ok) this.added.set(true);
      // The server's reason — out of stock, max per ticket, required options —
      // is the only useful thing to show, so it is shown verbatim.
      else this.addError.set(res.msg || 'Could not add to cart');
    } finally {
      this.adding.set(false);
    }
  }

  backLabel = computed<string>(() => {
    const from = this.from();
    if (!from) return 'Store';
    // `menu` → Menu, `table-reservation` → Table reservation.
    const words = from.replace(/-+/g, ' ').trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
  });

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(q => this.from.set(q.get('from') ?? ''));

    this.route.paramMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(params => {
        this.lang.set(params.get('lang') ?? '');
        void this.load(params.get('key') ?? '');
      });
  }

  private async load(key: string): Promise<void> {
    this.loading.set(true);
    try {
      this.product.set(await this.api.getProduct(key));
    } catch {
      this.product.set(null);
    } finally {
      this.loading.set(false);
      this.applyMeta();
    }
  }

  /**
   * Client-side title/description. On a crawler's first hit these are already
   * in the document — `server.ts` injects the full OG/Twitter set before the
   * HTML leaves the server — so this only keeps things right after in-app
   * navigation.
   */
  private applyMeta(): void {
    const p = this.product();
    if (!p) return;
    this.title.setTitle(this.name());
    const desc = stripHtml(p.description ?? '').slice(0, 300);
    if (desc) this.meta.updateTag({ name: 'description', content: desc });
  }

  /** `translation: { name: { en, ar }, body: { … } }` — falls back to the
   *  plain field when there's no entry for the active language. */
  private translated(field: string): string {
    const map = this.product()?.translation?.[field];
    const lang = this.lang();
    if (!map || !lang) return '';
    return String(map[lang] ?? '');
  }
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}
