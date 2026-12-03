import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

/** Campaign status pill — legacy `status-badge` (inactive grey, ended, stopped red, active info). */
@Component({
  selector: 'app-campaign-status-badge',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './campaign-status-badge.component.html',
  styleUrl: './campaign-status-badge.component.scss',
})
export class CampaignStatusBadgeComponent {
  status = input<string>('');
}
