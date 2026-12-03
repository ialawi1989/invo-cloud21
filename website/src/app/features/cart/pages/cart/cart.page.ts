import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';

import { ResolvedPage } from '../../../../core/page-types/models/page-type.types';
import { SiteConfigService } from '../../../../core/site-config/services/site-config.service';
import { CartApiService, CartLine } from '../../services/cart.api';
import { CurrencyService } from '../../../../core/currency/services/currency.service';

/**
 * Cart — the `cart` page type.
 *
 * Reviewing and adjusting what's in the cart; placing the order is checkout's
 * job and is not attempted here.
 *
 * Every quantity change round-trips to the server and the whole cart is
 * replaced from the response. Adjusting totals locally is how a cart ends up
 * showing a number the backend won't charge — promotions, tax and delivery are
 * all recalculated server-side.
 */
@Component({
  selector: 'app-cart-page',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './cart.page.html',
  styleUrl: './cart.page.css',
})
export class CartPage {
  private api        = inject(CartApiService);
  /** Public: templates render every price through this. */
  currency = inject(CurrencyService);
  private siteConfig = inject(SiteConfigService);
  private router     = inject(Router);

  page = input.required<ResolvedPage>();

  loading = signal<boolean>(true);
  busy    = signal<boolean>(false);

  cart  = this.api.state;
  lines = computed<CartLine[]>(() => this.cart().lines);

  constructor() {
    queueMicrotask(() => void this.load());
  }

  private async load(): Promise<void> {
    this.loading.set(true);
    try {
      await this.api.load();
    } finally {
      this.loading.set(false);
    }
  }

  /** Stepping to zero is a removal — leaving a 0-quantity line in the cart is a
   *  state the backend shouldn't have to reason about. */
  async step(line: CartLine, delta: number): Promise<void> {
    const next = line.qty + delta;
    if (next < 1) { await this.remove(line); return; }
    await this.run(() => this.api.changeQty(line.id, next));
  }

  async remove(line: CartLine): Promise<void> {
    await this.run(() => this.api.remove(line.id));
  }

  async clear(): Promise<void> {
    await this.run(() => this.api.clear());
  }

  private async run(op: () => Promise<unknown>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await op();
    } finally {
      this.busy.set(false);
    }
  }

  /** `['/']` or `['/', 'en']`, matching however this URL is addressed. */
  private langPrefix(): string[] {
    const first = this.router.url.split('?')[0].split('/').filter(Boolean)[0] ?? '';
    return first && first.length <= 5 ? ['/', first] : ['/'];
  }

  /** Back to the store's primary listing, never a hardcoded /shop. */
  shopLink = computed<any[]>(() => {
    const slug = String(this.siteConfig.value('commerce', 'primaryListingSlug', '') || 'shop');
    return [...this.langPrefix(), slug];
  });

  checkoutLink = computed<any[]>(() => [...this.langPrefix(), 'checkout']);

  thumb(line: CartLine): string {
    return line.imageUrl ? `url("${line.imageUrl}")` : 'none';
  }
}
