import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { CompanyService } from '@core/auth/services/company.service';

export interface DiscountValue {
  amount: number;
  percentage: boolean;
}

/**
 * Amount + "% / fixed" input used on document lines and totals (legacy `discount-field`).
 * Emits `{ amount, percentage }` on every edit; the parent applies caps/recalculation.
 */
@Component({
  selector: 'app-discount-field',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './discount-field.component.html',
  styleUrl: './discount-field.component.scss',
})
export class DiscountFieldComponent {
  amount = input<number>(0);
  percentage = input<boolean>(true);
  disabled = input<boolean>(false);
  elmId = input<string>('');
  private company = inject(CompanyService);
  /** Label of the fixed-amount mode; defaults to the company's currency symbol (BHD, SAR, $ …). */
  currencyLabel = input<string>('');
  symbol = computed(() => this.currencyLabel() || this.company.settings()?.settings?.currencySymbol || '¤');

  changed = output<DiscountValue>();

  onAmount(raw: string): void {
    const n = parseFloat(raw);
    this.changed.emit({ amount: isNaN(n) || n < 0 ? 0 : n, percentage: this.percentage() });
  }

  togglePercentage(): void {
    this.changed.emit({ amount: this.amount(), percentage: !this.percentage() });
  }
}
