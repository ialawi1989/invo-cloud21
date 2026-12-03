import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MODAL_DATA, MODAL_REF } from '../../../../../shared/modal/utils/modal.tokens';
import { ModalRef } from '../../../../../shared/modal/services/modal.service';
import { ModalHeaderComponent } from '../../../../../shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '../../../../../shared/modal/modal-footer/modal-footer.component';
import { ProductsService, BranchSummary } from '../../../services/products.service';

export interface KitBreakModalData {
  productId:    string;
  productName?: string;
  branch:       BranchSummary;
}

@Component({
  selector: 'app-kit-break-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './kit-break-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './kit-break-modal.component.scss',
})
export class KitBreakModalComponent {
  data = inject<KitBreakModalData>(MODAL_DATA);
  ref  = inject<ModalRef<{ onHand?: number }>>(MODAL_REF);
  private svc = inject(ProductsService);

  qty   = signal(0);
  busy  = signal(false);
  error = signal<string | null>(null);

  get max(): number { return Number(this.data.branch.onHand ?? 0); }

  clamp(): void {
    const v = this.qty();
    if (v < 0) this.qty.set(0);
    else if (v > this.max) this.qty.set(this.max);
  }

  async submit(): Promise<void> {
    if (this.qty() === 0) return;
    this.busy.set(true);
    this.error.set(null);
    const branchId = this.data.branch.branchId || this.data.branch.id || '';
    const res = await this.svc.breakKit(this.data.productId, branchId, this.qty());
    this.busy.set(false);
    if (!res.success) {
      this.error.set(res.message || 'Break failed.');
      return;
    }
    this.ref.close({ onHand: res.data?.onHand });
  }
}
