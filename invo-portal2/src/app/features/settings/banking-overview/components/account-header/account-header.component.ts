import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';

/**
 * Small "which account am I looking at" header reused across the
 * transactions ledger, the reconciliations list and the reconciliation
 * workspace — avoids re-implementing the same name/type/balance strip
 * three times.
 */
@Component({
  selector: 'app-banking-account-header',
  standalone: true,
  imports: [CommonModule, TranslateModule, MycurrencyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './account-header.component.html',
  styleUrl: './account-header.component.scss',
})
export class AccountHeaderComponent {
  name    = input<string | null>('');
  type    = input<string | null>('');
  balance = input<number | null>(null);
}
