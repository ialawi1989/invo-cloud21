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

export interface ApplyCreditToBillData {
  billId: string;
  billNumber: string;
  supplierId: string;
  /** What the bill still owes. */
  balance: number;
}

/** One credit of the supplier; the shape `accounts/applySupplierCredit` expects (`id` = the credit, `reference` = its kind). */
interface CreditRow {
  billingId: string;
  id: string;
  code: string;
  credit: number;
  reference: string;
  amount: number;
}

/**
 * Apply the supplier's available credits to a bill (legacy `ApplyBillCreditComponent`). Closes with `true`
 * once `accounts/applySupplierCredit` succeeded so the caller reloads the bill.
 */
@Component({
  selector: 'app-apply-credit-to-bill-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, MycurrencyPipe, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './apply-credit-to-bill-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './apply-credit-to-bill-modal.component.scss',
})
export class ApplyCreditToBillModalComponent implements OnInit {
  data = inject<ApplyCreditToBillData>(MODAL_DATA);
  ref = inject<ModalRef<boolean>>(MODAL_REF);
  private suppliers = inject(SuppliersService);
  private toast = inject(ToastService);

  rows = signal<CreditRow[]>([]);
  saving = signal(false);

  total = computed(() => this.rows().reduce((s, r) => s + (Number(r.amount) || 0), 0));
  balanceDue = computed(() => MathUtils.sub(this.data.balance, this.total()));

  async ngOnInit(): Promise<void> {
    const list: any[] = (await this.suppliers.getAvailableCreditsList(this.data.supplierId)) ?? [];
    this.rows.set(list.map(c => ({
      billingId: this.data.billId, id: c.id, code: c.code, credit: Number(c.credit) || 0, reference: c.reference, amount: 0,
    })));
  }

  /** Legacy caps: never above the bill's balance after the other rows, nor above the credit's own balance. */
  onAmount(row: CreditRow, raw: any): void {
    let amount = Number(raw) || 0;
    const others = this.rows().filter(r => r !== row).reduce((s, r) => s + (Number(r.amount) || 0), 0);
    if (others + amount > this.data.balance) amount = Math.max(0, MathUtils.sub(this.data.balance, others));
    if (amount > row.credit) amount = row.credit;
    row.amount = amount;
    this.rows.update(l => [...l]);
  }

  /** "Apply full": spends the credits in order until the bill's balance is covered. */
  applyFull(): void {
    let left = this.data.balance;
    for (const r of this.rows()) {
      const amount = Math.max(0, Math.min(r.credit, left));
      r.amount = amount;
      left = MathUtils.sub(left, amount);
    }
    this.rows.update(l => [...l]);
  }

  async apply(): Promise<void> {
    if (this.saving()) return;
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
