import { Component, computed, inject, input, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { CompanyService } from '@core/auth/services/company.service';
import { MathUtils } from '@core/math/math-helpers';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';

import { BillingPayment } from '../../../models/billing-payment.model';

/** Payment receipt (legacy `reciept-paper`): who paid, how, how much, and which invoices it settled. */
@Component({
  selector: 'app-bill-payment-receipt',
  standalone: true,
  imports: [CommonModule, RouterLink, TranslateModule, MycurrencyPipe],
  templateUrl: './bill-payment-receipt.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './bill-payment-receipt.component.scss',
})
export class BillPaymentReceiptComponent {
  private company = inject(CompanyService);

  payment = input.required<BillingPayment>();

  companyName = computed(() => this.company.currentCompany()?.name ?? '');
  logo = computed(() => {
    const c: any = this.company.currentCompany();
    return c?.mediaUrl?.defaultUrl || c?.logoUrl || c?.logo || '';
  });
  equivalent = computed(() => MathUtils.multiply(this.payment().tenderAmount, this.payment().rate));
}
