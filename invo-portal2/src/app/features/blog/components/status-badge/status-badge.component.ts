import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

/**
 * Color-coded status pill shared by Posts and Comments lists.
 *
 *   draft     → slate
 *   published → green
 *   scheduled → blue
 *   visible   → green
 *   pending   → amber
 *   flagged   → red
 *   deleted   → slate
 *
 * Label is rendered via i18n key `BLOG.STATUS.<UPPERCASE>`.
 */
@Component({
  selector: 'app-blog-status-badge',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './status-badge.component.html',
  styleUrl: './status-badge.component.scss',
})
export class StatusBadgeComponent {
  status = input.required<string>();
}
