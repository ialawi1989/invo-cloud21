import '../../account-i18n';
import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { SearchDropdownComponent } from '@shared/components/dropdown';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { ModalService } from '@shared/modal/services/modal.service';

import { CustomerAddress } from '../../customers/models/customer.model';
import { CustomersService } from '../../customers/services/customers.service';
import { AddAddressModalComponent, AddAddressModalData } from '../../customers/components/add-address-modal/add-address-modal.component';

/**
 * Customer address picker with "Add new address" (legacy `app-customer-address-selector`): loads the
 * customer's addresses, selects the saved one (`initialTitle`) or the default, and lets the user add
 * another through the add-address dialog (persisted with `accounts/setCustomerAddresses`).
 * Emits the selected address (or a blank one) whenever it changes, including after load.
 */
@Component({
  selector: 'app-customer-address-field',
  standalone: true,
  imports: [TranslateModule, SearchDropdownComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './customer-address-field.component.html',
  styleUrl: './customer-address-field.component.scss',
})
export class CustomerAddressFieldComponent {
  private customers = inject(CustomersService);
  private modal = inject(ModalService);
  private toast = inject(ToastService);

  customerId = input<string | null>(null);
  required = input<boolean>(false);
  /** Title of an already-saved address to preselect on first load (editing). */
  initialTitle = input<string>('');
  addressChange = output<CustomerAddress>();

  addresses = signal<CustomerAddress[]>([]);
  private title = signal('');
  private firstLoad = true;

  label = (a: CustomerAddress) => a?.title ?? '';
  same = (a: CustomerAddress, b: CustomerAddress) => a?.title === b?.title;
  selected = () => this.addresses().find(a => a.title == this.title()) ?? null;

  constructor() {
    effect(() => {
      const id = this.customerId();
      void this.load(id);
    });
  }

  private parse(raw: any[]): CustomerAddress[] {
    return (raw ?? []).map(r => { const a = new CustomerAddress(); a.ParseJson(r); return a; });
  }

  private async load(customerId: string | null): Promise<void> {
    if (!customerId || customerId === 'WalkIn Customer') {
      this.addresses.set([]);
      this.pick('');
      return;
    }
    const list = this.parse(await this.customers.customerAddresses(customerId));
    this.addresses.set(list);
    const saved = this.firstLoad && this.initialTitle() ? list.find(a => a.title == this.initialTitle()) : undefined;
    this.firstLoad = false;
    const chosen = saved ?? list.find(a => a.isDefault) ?? list[0];
    this.pick(chosen?.title ?? '');
  }

  pick(title: string): void {
    this.title.set(title);
    this.addressChange.emit(this.addresses().find(a => a.title == title) ?? new CustomerAddress());
  }

  async add(): Promise<void> {
    const id = this.customerId();
    if (!id) return;
    const customer: any = await this.customers.getCustomer(id).catch(() => null);
    const created = await this.modal.open<AddAddressModalComponent, AddAddressModalData, CustomerAddress | null>(
      AddAddressModalComponent,
      { size: 'lg', data: { customerType: customer?.type === 'Business' ? 'Business' : 'Individual', existingTitles: this.addresses().map(a => a.title) } },
    ).afterClosed();
    if (!created) return;
    if (this.addresses().length === 0) created.isDefault = true;
    const res: any = await this.customers.setCustomerAddresses(id, [...this.addresses(), created]);
    if (res?.success) {
      this.addresses.set(this.parse(await this.customers.customerAddresses(id)));
      this.pick(created.title);
    } else {
      this.toast.error('COMMON.OPS', typeof res === 'string' ? res : (res?.msg ?? ''));
    }
  }
}
