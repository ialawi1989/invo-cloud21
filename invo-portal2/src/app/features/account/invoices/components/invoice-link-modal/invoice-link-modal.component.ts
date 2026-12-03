import { Component, ElementRef, OnInit, inject, signal, viewChild, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { copyToClipboard } from '@shared/utils/copy-to-clipboard';
import { TranslateService } from '@ngx-translate/core';

import { EmailChipsComponent } from '../../../../../shared/components/email-chips/email-chips.component';
import { InvoicesService } from '../../services/invoices.service';

export interface InvoiceLinkModalData {
  /** `link` = public invoice link (copy only); `signature` = signing link, optionally emailed to the customer. */
  mode: 'link' | 'signature';
  invoiceId: string;
  customerEmail?: string;
}

/**
 * Legacy `CreateInvoiceLinkComponent` + `SendInvoiceForSignatureComponent` in one dialog. Both ask
 * the backend for a URL when opened (`accounts/createInvoiceLink` / `accounts/sendInvoiceForSignature`
 * without an email only returns the URL); in `signature` mode the link can then be e-mailed to one or more
 * recipients through the same endpoint (`emails`).
 */
@Component({
  selector: 'app-invoice-link-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent, EmailChipsComponent],
  templateUrl: './invoice-link-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './invoice-link-modal.component.scss',
})
export class InvoiceLinkModalComponent implements OnInit {
  data = inject<InvoiceLinkModalData>(MODAL_DATA);
  ref = inject<ModalRef<void>>(MODAL_REF);
  private invoices = inject(InvoicesService);
  private toast = inject(ToastService);
  private translate = inject(TranslateService);
  private host = viewChild<ElementRef<HTMLElement>>('host');

  link = signal('');
  loading = signal(true);
  copied = signal(false);
  emails = signal<string[]>([]);
  private chips = viewChild(EmailChipsComponent);
  sending = signal(false);

  async ngOnInit(): Promise<void> {
    if (this.data.customerEmail) this.emails.set([this.data.customerEmail]);
    try {
      const res: any = this.data.mode === 'link'
        ? await this.invoices.createInvoiceLink({ invoiceId: this.data.invoiceId })
        : await this.invoices.sendInvoiceForSignature({ invoiceId: this.data.invoiceId });
      this.link.set(this.withCurrentOrigin(res?.data?.url ?? ''));
      if (!res?.data?.url) this.toast.error('COMMON.OPS', res?.msg ?? '');
    } catch (e: any) {
      this.toast.error('COMMON.OPS', e?.error?.msg ?? e?.message ?? '');
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * The backend builds the public link with a host from its own environment (a hardcoded
   * `localhost:4200` locally), which is wrong whenever the portal runs elsewhere (e.g. port 4700).
   * These public pages are served by this same app, so keep the backend's path and use the origin
   * the portal is actually running on.
   */
  private withCurrentOrigin(url: string): string {
    if (!url) return url;
    try {
      const u = new URL(url);
      return window.location.origin + u.pathname + u.search + u.hash;
    } catch {
      return url;
    }
  }

  async copy(): Promise<void> {
    if (await copyToClipboard(this.link(), this.host()?.nativeElement)) {
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1500);
    } else {
      this.toast.error(this.translate.instant('INVOICES.VIEW.COPY_FAILED'), undefined, 2500);
    }
  }

  async send(): Promise<void> {
    if (this.chips() && !this.chips()!.flush()) return;
    const emails = this.emails();
    if (!emails.length || this.sending()) return;
    this.sending.set(true);
    try {
      const res: any = await this.invoices.sendInvoiceForSignature({ invoiceId: this.data.invoiceId, emails, language: 'english' });
      if (res?.success) { this.toast.success('DOC_SEND.SENT'); this.ref.close(); }
      else this.toast.error('COMMON.OPS', typeof res === 'string' ? res : (res?.msg ?? ''));
    } catch (e: any) {
      this.toast.error('COMMON.OPS', e?.error?.msg ?? e?.message ?? '');
    } finally {
      this.sending.set(false);
    }
  }
}
