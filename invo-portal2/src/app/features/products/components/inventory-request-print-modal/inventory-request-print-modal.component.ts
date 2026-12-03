import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { ToggleComponent } from '@shared/components/toggle/toggle.component';

import type { InventoryRequestPrintOptions } from '../../models/inventory-request-print.model';

/** "Print" on an inventory request: choose whether each line prints its barcode and product image. */
@Component({
  selector: 'app-inventory-request-print-modal',
  standalone: true,
  imports: [TranslateModule, ModalHeaderComponent, ModalFooterComponent, ToggleComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './inventory-request-print-modal.component.html',
  styleUrl: './inventory-request-print-modal.component.scss',
})
export class InventoryRequestPrintModalComponent {
  private ref = inject<ModalRef<InventoryRequestPrintOptions>>(MODAL_REF);
  private data = inject<InventoryRequestPrintOptions>(MODAL_DATA);

  barcode = signal(this.data.barcode);
  image = signal(this.data.image);

  print(): void {
    this.ref.close({ barcode: this.barcode(), image: this.image() });
  }

  cancel(): void {
    this.ref.dismiss();
  }
}
