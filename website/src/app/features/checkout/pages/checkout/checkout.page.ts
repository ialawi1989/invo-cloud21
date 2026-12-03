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
import { CurrencyService } from '../../../../core/currency/services/currency.service';
import { CartApiService } from '../../../cart/services/cart.api';
import {
  CheckoutApiService,
  CheckoutBranch,
  CheckoutService,
  PlacedOrder,
} from '../../services/checkout.api';

/**
 * Checkout — the `checkout` page type. Cash / pay-later only.
 *
 * One screen rather than a wizard: branch, service, contact, place. The order
 * is small enough that splitting it into steps would add navigation without
 * adding clarity.
 *
 * Deliberately absent — loyalty points, coupons, scheduled times, DineIn table
 * selection, and all six payment gateways. Each is a flow of its own and none
 * is needed to take a cash order.
 */
@Component({
  selector: 'app-checkout-page',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './checkout.page.html',
  styleUrl: './checkout.page.css',
})
export class CheckoutPage {
  private api        = inject(CheckoutApiService);
  private cartApi    = inject(CartApiService);
  private siteConfig = inject(SiteConfigService);
  private router     = inject(Router);
  /** Public: the template renders every price through this. */
  currency = inject(CurrencyService);

  page = input.required<ResolvedPage>();

  loading = signal<boolean>(true);
  placing = signal<boolean>(false);
  error   = signal<string>('');
  placed  = signal<PlacedOrder | null>(null);

  branches = signal<CheckoutBranch[]>([]);
  services = signal<CheckoutService[]>([]);

  branchId    = signal<string>('');
  serviceName = signal<string>('');
  name        = signal<string>('');
  phone       = signal<string>('');
  note        = signal<string>('');

  cart  = this.cartApi.state;
  lines = computed(() => this.cart().lines);

  canSubmit = computed<boolean>(() =>
    !!this.branchId() && !!this.serviceName() &&
    this.name().trim().length > 0 && this.phone().trim().length > 0);

  constructor() {
    queueMicrotask(() => void this.init());
  }

  private async init(): Promise<void> {
    this.loading.set(true);
    try {
      const [, branches] = await Promise.all([this.cartApi.load(), this.api.branches()]);
      this.branches.set(branches);
      // One branch is not a choice — pick it and load its services, so the
      // shopper isn't asked a question with a single answer.
      if (branches.length === 1) await this.pickBranch(branches[0].id);
    } finally {
      this.loading.set(false);
    }
  }

  async pickBranch(branchId: string): Promise<void> {
    this.branchId.set(branchId);
    this.serviceName.set('');
    this.services.set([]);
    if (!branchId) return;

    // Already filtered to what this storefront can actually fulfil — see
    // CheckoutApiService.UNSUPPORTED_SERVICES.
    const services = await this.api.services(branchId);
    this.services.set(services);
    if (services.length === 1) this.serviceName.set(services[0].name);
  }

  async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canSubmit() || this.placing()) return;

    this.placing.set(true);
    this.error.set('');
    try {
      const res = await this.api.placeOrder({
        branchId:    this.branchId(),
        serviceName: this.serviceName(),
        name:        this.name().trim(),
        phone:       this.phone().trim(),
        note:        this.note().trim(),
      });

      if (!res.ok) {
        this.error.set(res.msg || 'Could not place your order');
        return;
      }
      if (!res.order) {
        // The order went through but couldn't be read back. Saying "failed"
        // would invite a duplicate order, which is the worse mistake.
        this.error.set('Your order was placed, but we could not load the confirmation. Please check your orders before ordering again.');
        return;
      }
      this.placed.set(res.order);
    } finally {
      this.placing.set(false);
    }
  }

  private langPrefix(): string[] {
    const first = this.router.url.split('?')[0].split('/').filter(Boolean)[0] ?? '';
    return first && first.length <= 5 ? ['/', first] : ['/'];
  }

  shopLink = computed<any[]>(() => {
    const slug = String(this.siteConfig.value('commerce', 'primaryListingSlug', '') || 'shop');
    return [...this.langPrefix(), slug];
  });

  cartLink = computed<any[]>(() => [...this.langPrefix(), 'cart']);
}
