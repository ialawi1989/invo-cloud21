import { Component, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MODAL_DATA, MODAL_REF } from '../../../../shared/modal/utils/modal.tokens';
import { ModalRef, ModalService } from '../../../../shared/modal/services/modal.service';
import { ModalHeaderComponent } from '../../../../shared/modal/modal-header/modal-header.component';
import { PrivilegeService } from '../../../../core/auth/privileges/services/privilege.service';
import { MycurrencyPipe, MynumberPipe } from '../../../../core/pipes';
import { ExactToggleComponent } from '../../../../shared/components/exact-toggle/exact-toggle.component';
import { ProductsService, BranchSummary } from '../../services/products.service';
import { KitBuildModalComponent, KitBuildModalData } from './kit-build-modal/kit-build-modal.component';
import { KitBreakModalComponent, KitBreakModalData } from './kit-break-modal/kit-break-modal.component';

export interface ProductStockModalData {
  productId:   string;
  productName?: string;
  productType?: string;
  qtySum?:     number;
}

/**
 * Per-product branch summary. Shows on-hand + stock value per branch and
 * (for kit products) per-branch Build / Break actions that open secondary
 * modals handled by sibling components.
 */
@Component({
  selector: 'app-product-stock-modal',
  standalone: true,
  imports: [CommonModule, ModalHeaderComponent, MycurrencyPipe, ExactToggleComponent, MynumberPipe],
  templateUrl: './product-stock-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './product-stock-modal.component.scss',
})
export class ProductStockModalComponent implements OnInit {
  data          = inject<ProductStockModalData>(MODAL_DATA);
  ref           = inject<ModalRef<BranchSummary[]>>(MODAL_REF);
  private svc   = inject(ProductsService);
  private modal = inject(ModalService);
  private privs = inject(PrivilegeService);

  loading = signal(true);
  error   = signal<string | null>(null);
  rows    = signal<BranchSummary[]>([]);

  totalOnHand     = computed(() => this.rows().reduce((s, r) => s + Number(r.onHand ?? 0), 0));
  showExact = signal(false);
  totalStockValue = computed(() => this.rows().reduce((s, r) => s + Number(r.stockValue ?? 0), 0));

  get isKit(): boolean { return this.data.productType === 'kit'; }
  get canViewStockValue(): boolean {
    return this.privs.check('productSecurity.actions.viewStockValue.access');
  }

  async ngOnInit(): Promise<void> {
    try {
      const data = await this.svc.getProductAvailability(this.data.productId);
      this.rows.set(data);
    } catch (e: any) {
      this.error.set(e?.message ?? 'Failed to load availability.');
    } finally {
      this.loading.set(false);
    }
    // When this modal closes we hand the latest rows back to the opener so
    // the caller can reflect updated on-hand numbers after a build/break.
    this.ref.setResult(this.rows());
  }

  async askBuild(row: BranchSummary): Promise<void> {
    const branchId = row.branchId || row.id || '';
    if (!branchId) {
      this.error.set('Missing branch id for this row.');
      return;
    }
    this.error.set(null);
    try {
      const res = await this.svc.getKitMaxQty(this.data.productId, branchId);
      if (!res.success) {
        this.error.set(res.message || 'Unable to load kit data.');
        return;
      }

      const buildRef = this.modal.open<KitBuildModalComponent, KitBuildModalData, { onHand?: number }>(
        KitBuildModalComponent,
        {
          size: 'md',
          data: {
            productId:       this.data.productId,
            productName:     this.data.productName,
            branch:          row,
            maxQty:          res.data.maximumQty,
            kitBuilderUsages: res.data.kitBuilderUsages,
          },
        },
      );
      const result = await buildRef.afterClosed();
      if (result?.onHand !== undefined) {
        this.updateRowOnHand(row, result.onHand);
      }
    } catch (e: any) {
      this.error.set(e?.message ?? 'Failed to open build dialog.');
      console.error('[product-stock-modal] askBuild failed', e);
    }
  }

  async askBreak(row: BranchSummary): Promise<void> {
    const breakRef = this.modal.open<KitBreakModalComponent, KitBreakModalData, { onHand?: number }>(
      KitBreakModalComponent,
      {
        size: 'md',
        data: {
          productId:   this.data.productId,
          productName: this.data.productName,
          branch:      row,
        },
      },
    );
    const result = await breakRef.afterClosed();
    if (result?.onHand !== undefined) {
      this.updateRowOnHand(row, result.onHand);
    }
  }

  private updateRowOnHand(target: BranchSummary, onHand: number): void {
    this.rows.update(list => list.map(r =>
      (r.branchId && r.branchId === target.branchId) || (r.id && r.id === target.id)
        ? { ...r, onHand }
        : r
    ));
    this.ref.setResult(this.rows());
  }
}

