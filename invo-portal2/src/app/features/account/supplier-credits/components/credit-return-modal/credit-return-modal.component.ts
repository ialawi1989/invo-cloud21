import '../../../account-i18n';
import { Component, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';

import { SupplierCreditLine } from '../../../models/supplier-credit.model';

export interface CreditReturnData { line: SupplierCreditLine; }

/**
 * Which serial numbers / batches of a bill line go back to the supplier (legacy `SerializeReturnComponent` /
 * `BatchReturnComponent`): tick the serials to return, or tick a batch and set the quantity (never above what
 * that batch holds). The line's quantity follows from what is ticked.
 */
@Component({
  selector: 'app-credit-return-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './credit-return-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './credit-return-modal.component.scss',
})
export class CreditReturnModalComponent {
  data = inject<CreditReturnData>(MODAL_DATA);
  ref = inject<ModalRef<{ batches: SupplierCreditLine[]; serials: SupplierCreditLine[] } | null>>(MODAL_REF);

  serial = this.data.line.selectedItem?.type === 'serialized';
  term = signal('');
  private tick = signal(0);
  private rows = signal<SupplierCreditLine[]>(this.serial ? [...this.data.line.serials] : [...this.data.line.batches]);

  constructor() {
    // A batch can't give back more than it holds.
    for (const b of this.data.line.batches) if (b.qty > b.maxQty) b.qty = b.maxQty;
  }

  visible = computed(() => {
    const t = this.term().trim().toLowerCase();
    return this.rows().filter(r => !r.isDeleted && (!t || (this.serial ? r.serial : r.batch).toLowerCase().includes(t)));
  });
  total = computed(() => { this.tick(); return this.rows().filter(r => r.return && !r.isDeleted).reduce((s, r) => s + (this.serial ? 1 : r.qty), 0); });

  toggle(r: SupplierCreditLine, on: boolean): void {
    r.return = on;
    if (!this.serial && on && !r.qty) r.qty = r.maxQty;
    this.tick.update(n => n + 1);
  }
  setQty(r: SupplierCreditLine, v: any): void {
    let n = Number(v) || 0;
    if (n > r.maxQty) n = r.maxQty;
    r.qty = n < 0 ? 0 : n;
    this.tick.update(n2 => n2 + 1);
  }

  done(): void {
    const rows = this.rows();
    if (!this.serial) rows.forEach(r => { if (!r.return) r.qty = 0; });
    this.ref.close({ batches: this.serial ? this.data.line.batches : rows, serials: this.serial ? rows : this.data.line.serials });
  }
}
