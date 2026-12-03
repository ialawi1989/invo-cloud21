import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

/**
 * DesktopOnlyNoticeComponent
 * ──────────────────────────
 * Drop-in full-screen overlay for builder pages that can't be used on a
 * phone (Table Management, Receipt Builder, etc.). The host's CSS-only
 * `@media` query reveals the overlay below `768 px` viewport width and
 * disables pointer events on the underlying page.
 *
 * Usage:
 *   <app-desktop-only-notice
 *     [titleKey]="'COMMON.DESKTOP_ONLY.TITLE'"
 *     [bodyKey]="'COMMON.DESKTOP_ONLY.BODY'"
 *   />
 *
 * Sits inside the page (not at app root) so each page can opt in
 * independently without bolting a global guard onto every route.
 * The default keys point at COMMON.DESKTOP_ONLY.* which lives in the
 * base i18n bundle, so no per-feature translations are required.
 */
@Component({
  selector: 'app-desktop-only-notice',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './desktop-only-notice.component.html',
  styleUrl: './desktop-only-notice.component.scss',
})
export class DesktopOnlyNoticeComponent {
  /** i18n key for the heading. Defaults to a generic copy under
   *  `COMMON.DESKTOP_ONLY` so most callers just drop the component
   *  in without props. */
  titleKey = input<string>('COMMON.DESKTOP_ONLY.TITLE');
  bodyKey  = input<string>('COMMON.DESKTOP_ONLY.BODY');
}
