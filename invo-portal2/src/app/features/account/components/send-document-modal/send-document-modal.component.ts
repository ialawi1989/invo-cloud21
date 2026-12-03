import '../../account-i18n';
import { Component, OnInit, computed, inject, signal, viewChild, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { ApiService } from '@core/http/services/api.service';
import { CompanyService } from '@core/auth/services/company.service';
import { LanguageService } from '@core/i18n/language.service';
import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { SearchDropdownComponent } from '@shared/components/dropdown';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { Country, CountriesService } from '@shared/services/countries.service';
import { EmailChipsComponent } from '../../../../shared/components/email-chips/email-chips.component';

export interface SendDocumentData {
  /** Emails pre-filled as chips (customer / supplier email). */
  emails: string[];
  /** Sends the email; receives `{ emails, language }` and returns the API envelope. Each document type supplies its own call. */
  sendEmail: (payload: { emails: string[]; language: string }) => Promise<any>;
  /** Enables the WhatsApp block: backend document type + id + the recipient's phone. */
  whatsapp?: { type: string; id: string; phone: string };
}

/**
 * "Send" dialog shared by every sales / purchase document: email recipients as chips and,
 * when a WhatsApp plugin is active, the customer's phone with a country code. The caller decides
 * which endpoint sends the email; WhatsApp always goes through `accounts/sendByWhatsapp`.
 */
@Component({
  selector: 'app-send-document-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent, SearchDropdownComponent, EmailChipsComponent],
  templateUrl: './send-document-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './send-document-modal.component.scss',
})
export class SendDocumentModalComponent implements OnInit {
  data = inject<SendDocumentData>(MODAL_DATA);
  ref = inject<ModalRef<boolean>>(MODAL_REF);
  private api = inject(ApiService);
  private lang = inject(LanguageService);
  private toast = inject(ToastService);
  private countriesService = inject(CountriesService);

  emails = signal<string[]>([...(this.data.emails ?? []).filter(Boolean)]);
  private chips = viewChild(EmailChipsComponent);
  sending = signal(false);

  countries = signal<Country[]>([]);
  selectedCountry = signal<Country | null>(null);
  number = signal('');
  whatsappEnabled = signal(false);
  checked = signal(false);

  canWhatsapp = computed(() => this.whatsappEnabled() && !!this.number().trim() && !!this.selectedCountry());

  async ngOnInit(): Promise<void> {
    void this.lang.loadFeature('account/components/doc-lines-table');
    if (!this.data.whatsapp) return;
    const [countries, channels] = await Promise.all([
      this.countriesService.load().catch(() => []),
      this.api.request<any>(this.api.get('company/getActiveChannels')).then(r => r?.data).catch(() => null),
    ]);
    this.countries.set(countries);
    this.whatsappEnabled.set(!!channels?.whatsapp);
    this.checked.set(true);

    // Default country code from the company setting, then strip it from the customer's phone.
    const defaultCode = String(CompanyService.companySettings?.settings?.contryCode ?? '').replace('+', '');
    const country = countries.find(c => c.dial_code.replace('+', '') === defaultCode) ?? null;
    this.selectedCountry.set(country);
    let phone = String(this.data.whatsapp.phone ?? '').trim().replace(/^\+/, '');
    if (defaultCode && phone.startsWith(defaultCode)) phone = phone.substring(defaultCode.length);
    this.number.set(phone);
  }

  codeLabel = (c: Country) => c?.dial_code ?? '';
  byCode = (a: Country, b: Country) => a?.dial_code === b?.dial_code;
  onCountry(c: Country | null): void { this.selectedCountry.set(c); }

  // ── send ───────────────────────────────────────────────────────────
  async sendEmail(): Promise<void> {
    if (this.chips() && !this.chips()!.flush()) return;
    if (!this.emails().length || this.sending()) return;
    this.sending.set(true);
    try {
      const res = await this.data.sendEmail({ emails: this.emails(), language: 'english' });
      if (res?.success) { this.toast.success('DOC_SEND.SENT'); this.ref.close(true); }
      else this.toast.error('COMMON.OPS', typeof res === 'string' ? res : (res?.msg ?? ''));
    } catch (e: any) {
      this.toast.error('COMMON.OPS', e?.error?.msg ?? e?.message ?? '');
    } finally {
      this.sending.set(false);
    }
  }

  async sendWhatsapp(): Promise<void> {
    const wa = this.data.whatsapp;
    if (!wa || !this.canWhatsapp() || this.sending()) return;
    this.sending.set(true);
    try {
      const code = this.selectedCountry()!.dial_code.replace('+', '');
      const phone = code + this.number().replace(/^\+/, '').trim();
      const res: any = await this.api.request(this.api.post('accounts/sendByWhatsapp', { type: wa.type, id: wa.id, phone }));
      if (res?.success) { this.toast.success('DOC_SEND.SENT_WHATSAPP'); this.ref.close(true); }
      else this.toast.error('COMMON.OPS', res?.msg ?? '');
    } catch (e: any) {
      this.toast.error('COMMON.OPS', e?.error?.msg ?? e?.message ?? '');
    } finally {
      this.sending.set(false);
    }
  }
}
