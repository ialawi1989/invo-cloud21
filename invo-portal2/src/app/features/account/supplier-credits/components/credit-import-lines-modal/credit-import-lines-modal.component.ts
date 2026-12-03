import '../../../account-i18n';
import { Component, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import type { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';

import { SupplierCreditLine } from '../../../models/supplier-credit.model';

export interface CreditImportLinesData {
  /** The bill's lines as credit lines (already carrying the quantity still creditable in `maxQty`). */
  lines: SupplierCreditLine[];
  /** True for a bill line the credit already holds. */
  taken: (line: SupplierCreditLine) => boolean;
}

/**
 * "Import from bill" of an edited supplier credit (legacy `import-lines-from-bill`): the bill's lines with the quantity
 * that may still be credited; lines already on the credit, or with nothing left to credit, are shown ticked and locked.
 * Closes with the lines the user ticked.
 */
@Component({
  selector: 'app-credit-import-lines-modal',
  standalone: true,
  imports: [TranslateModule, MycurrencyPipe, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './credit-import-lines-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './credit-import-lines-modal.component.scss',
})
export class CreditImportLinesModalComponent {
  readonly data = inject<CreditImportLinesData>(MODAL_DATA);
  readonly ref = inject<ModalRef<SupplierCreditLine[] | null>>(MODAL_REF);

  readonly picked = signal<Set<SupplierCreditLine>>(new Set());
  readonly count = computed(() => this.picked().size);

  nameOf = (l: SupplierCreditLine) => l.selectedItem.name || l.note || '';
  locked = (l: SupplierCreditLine) => this.data.taken(l) || !(l.maxQty > 0);
  chosen = () => [...this.picked()];

  toggle(l: SupplierCreditLine): void {
    if (this.locked(l)) return;
    this.picked.update(s => { const n = new Set(s); n.has(l) ? n.delete(l) : n.add(l); return n; });
  }
}
