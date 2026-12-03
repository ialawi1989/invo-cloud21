import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';

/** `dbTable` value → route segment of the record's view page (legacy statement-paper links). */
const LINK_ROUTES: Record<string, string> = {
  'Invoice': 'invoices',
  'Credit Note': 'credit-notes',
  'Invoice Payment': 'payments',
  'Supplier Credits': 'supplier-credit',
  'Billing Payment': 'bills-payment',
  'Expense': 'expense',
  'Journals': 'journal',
  'Billing': 'bills',
};

const num = (v: unknown): number => {
  const n = parseFloat(v as string);
  return isNaN(n) ? 0 : n;
};

/**
 * Supplier statement of account (legacy `statement-paper` of the supplier dashboard): account summary + the
 * transaction table with running balance. Summary/total math is unchanged —
 * opening-balance rows feed the opening balance, every other row feeds the
 * invoiced / received sums.
 */
@Component({
  selector: 'app-supplier-statement',
  standalone: true,
  imports: [CommonModule, RouterLink, TranslateModule, MycurrencyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './supplier-statement.component.html',
  styleUrl: './supplier-statement.component.scss',
})
export class SupplierStatementComponent {
  rows = input<any[]>([]);
  supplierName = input<string>('');
  from = input<string>('');
  to = input<string>('');
  filterType = input<string>('all');

  protected readonly num = num;

  isOpening = (r: any) => String(r?.accountName ?? '').toLowerCase() === 'opening balance';

  summary = computed(() => {
    let openingBalance = 0, billedAmount = 0, amountPaid = 0;
    for (const r of this.rows()) {
      // Each opening row carries the running balance, so the last one is the opening balance (summing double-counts).
      if (this.isOpening(r)) openingBalance = num(r.Balance);
      else { billedAmount += num(r.amount); amountPaid += num(r.payment); }
    }
    return { openingBalance, billedAmount, amountPaid, balanceDue: openingBalance + billedAmount + amountPaid };
  });

  totals = computed(() => {
    let amount = 0, payment = 0;
    for (const r of this.rows()) { amount += num(r.amount); payment += num(r.payment); }
    return { amount, payment };
  });

  linkFor(r: any): any[] | null {
    const seg = LINK_ROUTES[r?.dbTable];
    return seg && r.referenceId ? ['/account', seg, 'view', r.referenceId] : null;
  }

  billsOf(r: any): { id: string; number: string }[] {
    const d = r?.details;
    if (!d) return [];
    const one = (x: any) => ({ id: x.billingId || x.BillingId, number: x.billingNumber || x.BillingNumber });
    const list = Array.isArray(d.billings) && d.billings.length ? d.billings.map(one) : [one(d)];
    return list.filter((x: any) => x.number);
  }
}
