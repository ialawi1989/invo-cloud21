import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { LineState } from '../create-entry.types';

/**
 * The action cell of a "Not in books" row, shared by the reconciliation modal and the file page:
 *   - nothing sent yet      → the "Create entry" button;
 *   - created               → a "Created" badge (no button);
 *   - created, not found    → a warning badge with the returned id (no button: it exists, never create it again);
 *   - unknown               → a warning badge and "Check ledger" (no create until the user has checked).
 */
@Component({
  selector: 'app-create-entry-cell',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (state()?.kind) {
      @case ('created') {
        <span class="cec-badge cec-badge--ok">{{ 'BANKING_OVERVIEW.CREATE_ENTRY.CELL.CREATED' | translate }}</span>
      }
      @case ('not-found') {
        <span class="cec-badge cec-badge--warn">{{ 'BANKING_OVERVIEW.CREATE_ENTRY.CELL.NOT_FOUND' | translate }}</span>
        <span class="cec-msg">{{ 'BANKING_OVERVIEW.CREATE_ENTRY.CELL.NOT_FOUND_ID' | translate: { id: returnedId() } }}</span>
      }
      @case ('unknown') {
        <span class="cec-badge cec-badge--warn">{{ 'BANKING_OVERVIEW.CREATE_ENTRY.CELL.UNKNOWN' | translate }}</span>
        <span class="cec-msg">{{ 'BANKING_OVERVIEW.CREATE_ENTRY.CELL.UNKNOWN_MSG' | translate }}</span>
        <button type="button" class="cec-btn" [disabled]="busy()" (click)="check.emit()">{{ 'BANKING_OVERVIEW.CREATE_ENTRY.CELL.CHECK_LEDGER' | translate }}</button>
      }
      @default {
        @if (canCreate()) {
          <button type="button" class="cec-btn cec-btn--primary" [disabled]="busy()" (click)="create.emit()">{{ 'BANKING_OVERVIEW.CREATE_ENTRY.CELL.CREATE' | translate }}</button>
        }
      }
    }
  `,
  styles: [`
    :host { display: inline-flex; flex-direction: column; align-items: flex-start; gap: 3px; }
    .cec-badge { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; background: var(--ui-surface-2); color: var(--ui-muted); }
    .cec-badge--ok { background: var(--ui-green-soft); color: var(--ui-green-text); }
    .cec-badge--warn { background: var(--ui-amber-soft); color: var(--ui-amber-text); }
    .cec-msg { font-size: 11px; color: var(--ui-muted); max-width: 220px; overflow-wrap: anywhere; }
    .cec-btn { padding: 3px 10px; border: 1px solid var(--ui-line); border-radius: 6px; background: var(--ui-surface-2); font-size: 11px; font-weight: 600; color: var(--ui-text); cursor: pointer; white-space: nowrap; }
    .cec-btn:hover:not(:disabled) { background: var(--ui-line); }
    .cec-btn:disabled { opacity: .5; cursor: not-allowed; }
    .cec-btn--primary { border-color: var(--ui-brand-t600, #207484); color: var(--ui-brand-t600, #207484); background: var(--ui-surface); }
  `],
})
export class CreateEntryCellComponent {
  state = input<LineState | null>(null);
  canCreate = input<boolean>(false);
  busy = input<boolean>(false);
  create = output<void>();
  check = output<void>();

  readonly returnedId = computed(() => {
    const s = this.state();
    return s?.kind === 'not-found' ? s.id : '';
  });
}
