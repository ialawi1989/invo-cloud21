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
  templateUrl: './payment-entry-cell.component.html',
  styleUrl: './payment-entry-cell.component.scss',
})
export class PaymentEntryCellComponent {
  canPay = input<boolean>(false);
  busy = input<boolean>(false);
  pay = output<void>();
}
