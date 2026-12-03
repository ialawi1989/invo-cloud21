import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { MynumberPipe } from '@core/pipes/mynumber.pipe';

import { MatchOverlay } from './match-overlay';
import { ReconciliationResult } from './match-overlay.types';

/**
 * What the overlay wants the user to know about the current result, and the one global action: "Reset manual changes".
 * Nothing shows when there is nothing to say.
 */
@Component({
  selector: 'app-match-overlay-bar',
  standalone: true,
  imports: [CommonModule, TranslateModule, MynumberPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (info(); as i) {
      @if (i.idle) {
        <p class="mob-note">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.IDLE_NOTE' | translate }}</p>
      } @else {
        @if (i.manualGroups || i.vetoed || i.dismissed) {
          <div class="mob-row">
            <span>{{ i.manualGroups | mynumber:0 }} {{ 'BANKING_OVERVIEW.MATCH_OVERLAY.MANUAL_COUNT' | translate }}@if (i.vetoed) { · {{ i.vetoed | mynumber:0 }} {{ 'BANKING_OVERVIEW.MATCH_OVERLAY.VETOED_COUNT' | translate }} }@if (i.dismissed) { · {{ i.dismissed | mynumber:0 }} {{ 'BANKING_OVERVIEW.MATCH_OVERLAY.SUGGEST.DISMISSED_COUNT' | translate }} }</span>
            <button type="button" class="mob-btn" (click)="overlay().reset()">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.RESET' | translate }}</button>
          </div>
        }
        @if (i.stale) { <p class="mob-note mob-note--warn" role="alert">{{ i.stale | mynumber:0 }} {{ 'BANKING_OVERVIEW.MATCH_OVERLAY.STALE_NOTE' | translate }}</p> }
        @if (i.feeGroups) { <p class="mob-note">{{ i.feeGroups | mynumber:0 }} {{ 'BANKING_OVERVIEW.MATCH_OVERLAY.FEE_NOTE' | translate }}</p> }
        @if (i.mismatched) { <p class="mob-note mob-note--warn">{{ i.mismatched | mynumber:0 }} {{ 'BANKING_OVERVIEW.MATCH_OVERLAY.MISMATCH_NOTE' | translate }}</p> }
        @if (i.unsigned) { <p class="mob-note">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.UNSIGNED_NOTE' | translate }}</p> }
      }
    }
  `,
  styles: [`
    :host { display: block; }
    .mob-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; font-size: 13px; }
    .mob-btn { font-size: 12px; padding: 3px 10px; border: 1px solid var(--ui-line); border-radius: 6px; background: var(--ui-surface-1); color: inherit; cursor: pointer; }
    .mob-note { margin: 6px 0 0; font-size: 12px; color: var(--ui-muted); }
    .mob-note--warn { color: var(--ui-red-text); }
  `],
})
export class MatchOverlayBarComponent {
  readonly overlay = input.required<MatchOverlay>();
  readonly result = input.required<ReconciliationResult>();

  constructor() { withTranslations('settings/banking-overview'); }

  readonly info = computed(() => this.overlay().info(this.result()));
}
