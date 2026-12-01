import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';

import { SavedHash, capList, dayOf } from './duplicate-warning.rules';
import { DuplicateWatch } from './duplicate-watch';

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
  template: `
    @if (visible()) {
      <div class="dw" role="status">
        @if (overlapView(); as o) {
          <p class="dw-warn">
            {{ 'BANKING_OVERVIEW.DUPLICATE.OVERLAP' | translate: { count: o.total } }}
            @for (p of o.shown; track p.id; let last = $last) {
              <span class="dw-period">{{ 'BANKING_OVERVIEW.DUPLICATE.PERIOD' | translate: { from: day(p.from), to: day(p.to), status: ('BANKING_OVERVIEW.DUPLICATE.STATUS.' + statusKey(p.status)) | translate } }}</span>@if (!last) {, }
            }
            @if (o.more) { {{ 'BANKING_OVERVIEW.DUPLICATE.AND_MORE' | translate: { count: o.more } }} }
          </p>
        }
        @if (same(); as s) {
          <p class="dw-warn">{{ 'BANKING_OVERVIEW.DUPLICATE.SAME_FILE' | translate: { date: day(s.savedAt), name: s.name } }}</p>
        }
        @if (watch()?.listFailed()) { <p class="dw-note">{{ 'BANKING_OVERVIEW.DUPLICATE.LIST_FAILED' | translate }}</p> }
        <p class="dw-note">{{ 'BANKING_OVERVIEW.DUPLICATE.BROWSER_NOTE' | translate }}</p>
      </div>
    }
  `,
  styles: [`
    :host { display: block; }
    .dw { margin: 8px 0; padding: 8px 12px; border: 1px solid var(--ui-line); border-radius: 8px; background: var(--ui-surface-1); font-size: 13px; }
    .dw p { margin: 0; }
    .dw p + p { margin-top: 4px; }
    .dw-warn { color: var(--ui-text); }
    .dw-period { white-space: nowrap; }
    .dw-note { font-size: 12px; color: var(--ui-muted); }
  `],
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
