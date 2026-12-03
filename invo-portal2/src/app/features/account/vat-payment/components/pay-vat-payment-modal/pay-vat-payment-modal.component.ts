import '../../../account-i18n';
import { Component, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { MathUtils } from '@core/math/math-helpers';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { SearchDropdownComponent } from '@shared/components/dropdown';
import { DatePickerComponent } from '@shared/components/datepicker/date-picker.component';
import { ToastService } from '@shared/components/toast/services/toast.service';

import { VatPayment, VatPaymentLine } from '../../../models/vat-payment.model';
import { SalesLookupsService } from '../../../services/sales-lookups.service';
import { VatPaymentService } from '../../services/vat-payment.service';

export interface PayVatPaymentData {
  /** The return being paid (must be saved - it needs an id). */
  vatPayment: VatPayment;
  /** Editing an existing payment line instead of making a new one. */
  line?: VatPaymentLine;
  /** What the return still owes, not counting `line` when editing. Defaults to `vatPayment.amountDue`. */
  amountDue?: number;
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Pay a VAT return (legacy `PayVatPaymentComponent`): payment method, amount (never above what is due) and
 * date (not before the period ends). Closes with `true` once `accounts/saveVatPaymentLine` succeeded.
 */
@Component({
  selector: 'app-pay-vat-payment-modal',
  standalone: true,
  imports: [FormsModule, TranslateModule, MycurrencyPipe, ModalHeaderComponent, ModalFooterComponent, SearchDropdownComponent, DatePickerComponent],
  templateUrl: './pay-vat-payment-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './pay-vat-payment-modal.component.scss',
})
export class PayVatPaymentModalComponent implements OnInit {
  data = inject<PayVatPaymentData>(MODAL_DATA);
  ref = inject<ModalRef<boolean>>(MODAL_REF);
  private vat = inject(VatPaymentService);
  private lookups = inject(SalesLookupsService);
  private toast = inject(ToastService);

  readonly isEdit = !!this.data.line?.id;
  readonly amountDue = this.data.amountDue ?? this.data.vatPayment.amountDue;
  /** A payment can't predate the end of the period it settles. */
  readonly minDate = new Date(this.data.vatPayment.to);

  methods = signal<any[]>([]);
  method = signal<any | null>(null);
  amount = signal<number>(0);
  date = signal<Date>(new Date());
  reference = signal<string>('');
  saving = signal(false);
  showErrors = signal(false);

  readonly valid = computed(() => !!this.method() && this.amount() > 0);

  methodLabel = (m: any) => m?.name ?? '';
  byId = (a: any, b: any) => a?.id === b?.id;

  async ngOnInit(): Promise<void> {
    const line = this.data.line;
    this.amount.set(line?.id ? line.amount : this.amountDue);
    this.reference.set(line?.referenceNumber ?? '');
    if (line?.paymentDate) this.date.set(new Date(line.paymentDate));
    const methods = await this.lookups.getMiniPaymentMethods(this.data.vatPayment.branchId || null, line?.paymentMethodId || null);
    this.methods.set(methods);
    if (line?.paymentMethodId) this.method.set(methods.find(m => m.id === line.paymentMethodId) ?? { id: line.paymentMethodId, name: line.paymentMethodName });
  }

  onAmount(v: any): void {
    let n = Number(v) || 0;
    if (n > this.amountDue) n = this.amountDue;
    this.amount.set(n);
  }
  onDate(v: any): void { if (v instanceof Date) this.date.set(v); }

  async pay(): Promise<void> {
    if (this.saving()) return;
    if (!this.valid()) { this.showErrors.set(true); return; }
    const line = new VatPaymentLine();
    if (this.data.line) line.ParseJson(this.data.line);
    line.vatPaymentId = this.data.vatPayment.id;
    line.amount = MathUtils.roundDecimal(this.amount());
    line.paymentMethodId = this.method().id;
    line.paymentMethodName = this.method().name;
    line.paymentDate = ymd(this.date());
    line.referenceNumber = this.reference();

    this.saving.set(true);
    const res: any = await this.vat.saveVatPaymentLine(line);
    if (res?.success) {
      this.toast.success('COMMON.SAVED_OK');
      this.ref.close(true);
    } else {
      this.toast.error('COMMON.OPS', typeof res === 'string' ? res : (res?.msg ?? ''));
      this.saving.set(false);
    }
  }
}
