import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

/**
 * Status pill for coupon SETS (`kind="set"`: active / inactive / consumed) and
 * for individual COUPONS (`kind="coupon"`), colours and labels as legacy.
 */
@Component({
  selector: 'app-coupon-status-badge',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './coupon-status-badge.component.html',
  styleUrl: './coupon-status-badge.component.scss',
})
export class CouponStatusBadgeComponent {
  status = input<string>('');
  kind = input<'set' | 'coupon'>('set');
}
