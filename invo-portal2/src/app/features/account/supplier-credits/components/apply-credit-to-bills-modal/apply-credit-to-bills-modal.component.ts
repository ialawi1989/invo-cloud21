import '../../../account-i18n';
import { Component, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { MathUtils } from '@core/math/math-helpers';
import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { ToastService } from '@shared/components/toast/services/toast.service';

import { SuppliersService } from '../../../suppliers/services/suppliers.service';

export interface ApplyCreditToBillsData {
  creditId: string;
  creditNumber: string;
  supplierId: string;
  /** What is still unused on the supplier credit. */
  refundDue: number;
}

/** One open bill of the supplier; `id` is the CREDIT id - the shape `accounts/applySupplierCredit` expects. */
interface BillRow {
  billingId: string;
  id: string;
  code: string;
  credit: number;
  reference: string;
  amount: number;
}

/**
 * Apply one supplier credit to the supplier's open bills (legacy `ApplyCreditSupplierComponent`). Closes with
 * `true` once `accounts/applySupplierCredit` succeeded so the caller reloads the credit.
 */
@Component({
  selector: 'app-apply-credit-to-bills-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, MycurrencyPipe, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './apply-credit-to-bills-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './apply-credit-to-bills-modal.component.scss',
})
export class ApplyCreditToBillsModalComponent implements OnInit {
  data = inject<ApplyCreditToBillsData>(MODAL_DATA);
  ref = inject<ModalRef<boolean>>(MODAL_REF);
  private suppliers = inject(SuppliersService);
  private toast = inject(ToastService);

  rows = signal<BillRow[]>([]);
  saving = signal(false);

  total = computed(() => this.rows().reduce((s, r) => s + (Number(r.amount) || 0), 0));
  balanceDue = computed(() => MathUtils.sub(this.data.refundDue, this.total()));

  async ngOnInit(): Promise<void> {
    const list: any[] = (await this.suppliers.getApplyCreditSupplierBills(this.data.supplierId)) ?? [];
    this.rows.set(list.map(b => ({
      billingId: b.id, id: this.data.creditId, code: b.code, credit: Number(b.credit) || 0, reference: b.reference, amount: 0,
    })));
  }

  /** Never below zero, never above the bill's own balance. */
  onAmount(row: BillRow, raw: any): void {
    let amount = Number(raw) || 0;
    if (amount < 0) amount = 0;
    if (amount > row.credit) amount = row.credit;
    row.amount = amount;
    this.rows.update(l => [...l]);
  }

  async apply(): Promise<void> {
    if (this.saving()) return;
    if (this.total() > this.data.refundDue) {
      this.toast.error('COMMON.OPS', 'SUPPLIER_CREDITS.APPLY.EXCEEDS');
      return;
    }
    this.saving.set(true);
    try {
      const res: any = await this.suppliers.applySupplierCredit(this.rows());
      if (res?.success) this.ref.close(true);
      else this.toast.error('COMMON.OPS', typeof res === 'string' ? res : (res?.msg ?? ''));
    } catch (e: any) {
      this.toast.error('COMMON.OPS', e?.error?.msg ?? e?.message ?? '');
    } finally {
      this.saving.set(false);
    }
  }
}
