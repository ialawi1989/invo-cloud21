import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';

import { ResolvedPage } from '../../../../core/page-types/models/page-type.types';
import { ShopperAuthService } from '../../../blog/services/shopper-auth.service';
import { AccountApiService, AccountOrder, AccountProfile } from '../../services/account.api';
import { CurrencyService } from '../../../../core/currency/services/currency.service';

type AccountTab = 'orders' | 'profile';

/**
 * Account — the `account` page type.
 *
 * The old storefront had four separate pages behind this idea (my-orders,
 * order, my-reservations, reservation), each with its own route and its own
 * near-empty settings entry. They are one type here: a signed-in shopper's own
 * records, shown in tabs.
 *
 * Auth is whatever the storefront already has — {@link ShopperAuthService} — so
 * no second session mechanism is introduced. Signed out, the page says so
 * rather than rendering empty lists that look like "you have no orders".
 */
@Component({
  selector: 'app-account-page',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './account.page.html',
  styleUrl: './account.page.css',
})
export class AccountPage {
  private api  = inject(AccountApiService);
  /** Public: templates render every price through this. */
  currency = inject(CurrencyService);
  private auth = inject(ShopperAuthService);

  page = input.required<ResolvedPage>();

  tab      = signal<AccountTab>('orders');
  loading  = signal<boolean>(false);
  orders   = signal<AccountOrder[]>([]);
  profile  = signal<AccountProfile | null>(null);

  shopper  = computed(() => this.auth.current());
  signedIn = computed<boolean>(() => !!this.auth.current() || !!this.auth.sessionId());

  private loaded = false;

  constructor() {
    queueMicrotask(() => void this.load());
  }

  setTab(tab: AccountTab): void {
    this.tab.set(tab);
    void this.load();
  }

  private async load(): Promise<void> {
    if (!this.signedIn() || this.loaded) return;
    this.loaded = true;

    this.loading.set(true);
    try {
      const [orders, profile] = await Promise.all([this.api.orders(), this.api.profile()]);
      this.orders.set(orders.list);
      // Fall back to the cached shopper so the tab isn't blank when the
      // profile call fails — the session already told us who this is.
      this.profile.set(profile ?? {
        name:   this.shopper()?.name ?? '',
        email:  this.shopper()?.email ?? '',
        mobile: '',
      });
    } finally {
      this.loading.set(false);
    }
  }
}
