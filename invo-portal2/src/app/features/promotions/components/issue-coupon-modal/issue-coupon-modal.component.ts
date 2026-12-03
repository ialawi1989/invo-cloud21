import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { LanguageService } from '@core/i18n/language.service';
import { CustomerMini, CustomerPickerComponent } from '@shared/components/customer-picker/customer-picker.component';
import { PhoneInputComponent } from '@shared/components/phone-input/phone-input.component';
import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';

import { TranslatedString } from '../../models/common.model';
import { TranslatedStringInputComponent } from '../../../../shared/components/translated-string-input/translated-string-input.component';

export interface IssueCouponData {
  /** Most that can still be issued from the set (0 = unlimited). */
  max: number;
  /** Stamp cards use "stamp card" wording. */
  isStampCard: boolean;
}

export interface IssueCouponResult {
  count: number;
  phoneNumber: string;
  email?: string;
  reason: TranslatedString;
  note: string;
}

/**
 * Issue coupons / stamp cards from a set — the legacy `IssueCouponComponent`:
 * how many (with "issue all"), optional customer (phone / email) and the
 * mandatory reason + note. Small form, so a dialog.
 */
@Component({
  selector: 'app-issue-coupon-modal',
  standalone: true,
  imports: [
    FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent, CustomerPickerComponent,
    PhoneInputComponent, TranslatedStringInputComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './issue-coupon-modal.component.html',
  styleUrl: './issue-coupon-modal.component.scss',
})
export class IssueCouponModalComponent {
  data = inject<IssueCouponData>(MODAL_DATA);
  private ref = inject<ModalRef<IssueCouponResult | null>>(MODAL_REF);
  private lang = inject(LanguageService);

  count = signal<number | null>(0);
  phone = signal('');
  email = signal('');
  reason = signal<TranslatedString>({ en: '' });
  note = signal('');
  customerSelected = signal(false);

  onCustomer(c?: CustomerMini): void {
    this.customerSelected.set(!!c);
    this.phone.set(c ? c.phone || '' : '');
    this.email.set(c ? c.email || '' : '');
  }

  // ── validation (legacy) ───────────────────────────────────────────
  countError = computed<string | null>(() => {
    const c = this.count();
    if (c === null || c === undefined) return 'required';
    if (c < 1) return 'less';
    if (this.data.max !== 0 && c > this.data.max) return 'more';
    return null;
  });
  phoneError = computed(() => {
    const p = this.phone();
    return !!p && !/^\+?\d{8,}$/.test(p);
  });
  emailValid = computed(() => {
    const e = this.email().trim();
    return !e || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
  });
  reasonValid = computed(() => (this.reason()[this.lang.current() || 'en'] ?? '') !== '');
  valid = computed(() => this.reasonValid() && this.countError() === null);

  cancel(): void {
    this.ref.close(null);
  }

  save(): void {
    if (!this.valid()) return;
    this.ref.close({
      count: this.count() ?? 0,
      phoneNumber: this.phone(),
      email: this.email().trim() || undefined,
      reason: this.reason(),
      note: this.note(),
    });
  }
}
