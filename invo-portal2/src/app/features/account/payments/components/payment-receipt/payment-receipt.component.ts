import { Component, computed, inject, input, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { CompanyService } from '@core/auth/services/company.service';
import { MathUtils } from '@core/math/math-helpers';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';

import { InvoicePayment } from '../../../models/invoice-payment.model';

/** Payment receipt (legacy `reciept-paper`): who paid, how, how much, and which invoices it settled. */
@Component({
  selector: 'app-payment-receipt',
  standalone: true,
  imports: [CommonModule, RouterLink, TranslateModule, MycurrencyPipe],
  templateUrl: './payment-receipt.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './payment-receipt.component.scss',
})
export class PaymentReceiptComponent {
  private company = inject(CompanyService);

  payment = input.required<InvoicePayment>();

  companyName = computed(() => this.company.currentCompany()?.name ?? '');
  logo = computed(() => {
    const c: any = this.company.currentCompany();
    return c?.mediaUrl?.defaultUrl || c?.logoUrl || c?.logo || '';
  });
  address = computed(() => {
    const a: any = this.payment().customerAddress;
    return typeof a?.toString === 'function' && a.title ? String(a.toString()).trim() : '';
  });
  equivalent = computed(() => MathUtils.multiply(this.payment().tenderAmount, this.payment().rate));
}
