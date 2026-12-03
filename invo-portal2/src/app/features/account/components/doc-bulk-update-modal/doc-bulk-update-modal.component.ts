import '../../account-i18n';
import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { SearchDropdownComponent } from '@shared/components/dropdown';
import { DiscountFieldComponent, DiscountValue } from '@shared/components/discount-field/discount-field.component';

export interface BulkUpdateData { mode: 'account' | 'discount'; accounts?: any[]; }
export type BulkUpdateResult = { account: any } | { discount: DiscountValue };

/** "Bulk Update Line Items": pick one account or one discount to apply to every selected line. */
@Component({
  selector: 'app-doc-bulk-update-modal',
  standalone: true,
  imports: [TranslateModule, ModalHeaderComponent, ModalFooterComponent, SearchDropdownComponent, DiscountFieldComponent],
  templateUrl: './doc-bulk-update-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './doc-bulk-update-modal.component.scss',
})
export class DocBulkUpdateModalComponent {
  ref = inject<ModalRef<BulkUpdateResult | null>>(MODAL_REF);
  data = inject<BulkUpdateData>(MODAL_DATA);

  account = signal<any>(null);
  discount = signal<DiscountValue>({ amount: 0, percentage: true });

  label = (a: any) => a?.name ?? '';
  same = (a: any, b: any) => a?.id === b?.id;

  canApply = () => (this.data.mode === 'account' ? !!this.account() : true);
  apply(): void {
    this.ref.close(this.data.mode === 'account' ? { account: this.account() } : { discount: this.discount() });
  }
}
