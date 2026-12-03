import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { ApiService } from '@core/http/services/api.service';
import { SearchDropdownComponent, } from '@shared/components/dropdown/search-dropdown.component';

/** Row returned by `accounts/getCustomerMiniList`. */
export interface CustomerMini {
  id: string;
  name: string;
  phone: string;
  email: string;
  paymentTerm?: any;
  saluation?: string;
  /** Display name — salutation + name, same as the legacy `Customer.getName`. */
  displayName: string;
}

/**
 * Async customer search (20 per page, next page loads on scroll),
 * emitting the picked customer or `undefined` when cleared.
 */
@Component({
  selector: 'app-customer-picker',
  standalone: true,
  imports: [TranslateModule, SearchDropdownComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './customer-picker.component.html',
  styleUrl: './customer-picker.component.scss',
})
export class CustomerPickerComponent {
  private api = inject(ApiService);

  value = input<CustomerMini | null>(null);
  placeholder = input<string>('');
  /** Read-only (e.g. the customer of a recurring invoice that already generated invoices). */
  disabled = input<boolean>(false);
  /** Shows a sticky "New Customer" action at the bottom of the list. */
  allowCreate = input<boolean>(false);
  valueChange = output<CustomerMini | undefined>();
  createNew = output<void>();
  /** Shows a search button beside the dropdown for the advanced search dialog. */
  allowAdvanced = input<boolean>(false);
  advancedSearch = output<void>();

  load = async (params: { page: number; pageSize: number; search: string }) => {
    const res = await this.api.request(
      this.api.post('accounts/getCustomerMiniList', {
        page: params.page,
        limit: params.pageSize,
        searchTerm: params.search,
      }),
    );
    const data: any = res?.data ?? {};
    const list: any[] = data.list ?? [];
    const items: CustomerMini[] = list.map(c => ({
      ...c,
      displayName: c.saluation ? `${c.saluation} ${c.name}` : c.name,
    }));
    return { items, hasMore: list.length >= params.pageSize };
  };

  display = (c: CustomerMini) => (c ? `${c.displayName} - ${c.phone ?? ''}` : '');
  compare = (a: CustomerMini, b: CustomerMini) => a?.id === b?.id;

  onChange(item: CustomerMini | null): void {
    this.valueChange.emit(item ?? undefined);
  }
}
