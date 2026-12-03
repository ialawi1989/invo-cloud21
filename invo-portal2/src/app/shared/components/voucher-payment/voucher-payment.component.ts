import { Component, OnInit, computed, inject, input, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { LanguageService } from '@core/i18n/language.service';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { SearchDropdownComponent } from '@shared/components/dropdown';

import { VouchersService } from '../../../features/promotions/services/vouchers.service';
import { Voucher, VouchersSettings, VouchersStatues } from '../../../features/promotions/models/vouchers.model';
import { translate } from '../../../features/promotions/models/common.model';

/**
 * "Pay with gift voucher" block of a sales payment (legacy `VouchersPaymentComponent`).
 * The customer's active vouchers are picked from a list or found by code; a one-time-use
 * voucher is spent in full (capped at the balance). The host reads `isValid()` / `voucherAmount`
 * and, after saving the payment, calls `spend()` to burn the voucher against it.
 */
@Component({
  selector: 'app-voucher-payment',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, MycurrencyPipe, SearchDropdownComponent],
  templateUrl: './voucher-payment.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './voucher-payment.component.scss',
})
export class VoucherPaymentComponent implements OnInit {
  private vouchersService = inject(VouchersService);
  private lang = inject(LanguageService);

  /** What the document still owes. */
  balance = input<number>(0);
  phoneNumber = input<string>('');

  vouchers = signal<Voucher[]>([]);
  settings = signal<VouchersSettings | null>(null);
  selected = signal<Voucher | null>(null);
  voucherAmount = signal(0);
  code = signal('');
  codeError = signal('');
  readonly paymentDate = new Date();

  voucherName = computed(() => {
    const s = this.settings();
    return s ? translate(s.vouchersName, this.lang.current()) : '';
  });

  lost = computed(() => {
    const v = this.selected();
    return v?.oneTimeUse ? Math.max(v.balance - this.voucherAmount(), 0) : 0;
  });

  /** i18n key of the current validation problem, '' when the amount is fine. */
  errorKey = computed(() => {
    const v = this.selected();
    const P = 'PROMOTIONS.PROMOTIONS_VOUCHERS.';
    if (!v) return P + 'SELECT_VOUCHER';
    const a = this.voucherAmount();
    if (a <= 0) return P + 'VOUCHER_AMOUNT_MUST_BE_AT_LEAST_1';
    if (a > v.balance) return P + 'VOUCHER_AMOUNT_MORE_THAN_VOUCHER_BALANCE';
    if (a > this.balance()) return P + 'VOUCHER_VALUE_MORE_THAN_INVOICE_BALANCE';
    return '';
  });

  async ngOnInit(): Promise<void> {
    const [vouchers, settings] = await Promise.all([
      this.vouchersService.getCustomerVouchers(this.phoneNumber(), VouchersStatues.ACTIVE),
      this.vouchersService.getVouchersSettings(),
    ]);
    this.vouchers.set(vouchers ?? []);
    this.settings.set(settings);
  }

  byId = (a: Voucher, b: Voucher) => a?.id === b?.id;
  voucherLabel = (v: Voucher) => (v ? `${v.code} - ${this.voucherName()} (${v.balance})` : '');

  /** A one-time-use voucher is spent in one go: the whole balance, capped at what the document owes. */
  private oneTimeAmount(v: Voucher): number {
    return v.oneTimeUse ? Math.min(v.balance, this.balance()) : 0;
  }

  pick(v: Voucher | null): void {
    if (!v) return;
    this.code.set('');
    this.selected.set(v);
    this.voucherAmount.set(this.oneTimeAmount(v));
  }

  async verify(): Promise<void> {
    const code = this.code().trim();
    if (!code) return;
    this.codeError.set('');
    const res = await this.vouchersService.checkTheVoucher(code);
    if (!res?.success || !res.result) {
      this.selected.set(null);
      this.voucherAmount.set(0);
      this.codeError.set(res?.message || this.lang.instant('PROMOTIONS.PROMOTIONS_VOUCHERS.INVALID_VOUCHER'));
      return;
    }
    this.selected.set(res.result);
    this.voucherAmount.set(this.oneTimeAmount(res.result));
  }

  clear(): void {
    this.selected.set(null);
    this.code.set('');
    this.codeError.set('');
    this.voucherAmount.set(0);
  }

  isValid(): boolean { return this.errorKey() === ''; }

  /** Burns the voucher against the saved payment line. Returns the amount spent. */
  async spend(orderNumber: string, invoiceId: string, paymentLineId: string): Promise<number> {
    const v = this.selected();
    if (!v) return 0;
    const reason = {
      en: `Vouchers redeemed to pay invoice #${orderNumber}`,
      ar: `تم الصرف  لتسديد جزء من الفاتورة رقم ${orderNumber}`,
    };
    await this.vouchersService.spendCustomerVouchers(v.id, reason, '', this.voucherAmount(), orderNumber, invoiceId, paymentLineId);
    return this.voucherAmount();
  }
}
