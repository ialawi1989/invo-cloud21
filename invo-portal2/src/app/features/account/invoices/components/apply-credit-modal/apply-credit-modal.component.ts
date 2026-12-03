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

import { CustomersService } from '../../../customers/services/customers.service';

export interface ApplyCreditData {
  invoiceId: string;
  invoiceNumber: string;
  customerId: string;
  /** Amount still owed on the invoice. */
  balance: number;
}

interface AppliedCredit {
  id: string;
  invoiceId: string;
  code: string;
  credit: number;
  reference: string;
  amount: number;
  maxAmount: number;
}

/**
 * Apply a customer's unused credit notes to an invoice (legacy `ApplyInvoiceCreditComponent`).
 * Closes with `true` once `accounts/applyCredit` succeeded so the caller reloads the invoice.
 */
@Component({
  selector: 'app-apply-credit-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, MycurrencyPipe, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './apply-credit-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './apply-credit-modal.component.scss',
})
export class ApplyCreditModalComponent implements OnInit {
  data = inject<ApplyCreditData>(MODAL_DATA);
  ref = inject<ModalRef<boolean>>(MODAL_REF);
  private customers = inject(CustomersService);
  private toast = inject(ToastService);

  credits = signal<AppliedCredit[]>([]);
  saving = signal(false);

  total = computed(() => this.credits().reduce((s, c) => s + (Number(c.amount) || 0), 0));
  balanceDue = computed(() => MathUtils.sub(this.data.balance, this.total()));

  async ngOnInit(): Promise<void> {
    const list: any[] = (await this.customers.getCustomerCreditsList(this.data.customerId)) ?? [];
    this.credits.set(list.map(c => ({
      id: c.id,
      invoiceId: this.data.invoiceId,
      code: c.code,
      credit: c.credit,
      reference: c.reference,
      amount: 0,
      maxAmount: this.data.balance,
    })));
  }

  /** Legacy caps: never above the invoice balance left by the other rows, nor above the credit itself. */
  onAmount(credit: AppliedCredit, raw: any): void {
    let amount = Number(raw) || 0;
    const others = this.credits().filter(c => c !== credit).reduce((s, c) => s + (Number(c.amount) || 0), 0);
    credit.maxAmount = Math.max(0, this.data.balance - others);
    if (others + amount > this.data.balance) amount = Math.max(0, MathUtils.sub(this.data.balance, others));
    if (amount > credit.credit) amount = credit.credit;
    credit.amount = amount;
    this.credits.update(l => [...l]);
  }

  /** "Apply full": spends the credits in order until the invoice's balance is covered. */
  applyFull(): void {
    let left = this.data.balance;
    for (const c of this.credits()) {
      const amount = Math.max(0, Math.min(Number(c.credit) || 0, left));
      c.amount = amount;
      left = MathUtils.sub(left, amount);
    }
    this.credits.update(l => [...l]);
  }

  async apply(): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    try {
      const res: any = await this.customers.applyCredit(this.credits());
      if (res?.success) this.ref.close(true);
      else this.toast.error('COMMON.OPS', typeof res === 'string' ? res : (res?.msg ?? ''));
    } catch (e: any) {
      this.toast.error('COMMON.OPS', e?.error?.msg ?? e?.message ?? '');
    } finally {
      this.saving.set(false);
    }
  }
}
