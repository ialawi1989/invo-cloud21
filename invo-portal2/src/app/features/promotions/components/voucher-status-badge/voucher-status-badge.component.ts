import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { VouchersStatues } from '../../models/vouchers.model';

/** Status pill, colours as the legacy voucher `status-badge`. */
@Component({
  selector: 'app-voucher-status-badge',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './voucher-status-badge.component.html',
  styleUrl: './voucher-status-badge.component.scss',
})
export class VoucherStatusBadgeComponent {
  status = input<VouchersStatues | string>('');
  /** i18n namespace holding the STATUS.* labels (gift vouchers by default; points pass their own). */
  keyPrefix = input<string>('PROMOTIONS.PROMOTIONS_VOUCHERS.');
}
