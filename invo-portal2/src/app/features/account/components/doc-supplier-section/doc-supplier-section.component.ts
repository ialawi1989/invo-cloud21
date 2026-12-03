import '../../account-i18n';
import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { ApiService } from '@core/http/services/api.service';
import { SearchDropdownComponent } from '@shared/components/dropdown';

/** Row returned by `accounts/getSupplierMiniList`. */
export interface SupplierMini {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  country?: string;
  costCenter?: string | null;
  allowBillOfEntry?: boolean;
  paymentTerm?: any;
  vatNumber?: string;
}

/**
 * "Supplier Information" card shared by the purchase documents: an async supplier search (20 per
 * page, more on scroll) with a "New Supplier" action, and a notice when the supplier is abroad (a
 * supplier with `allowBillOfEntry` - purchase documents then carry no tax). The parent owns the state.
 */
@Component({
  selector: 'app-doc-supplier-section',
  standalone: true,
  imports: [TranslateModule, SearchDropdownComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './doc-supplier-section.component.html',
  styleUrl: './doc-supplier-section.component.scss',
})
export class DocSupplierSectionComponent {
  private api = inject(ApiService);

  supplier = input<SupplierMini | null>(null);
  error = input<string>('');
  /** The supplier can't be changed any more (a bill was made from the document). */
  locked = input<boolean>(false);
  allowCreate = input<boolean>(true);
  /** The supplier is optional (expenses): no required star. */
  required = input<boolean>(true);
  international = input<boolean>(false);

  supplierChange = output<SupplierMini | undefined>();
  createNew = output<void>();

  load = async (p: { page: number; pageSize: number; search: string }) => {
    const res = await this.api.request<any>(this.api.post('accounts/getSupplierMiniList', { page: p.page, limit: p.pageSize, searchTerm: p.search }));
    const list: SupplierMini[] = res?.data?.list ?? [];
    return { items: list, hasMore: p.page < (res?.data?.pageCount ?? (list.length >= p.pageSize ? p.page + 1 : p.page)) };
  };

  display = (s: SupplierMini) => (s ? (s.phone ? `${s.name} - ${s.phone}` : s.name) : '');
  same = (a: SupplierMini, b: SupplierMini) => a?.id === b?.id;
}
