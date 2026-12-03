import { ChangeDetectionStrategy, Component, output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

/**
 * The one "Translation" link used across every form to open the shared
 * translation modal — a globe icon + label in the brand colour. Use this
 * everywhere so the affordance is identical (never hand-roll a per-form
 * translate button/link).
 *
 * @example
 *   <app-translate-link (clicked)="openNameTranslationModal()"/>
 */
@Component({
  selector: 'app-translate-link',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './translate-link.component.html',
  styleUrl: './translate-link.component.scss',
})
export class TranslateLinkComponent {
  /** Fires when the link is clicked — open the translation modal here. */
  clicked = output<void>();
}
