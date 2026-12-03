import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';

import { SavedHash, capList, dayOf } from './utils/duplicate-warning.rules';
import { DuplicateWatch } from './utils/duplicate-watch';

/**
 * The duplicate statement banner. A warning only: no button, nothing it can block. It shows
 *   - the saved periods of the account that overlap the statement's dates (a few, then "and N more"),
 *   - that this exact file was already saved for this account (a hint, not proof),
 *   - a quiet note when the periods could not be read,
 *   - a note that the check only knows this browser.
 * The save dialog passes `sameFile` alone (no watch).
 */
@Component({
  selector: 'app-duplicate-warning',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './duplicate-warning.component.html',
  styleUrl: './duplicate-warning.component.scss',
})
export class DuplicateWarningComponent {
  readonly watch = input<DuplicateWatch | null>(null);
  /** Overrides the watch's same-file answer (the save dialog has no watch). */
  readonly sameFile = input<SavedHash | null | undefined>(undefined);

  constructor() { withTranslations('settings/banking-overview'); }

  readonly same = computed(() => (this.sameFile() !== undefined ? this.sameFile() : this.watch()?.sameFile() ?? null));
  readonly overlapView = computed(() => {
    const list = this.watch()?.overlaps() ?? [];
    if (!list.length) return null;
    const { shown, more } = capList(list);
    return { total: list.length, shown, more };
  });
  /** Nothing to say: the banner takes no space. The browser note only comes with a warning or a loaded file. */
  readonly visible = computed(() => !!this.overlapView() || !!this.same() || !!this.watch()?.listFailed() || !!this.watch()?.hasFile());

  day(text: string | null | undefined): string { return dayOf(text) ?? ''; }
  statusKey(status: string): string { return status === 'reconciled' ? 'RECONCILED' : status === 'in-progress' ? 'IN_PROGRESS' : 'OTHER'; }
}
