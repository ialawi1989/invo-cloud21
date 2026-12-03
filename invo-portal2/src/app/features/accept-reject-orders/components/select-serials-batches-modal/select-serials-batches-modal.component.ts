import { Component, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { SearchDropdownComponent } from '@shared/components/dropdown/search-dropdown.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import type { ModalRef } from '@shared/modal/services/modal.service';

import { LinePick, OnlineOrderLine, OnlineOrderRow } from '../../models/accept-reject-orders.model';

export interface SelectSerialsBatchesData {
  order: OnlineOrderRow;
}

/**
 * Legacy `SelectSerialsBatchesComponent`: before an order with serialized / batch products can be accepted the user
 * picks one serial (serialized) or one batch (batch) per line. Closes with the `lines` payload of `updateInvoiceStatus`.
 */
@Component({
  selector: 'app-select-serials-batches-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, SearchDropdownComponent, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './select-serials-batches-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './select-serials-batches-modal.component.scss',
})
export class SelectSerialsBatchesModalComponent {
  private data = inject<SelectSerialsBatchesData>(MODAL_DATA);
  ref = inject<ModalRef<LinePick[]>>(MODAL_REF);

  /** Working copy: the row's own lines are never mutated by a dismissed dialog. */
  readonly lines = signal<OnlineOrderLine[]>(this.data.order.lines.map(l => ({ ...l })));

  /** Legacy `disableAccept`: every serialized line needs a serial and every batch line a batch. */
  readonly ready = computed(() => this.lines().every(l => (l.productType === 'serialized' ? !!l.serial : l.productType === 'batch' ? !!l.batch : true)));

  pick(line: OnlineOrderLine, field: 'serial' | 'batch', value: unknown): void {
    this.lines.update(ls => ls.map(l => (l.lineId === line.lineId ? { ...l, [field]: typeof value === 'string' ? value : '' } : l)));
  }

  done(): void {
    if (!this.ready()) return;
    // Legacy payload: `{ lineId, serial }` for serialized lines, `{ lineId, batch }` for every other.
    this.ref.close(this.lines().map((l): LinePick => (l.productType === 'serialized' ? { lineId: l.lineId, serial: l.serial } : { lineId: l.lineId, batch: l.batch })));
  }
}
