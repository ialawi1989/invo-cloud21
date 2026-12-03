import '../../account-i18n';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { SearchDropdownComponent } from '@shared/components/dropdown';
import { CustomerMini, CustomerPickerComponent } from '@shared/components/customer-picker/customer-picker.component';
import { CustomerAddress } from '../../customers/models/customer.model';

/**
 * "Customer Information" card shared by the sales documents: the customer picker (create new +
 * advanced search) and, once a customer with addresses is chosen, an address dropdown. The
 * parent owns the state; this only renders it and raises events.
 */
@Component({
  selector: 'app-doc-party-section',
  standalone: true,
  imports: [TranslateModule, SearchDropdownComponent, CustomerPickerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './doc-party-section.component.html',
  styleUrl: './doc-party-section.component.scss',
})
export class DocPartySectionComponent {
  customer = input<CustomerMini | null>(null);
  addresses = input<CustomerAddress[]>([]);
  /** Title of the selected address. */
  address = input<string>('');
  /** Address becomes mandatory (e.g. Delivery invoices). */
  addressRequired = input<boolean>(false);
  error = input<string>('');
  /** Customer can't be changed any more. */
  locked = input<boolean>(false);

  customerChange = output<CustomerMini | undefined>();
  addressChange = output<string>();
  createNew = output<void>();
  addAddress = output<void>();
  advancedSearch = output<void>();

  label = (a: CustomerAddress) => a?.title ?? '';
  same = (a: CustomerAddress, b: CustomerAddress) => a?.title === b?.title;
  selected = () => this.addresses().find(a => a.title == this.address()) ?? null;
}
