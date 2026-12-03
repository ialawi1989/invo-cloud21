import '../../../account-i18n';
import { Component, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { ModalRef } from '@shared/modal/services/modal.service';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { SearchDropdownComponent } from '@shared/components/dropdown';
import { PaginationComponent } from '@shared/components/pagination/pagination.component';
import { CustomerMini } from '@shared/components/customer-picker/customer-picker.component';

import { LanguageService } from '@core/i18n/language.service';
import { CustomersService } from '../../services/customers.service';
import { MODAL_REF } from '@shared/modal/utils/modal.tokens';

type SearchField = 'all' | 'name' | 'email' | 'phone';
const FIELDS: SearchField[] = ['all', 'name', 'email', 'phone'];

/**
 * "Advanced Customer Search": pick the field to search in, type, and choose from the paged results
 * (name, email, phone), from the light mini list. The server matches the text; the chosen field narrows each page.
 */
@Component({
  selector: 'app-customer-advanced-search-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent, PaginationComponent, SearchDropdownComponent],
  templateUrl: './customer-advanced-search-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './customer-advanced-search-modal.component.scss',
})
export class CustomerAdvancedSearchModalComponent implements OnInit {
  ref = inject<ModalRef<CustomerMini | null>>(MODAL_REF);
  private customers = inject(CustomersService);
  private lang = inject(LanguageService);

  readonly fields = FIELDS;
  fieldOptions = signal(FIELDS.map(f => ({ value: f, label: '' })));
  fieldOf = () => this.fieldOptions().find(o => o.value === this.field()) ?? null;
  fieldLabel = (o: { value: SearchField }) => (o ? this.lang.instant('CUSTOMERS.SEARCH.FIELD_' + o.value) : '');
  sameField = (a: any, b: any) => a?.value === b?.value;
  readonly limit = 10;
  field = signal<SearchField>('all');
  term = signal('');
  page = signal(1);
  count = signal<number | null>(null);
  rows = signal<any[]>([]);
  loading = signal(false);

  ngOnInit(): void { void this.load(); }

  search(): void { this.page.set(1); void this.load(); }
  goTo(p: number): void { this.page.set(p); void this.load(); }

  private async load(): Promise<void> {
    this.loading.set(true);
    try {
      const data = await this.customers.getCustomerMiniList({
        page: this.page(), limit: this.limit, searchTerm: this.term(), sortBy: {},
      });
      let list: any[] = data?.list ?? [];
      const f = this.field();
      const t = this.term().trim().toLowerCase();
      if (f !== 'all' && t) list = list.filter(r => String(r[f] ?? '').toLowerCase().includes(t));
      this.rows.set(list);
      this.count.set(data?.count ?? list.length);
    } finally {
      this.loading.set(false);
    }
  }

  pick(r: any): void {
    this.ref.close({
      id: r.id, name: r.name, phone: r.phone ?? '', email: r.email ?? '', paymentTerm: r.paymentTerm,
      displayName: r.saluation ? `${r.saluation} ${r.name}` : r.name,
    });
  }
}
