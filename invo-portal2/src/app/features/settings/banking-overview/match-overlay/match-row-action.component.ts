import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { MynumberPipe } from '@core/pipes/mynumber.pipe';
import { ModalService } from '@shared/modal/modal.service';

import { CsvRow, MatchedPair, ReconciliationResult } from './match-overlay.types';
import { MatchOverlay } from './match-overlay';
import { MatchPickerData } from './match-picker-dialog.component';

/**
 * The little control at the end of a results row.
 *   - `statement` / `ledger`: an UNMATCHED row: "Match..." opens the picker.
 *   - `matched`: a matched pair: shows where the match came from and "Unmatch" (which dissolves the whole group).
 * It shows nothing while the overlay is idle (the Date order is undecided).
 */
@Component({
  selector: 'app-match-row-action',
  standalone: true,
  imports: [CommonModule, TranslateModule, MynumberPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (info(); as i) {
      @if (!i.idle) {
        <span class="mra">
          @if (mode() === 'matched') {
            @if (group(); as g) {
              @if (g.origin === 'manual') { <span class="mra-badge">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.BADGE_MANUAL' | translate }}</span> }
              @if (g.shape === '1:n') { <span class="mra-badge">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.SHAPE_ONE_TO_MANY' | translate }} {{ g.ledger.length | mynumber }}</span> }
              @if (g.shape === 'n:1') { <span class="mra-badge">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.SHAPE_MANY_TO_ONE' | translate }} {{ g.statement.length | mynumber }}</span> }
              @if (g.sideMismatch) { <span class="mra-badge mra-badge--bad">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.SIDES_DIFFER' | translate }}</span> }
              @if (g.taggedElsewhere) { <span class="mra-badge mra-badge--bad">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.TAGGED' | translate }}</span> }
              <button type="button" class="mra-btn" (click)="unmatch(g.id)">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.UNMATCH' | translate }}</button>
            }
          } @else if (canMatch()) {
            <button type="button" class="mra-btn" (click)="match()">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.MATCH' | translate }}</button>
          }
        </span>
      }
    }
  `,
  styles: [`
    .mra { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; }
    .mra-badge { font-size: 11px; padding: 1px 6px; border: 1px solid var(--ui-line); border-radius: 6px; color: var(--ui-muted); white-space: nowrap; }
    .mra-badge--bad { color: var(--ui-red-text); border-color: var(--ui-red-text); }
    .mra-btn { font-size: 12px; padding: 3px 10px; border: 1px solid var(--ui-line); border-radius: 6px; background: var(--ui-surface-1); color: inherit; cursor: pointer; }
  `],
})
export class MatchRowActionComponent {
  readonly overlay = input.required<MatchOverlay>();
  readonly result = input.required<ReconciliationResult>();
  readonly row = input.required<CsvRow>();
  readonly mode = input.required<'statement' | 'ledger' | 'matched'>();
  readonly pair = input<MatchedPair | null>(null);

  private modal = inject(ModalService);

  constructor() { withTranslations('settings/banking-overview'); }

  readonly info = computed(() => this.overlay().info(this.result()));
  readonly group = computed(() => { const p = this.pair(); return p ? this.overlay().groupOf(p) : null; });
  private key = computed(() => {
    const m = this.mode();
    return m === 'statement' ? this.overlay().statementKeyOf(this.row()) : m === 'ledger' ? this.overlay().ledgerKeyOf(this.row()) : null;
  });
  readonly canMatch = computed(() => {
    const k = this.key();
    const m = this.mode();
    return !!k && m !== 'matched' && this.overlay().canStartFrom(m, k);
  });

  async match(): Promise<void> {
    const anchor = this.key();
    if (!anchor) return;
    await import('./match-picker-dialog.component').then(({ MatchPickerDialogComponent }) => {
      this.modal.open<any, MatchPickerData, boolean>(MatchPickerDialogComponent, {
        size: 'lg', closeOnBackdrop: false,
        data: { overlay: this.overlay(), pick: this.mode() === 'statement' ? 'ledger' : 'statement', anchor },
      });
    });
  }

  unmatch(id: string): void { this.overlay().unmatch(id); }
}
