import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

/**
 * The "Record payment" button of a "Not in books" row (Phase 1B). It sits beside the shared create-entry cell and shows
 * nothing unless the line may be paid: a line that already has a result (created / not found / unknown) has `canPay`
 * false, so it never offers a second payment.
 */
@Component({
  selector: 'app-payment-entry-cell',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (canPay()) {
      <button type="button" class="pec-btn" [disabled]="busy()" (click)="pay.emit()">{{ 'BANKING_OVERVIEW.PAYMENT_ENTRY.CELL_PAY' | translate }}</button>
    }
  `,
  styles: [`
    :host { display: inline-block; }
    .pec-btn { padding: 3px 10px; border: 1px solid var(--ui-line); border-radius: 6px; background: var(--ui-surface-2); font-size: 11px; font-weight: 600; color: var(--ui-text); cursor: pointer; white-space: nowrap; }
    .pec-btn:hover:not(:disabled) { background: var(--ui-line); }
    .pec-btn:disabled { opacity: .5; cursor: not-allowed; }
  `],
})
export class PaymentEntryCellComponent {
  canPay = input<boolean>(false);
  busy = input<boolean>(false);
  pay = output<void>();
}
