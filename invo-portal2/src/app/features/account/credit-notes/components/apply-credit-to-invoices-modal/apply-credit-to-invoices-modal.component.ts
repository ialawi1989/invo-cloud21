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

export interface ApplyCreditToInvoicesData {
  creditNoteId: string;
  creditNoteNumber: string;
  customerId: string;
  /** What is still unused on the credit note. */
  remaining: number;
}

/** One open invoice of the customer; `id` is the CREDIT NOTE id — the shape `accounts/applyCredit` expects. */
interface AppliedRow {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  invoiceBalance: number;
  reference: string;
  amount: number;
}

/**
 * Apply one credit note to the customer's open invoices (legacy `ApplyCreditInvoiceComponent`). Closes with
 * `true` once `accounts/applyCredit` succeeded so the caller reloads the credit note.
 */
@Component({
  selector: 'app-apply-credit-to-invoices-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, MycurrencyPipe, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './apply-credit-to-invoices-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './apply-credit-to-invoices-modal.component.scss',
})
export class ApplyCreditToInvoicesModalComponent implements OnInit {
  data = inject<ApplyCreditToInvoicesData>(MODAL_DATA);
  ref = inject<ModalRef<boolean>>(MODAL_REF);
  private customers = inject(CustomersService);
  private toast = inject(ToastService);

  rows = signal<AppliedRow[]>([]);
  saving = signal(false);

  total = computed(() => this.rows().reduce((s, r) => s + (Number(r.amount) || 0), 0));
  balanceDue = computed(() => MathUtils.sub(this.data.remaining, this.total()));

  async ngOnInit(): Promise<void> {
    const list: any[] = (await this.customers.getCustomerApplyCreditInvoices(this.data.customerId)) ?? [];
    this.rows.set(list.map(r => ({
      id: this.data.creditNoteId,
      invoiceId: r.id,
      invoiceNumber: r.invoiceNumber,
      invoiceBalance: r.invoiceBalance,
      reference: r.reference,
      amount: 0,
    })));
  }

  /** Legacy caps: never above what the credit note has left after the other rows, nor above the invoice's balance. */
  onAmount(row: AppliedRow, raw: any): void {
    let amount = Number(raw) || 0;
    const others = this.rows().filter(r => r !== row).reduce((s, r) => s + (Number(r.amount) || 0), 0);
    if (others + amount > this.data.remaining) amount = Math.max(0, MathUtils.sub(this.data.remaining, others));
    if (amount > row.invoiceBalance) amount = row.invoiceBalance;
    row.amount = amount;
    this.rows.update(l => [...l]);
  }

  async apply(): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    try {
      const res: any = await this.customers.applyCredit(this.rows());
      if (res?.success) this.ref.close(true);
      else this.toast.error('COMMON.OPS', typeof res === 'string' ? res : (res?.msg ?? ''));
    } catch (e: any) {
      this.toast.error('COMMON.OPS', e?.error?.msg ?? e?.message ?? '');
    } finally {
      this.saving.set(false);
    }
  }
}
