import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

/**
 * The strip above the "Not in books" table: the "created: N" counter (the totals above the list never change) and the
 * bulk action for the ticked lines.
 */
@Component({
  selector: 'app-create-entry-bar',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (visible()) {
      <div class="ceb">
        <span class="ceb-count">{{ 'BANKING_OVERVIEW.CREATE_ENTRY.BAR.CREATED' | translate: { count: created() } }}</span>
        @if (unknown() > 0) {
          <span class="ceb-count ceb-count--warn">{{ 'BANKING_OVERVIEW.CREATE_ENTRY.BAR.UNKNOWN' | translate: { count: unknown() } }}</span>
        }
        @if (selected() > 0) {
          <button type="button" class="ceb-btn" [disabled]="busy()" (click)="createSelected.emit()">
            {{ 'BANKING_OVERVIEW.CREATE_ENTRY.BAR.CREATE_SELECTED' | translate: { count: selected() } }}
          </button>
        }
      </div>
    }
  `,
  styles: [`
    .ceb { display: flex; align-items: center; gap: 12px; padding: 6px 12px; border-bottom: 1px solid var(--ui-surface-2); font-size: 12px; }
    .ceb-count { font-weight: 600; color: var(--ui-green-text); }
    .ceb-count--warn { color: var(--ui-amber-text); }
    .ceb-btn { margin-inline-start: auto; padding: 4px 12px; border: 1px solid var(--ui-brand-t600, #207484); border-radius: 6px; background: var(--ui-surface); font-size: 12px; font-weight: 600; color: var(--ui-brand-t600, #207484); cursor: pointer; }
    .ceb-btn:disabled { opacity: .5; cursor: not-allowed; }
  `],
})
export class CreateEntryBarComponent {
  created = input<number>(0);
  unknown = input<number>(0);
  selected = input<number>(0);
  busy = input<boolean>(false);
  /** Whether the user may create anything on this screen at all. */
  enabled = input<boolean>(true);
  createSelected = output<void>();

  visible = () => this.enabled();
}
