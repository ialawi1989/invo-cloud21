import '../../../account-i18n';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { DiscountFieldComponent, DiscountValue } from '@shared/components/discount-field/discount-field.component';
import { SegmentedToggleComponent, SegmentedToggleOption } from '@shared/components/segmented-toggle/segmented-toggle.component';

import { Bill } from '../../../models/bill.model';

/**
 * Notes + totals block under the lines of a bill (and of a recurring bill's template): sub total, the bill
 * discount (amount or %, taken before or after tax, optionally including the tax of an inclusive-tax bill),
 * tax, rounding and total. It edits the bill in place and raises `changed`.
 */
@Component({
  selector: 'app-bill-totals',
  standalone: true,
  imports: [FormsModule, TranslateModule, MycurrencyPipe, DiscountFieldComponent, SegmentedToggleComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './bill-totals.component.html',
  styleUrl: './bill-totals.component.scss',
})
export class BillTotalsComponent {
  bill = input.required<Bill>();
  changed = output<void>();

  readonly when: SegmentedToggleOption[] = [
    { value: 'before', label: 'BILLS.FORM.BEFORE_TAX' },
    { value: 'after', label: 'BILLS.FORM.AFTER_TAX' },
  ];

  get whenValue(): string { return this.bill().applyDiscountBeforeTax ? 'before' : 'after'; }

  onNote(v: string): void { this.bill().note = v; this.changed.emit(); }

  onDiscount(d: DiscountValue): void {
    const b = this.bill();
    b.discountAmount = d.amount;
    b.discountPercentage = d.percentage;
    b.calculateTotal();
    this.changed.emit();
  }

  onWhen(v: string): void { const b = this.bill(); b.applyDiscountBeforeTax = v === 'before'; b.calculateTotal(); this.changed.emit(); }

  onIncludesTax(on: boolean): void { const b = this.bill(); b.discountIncludesTax = on; b.applyDiscountIncludesTaxToLines(); this.changed.emit(); }
}
