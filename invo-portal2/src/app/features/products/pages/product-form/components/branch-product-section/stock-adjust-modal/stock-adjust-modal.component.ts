import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { MODAL_DATA, MODAL_REF, ModalRef } from '@shared/modal';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ProductCrudService } from '../../../../../services/product-crud.service';

export interface StockAdjustData {
  productId: string;
  branchId: string;
  currentOnHand: number;
}

export interface StockAdjustResult {
  onHand: number;
}

/**
 * "Inventory adjustment (On hand)" modal — mirrors the old project's
 * `AdjustSingleProductPopupComponent` when `type === 'on-hand'`.
 *
 * Shows current on-hand (read-only) + new on-hand input. On save, posts
 * a `saveManualAdjustmentMovement` record with `adjustmentType =
 * "onHand adjustment"` and returns the new qty so the parent can patch
 * the form.
 */
@Component({
  selector: 'app-stock-adjust-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './stock-adjust-modal.component.html',
  styleUrl: './stock-adjust-modal.component.scss',
})
export class StockAdjustModalComponent {
  data = inject<StockAdjustData>(MODAL_DATA);
  modalRef = inject<ModalRef<StockAdjustResult>>(MODAL_REF);
  private crud = inject(ProductCrudService);

  newValue = signal<number>(this.data.currentOnHand ?? 0);
  saving   = signal<boolean>(false);
  error    = signal<string>('');

  delta(): number {
    return Math.round((Number(this.newValue()) - Number(this.data.currentOnHand ?? 0)) * 1000) / 1000;
  }

  cancel(): void { this.modalRef.dismiss(); }

  async save(): Promise<void> {
    const next = Number(this.newValue());
    if (!Number.isFinite(next)) {
      this.error.set('PRODUCTS.PRICING.INVALID_ON_HAND');
      return;
    }
    if (next === this.data.currentOnHand) {
      this.modalRef.close({ onHand: next });
      return;
    }

    this.saving.set(true);
    try {
      await this.crud.saveManualAdjustmentMovement(
        this.crud.buildStockAdjustmentBody(
          this.data.productId,
          this.data.branchId,
          this.data.currentOnHand,
          next,
        ),
      );
      this.modalRef.close({ onHand: next });
    } catch (e) {
      console.error('[stock-adjust] save failed', e);
      this.error.set('PRODUCTS.PRICING.ADJUST_SAVE_FAILED');
    } finally {
      this.saving.set(false);
    }
  }
}
