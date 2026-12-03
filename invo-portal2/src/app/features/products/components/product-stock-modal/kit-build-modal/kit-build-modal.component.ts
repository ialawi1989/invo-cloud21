import { Component, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MODAL_DATA, MODAL_REF } from '../../../../../shared/modal/utils/modal.tokens';
import { ModalRef } from '../../../../../shared/modal/services/modal.service';
import { ModalHeaderComponent } from '../../../../../shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '../../../../../shared/modal/modal-footer/modal-footer.component';
import { MycurrencyPipe, MynumberPipe } from '../../../../../core/pipes';
import { ExactToggleComponent } from '../../../../../shared/components/exact-toggle/exact-toggle.component';
import { ProductsService, BranchSummary, KitBuilderUsage } from '../../../services/products.service';

export interface KitBuildModalData {
  productId:        string;
  productName?:     string;
  branch:           BranchSummary;
  maxQty:           number;
  kitBuilderUsages: KitBuilderUsage[];
}

@Component({
  selector: 'app-kit-build-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, ModalHeaderComponent, ModalFooterComponent, MycurrencyPipe, MynumberPipe, ExactToggleComponent],
  templateUrl: './kit-build-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './kit-build-modal.component.scss',
})
export class KitBuildModalComponent {
  data = inject<KitBuildModalData>(MODAL_DATA);
  ref  = inject<ModalRef<{ onHand?: number }>>(MODAL_REF);
  private svc = inject(ProductsService);

  showExact = signal(false);
  qty   = signal(0);
  busy  = signal(false);
  error = signal<string | null>(null);

  totalCost = computed(() =>
    this.data.kitBuilderUsages.reduce((s, u) => s + u.qty * u.unitCost, 0),
  );

  clamp(): void {
    const v = this.qty();
    if (v < 0) this.qty.set(0);
    else if (v > this.data.maxQty) this.qty.set(this.data.maxQty);
  }

  async submit(): Promise<void> {
    if (this.qty() === 0) return;
    this.busy.set(true);
    this.error.set(null);
    const branchId = this.data.branch.branchId || this.data.branch.id || '';
    const res = await this.svc.buildKit(this.data.productId, branchId, this.qty(), this.data.branch);
    this.busy.set(false);
    if (!res.success) {
      this.error.set(res.message || 'Build failed.');
      return;
    }
    this.ref.close({ onHand: res.data?.onHand });
  }
}
