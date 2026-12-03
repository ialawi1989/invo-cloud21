import '../../../account-i18n';
import { Component, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { LanguageService } from '@core/i18n/language.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalRef } from '@shared/modal/services/modal.service';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { SearchDropdownComponent } from '@shared/components/dropdown';
import { CountriesService, Country } from '@shared/services/countries.service';

import { CustomerAddress } from '../../models/customer.model';

export interface AddAddressModalData {
  /** Individual shows Block/Road/Building/Flat/City; Business shows the fuller address-line layout. */
  customerType: 'Business' | 'Individual';
  /** Existing address titles of the customer, to block duplicates. */
  existingTitles: string[];
}

/**
 * Standalone "create one address" dialog (legacy add-address-modal): same fields and title
 * presets as the customer form's address card, but self-contained so any document form with a
 * customer picker can add an address. Closes with the new CustomerAddress (or null).
 */
@Component({
  selector: 'app-add-address-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent, SearchDropdownComponent],
  templateUrl: './add-address-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './add-address-modal.component.scss',
})
export class AddAddressModalComponent implements OnInit {
  ref = inject<ModalRef<CustomerAddress | null>>(MODAL_REF);
  data = inject<AddAddressModalData>(MODAL_DATA);
  private lang = inject(LanguageService);
  private countriesSvc = inject(CountriesService);

  address = new CustomerAddress();
  type = signal<'Business' | 'Individual'>('Individual');
  countries = signal<Country[]>([]);
  submitted = signal(false);

  presets = [
    { id: 'Home', key: 'CUSTOMERS.FORM.LABEL_HOME' },
    { id: 'Office', key: 'CUSTOMERS.FORM.LABEL_OFFICE' },
    { id: 'Billing', key: 'CUSTOMERS.FORM.LABEL_BILLING' },
    { id: 'Shipping', key: 'CUSTOMERS.FORM.LABEL_SHIPPING' },
    { id: 'Warehouse', key: 'CUSTOMERS.FORM.LABEL_WAREHOUSE' },
  ];
  displayCountry = (c: any) => c?.name ?? '';
  compareCountry = (a: any, b: any) => a?.name === b?.name;

  async ngOnInit(): Promise<void> {
    this.type.set(this.data?.customerType ?? 'Individual');
    await this.lang.loadFeature('account/customers');
    this.countries.set(await this.countriesSvc.load().catch(() => []));
  }

  /** Carries typed data across layouts without overwriting anything already entered (legacy behaviour). */
  changeType(t: 'Business' | 'Individual'): void {
    if (t === this.type()) return;
    const a = this.address;
    if (t === 'Business') {
      if (!a.addressLine1 && (a.block || a.road)) {
        a.addressLine1 = [a.block ? `Block ${a.block}` : '', a.road ? `Road ${a.road}` : ''].filter(Boolean).join(', ');
      }
      if (!a.office && a.flat) a.office = a.flat;
    } else if (!a.flat && a.office) {
      a.flat = a.office;
    }
    this.type.set(t);
  }

  get titleError(): 'required' | 'exists' | null {
    const title = (this.address.title || '').trim();
    if (!title) return 'required';
    if ((this.data?.existingTitles ?? []).some(t => (t ?? '').toLowerCase() === title.toLowerCase())) return 'exists';
    return null;
  }

  save(): void {
    this.submitted.set(true);
    if (this.titleError) return;
    this.ref.close(this.address);
  }
}
