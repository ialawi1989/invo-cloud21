import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { EntityCompletion } from '../utils/entity-selector.util';

/**
 * entity-status-icon
 * ──────────────────
 * Tiny completion indicator shared by every entity-selector display mode (tab,
 * dropdown trigger, popover row, sidebar row). Renders a green check for
 * `done`, an amber half-dot for `partial`, and nothing for `empty`. The
 * `aria-label` keys are host-supplied so the core owns no domain strings and
 * state is never conveyed by colour alone.
 */
@Component({
  selector: 'app-entity-status-icon',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './entity-status-icon.component.html',
  styleUrl: './entity-status-icon.component.scss',
})
export class EntityStatusIconComponent {
  status = input.required<EntityCompletion>();
  /** Translation key for the "done" aria-label. */
  doneLabel = input<string>('PF.ENTITY_SELECTOR.STATUS_DONE');
  /** Translation key for the "partial" aria-label. */
  partialLabel = input<string>('PF.ENTITY_SELECTOR.STATUS_PARTIAL');
}
