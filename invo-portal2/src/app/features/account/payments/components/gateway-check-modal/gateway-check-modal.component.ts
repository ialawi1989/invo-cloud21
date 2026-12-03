import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';

import { PaymentsService } from '../../services/payments.service';

export interface GatewayCheckData {
  /** The failed payment's reference number — what the gateway is asked about. */
  referenceNumber: string;
}

/**
 * "Payment gateway response" (legacy `gatewayCheckModal`): asks the payment gateway, through the backend, what it says about a
 * failed online payment and shows the gateway's status / message next to the online data saved with the payment, with a shortcut
 * to the invoice it was meant for.
 */
@Component({
  selector: 'app-gateway-check-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, TranslateModule, ModalHeaderComponent],
  templateUrl: './gateway-check-modal.component.html',
  styleUrl: './gateway-check-modal.component.scss',
})
export class GatewayCheckModalComponent implements OnInit {
  readonly data = inject<GatewayCheckData>(MODAL_DATA);
  readonly ref = inject<ModalRef<void>>(MODAL_REF);
  private readonly payments = inject(PaymentsService);
  private readonly router = inject(Router);

  readonly loading = signal(true);
  readonly error = signal('');
  readonly result = signal<any>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.result.set(await this.payments.checkFailedPaymentWithGateway(this.data.referenceNumber));
    } catch (e: any) {
      this.error.set(e?.message || 'Could not check the payment');
    } finally {
      this.loading.set(false);
    }
  }

  openInvoice(): void {
    const id = this.result()?.invoiceId;
    if (!id) return;
    this.ref.dismiss();
    void this.router.navigate(['/account/invoices/view', id]);
  }
}
