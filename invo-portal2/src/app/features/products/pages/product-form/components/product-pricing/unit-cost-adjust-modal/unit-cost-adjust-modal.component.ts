import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { MODAL_DATA, MODAL_REF, ModalRef } from '@shared/modal';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ProductCrudService } from '../../../../../services/product-crud.service';

export interface UnitCostAdjustData {
  productId: string;
  currentUnitCost: number;
}

export interface UnitCostAdjustResult {
  unitCost: number;
}

/**
 * "Inventory adjustment (Unit cost)" modal — mirrors the old project.
 *
 * Shows the current unit cost (read-only) and a changed-value input. On
 * save it posts a `saveManualAdjustmentMovement` record (audit trail), then
 * closes with the new cost so the pricing card can patch the form.
 */
@Component({
  selector: 'app-unit-cost-adjust-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './unit-cost-adjust-modal.component.html',
  styleUrl: './unit-cost-adjust-modal.component.scss',
})
export class UnitCostAdjustModalComponent {
  data = inject<UnitCostAdjustData>(MODAL_DATA);
  modalRef = inject<ModalRef<UnitCostAdjustResult>>(MODAL_REF);
  private crud = inject(ProductCrudService);

  newValue = signal<number>(this.data.currentUnitCost ?? 0);
  saving   = signal<boolean>(false);
  error    = signal<string>('');

  cancel(): void { this.modalRef.dismiss(); }

  async save(): Promise<void> {
    const v = Number(this.newValue());
    if (!Number.isFinite(v) || v < 0) {
      this.error.set('PRODUCTS.PRICING.INVALID_UNIT_COST');
      return;
    }

    // No-op if unchanged — just close.
    if (v === this.data.currentUnitCost) {
      this.modalRef.close({ unitCost: v });
      return;
    }

    this.saving.set(true);
    try {
      await this.crud.saveManualAdjustmentMovement(
        this.crud.buildUnitCostAdjustmentBody(this.data.productId, v, {
          currentUnitCost: this.data.currentUnitCost,
        }),
      );
      this.modalRef.close({ unitCost: v });
    } catch (e) {
      console.error('[unit-cost-adjust] save failed', e);
      this.error.set('PRODUCTS.PRICING.ADJUST_SAVE_FAILED');
    } finally {
      this.saving.set(false);
    }
  }
}
