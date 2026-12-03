import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { MynumberPipe } from '@core/pipes/mynumber.pipe';

import { MatchOverlay } from './match-overlay';
import { fromMinor } from './match-overlay.money';
import { Suggestion } from './match-overlay.suggest';
import { ReconciliationResult, Side } from './match-overlay.types';

interface MemberView { key: string; dateIso: string | null; text: string; amount: number }

/**
 * "Suggested groups": one statement line against 2 to 4 ledger rows (or the reverse) whose amounts add up. Collapsible, above the
 * tables. A card only SUGGESTS: nothing is matched until the user clicks Accept, and Dismiss hides the card until "Reset manual
 * changes". Accept goes through the overlay's normal manual path, so veto, Save as in-progress and apply-to-form work as for any group.
 */
@Component({
  selector: 'app-match-suggestions',
  standalone: true,
  imports: [CommonModule, TranslateModule, MycurrencyPipe, MynumberPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (info(); as i) {
      @if (!i.idle && found().suggestions.length) {
        <section class="msg" aria-label="{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.SUGGEST.TITLE' | translate }}">
          <button type="button" class="msg-head" [attr.aria-expanded]="open()" (click)="open.set(!open())">
            <span class="msg-title">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.SUGGEST.TITLE' | translate }} ({{ found().suggestions.length | mynumber:0 }})</span>
            <span class="msg-toggle">{{ (open() ? 'BANKING_OVERVIEW.MATCH_OVERLAY.SUGGEST.HIDE' : 'BANKING_OVERVIEW.MATCH_OVERLAY.SUGGEST.SHOW') | translate }}</span>
          </button>
          @if (open()) {
            <p class="msg-note">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.SUGGEST.NEVER_AUTO' | translate }}</p>
            @if (found().truncated.nodes) { <p class="msg-note msg-note--warn">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.SUGGEST.TRUNC_NODES' | translate }}</p> }
            @if (found().truncated.candidates) { <p class="msg-note msg-note--warn">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.SUGGEST.TRUNC_CANDIDATES' | translate }}</p> }
            @if (found().truncated.shown) { <p class="msg-note msg-note--warn">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.SUGGEST.TRUNC_SHOWN' | translate }}</p> }
            @if (refused()) { <p class="msg-note msg-note--warn" role="alert">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.SUGGEST.STALE' | translate }}</p> }
            <ul class="msg-list">
              @for (s of found().suggestions; track s.id) {
                <li class="msg-card" [attr.data-shape]="s.shape">
                  <div class="msg-card-head">
                    <span class="msg-badge">{{ shapeKey(s) | translate }}</span>
                    <span class="msg-meta">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.SUGGEST.SPREAD' | translate }} {{ s.spreadDays | mynumber }}</span>
                  </div>
                  <div class="msg-cols">
                    <div>
                      <div class="msg-col-title">{{ sideKey('statement', s.statementSide) | translate }}: {{ money(s.statementTotal) | mycurrency }}</div>
                      @for (m of members(s, 'statement'); track m.key) {
                        <div class="msg-row"><span>{{ m.dateIso }} {{ m.text }}</span><span>{{ m.amount | mycurrency }}</span></div>
                      }
                    </div>
                    <div>
                      <div class="msg-col-title">{{ sideKey('ledger', s.ledgerSide) | translate }}: {{ money(s.ledgerTotal) | mycurrency }}</div>
                      @for (m of members(s, 'ledger'); track m.key) {
                        <div class="msg-row"><span>{{ m.dateIso }} {{ m.text }}</span><span>{{ m.amount | mycurrency }}</span></div>
                      }
                    </div>
                  </div>
                  <div class="msg-foot">
                    <span class="msg-diff">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.DIFF_WORD' | translate }} {{ money(abs(s.difference)) | mycurrency }}</span>
                    <span class="msg-actions">
                      <button type="button" class="msg-btn msg-btn--accept" (click)="accept(s)">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.SUGGEST.ACCEPT' | translate }}</button>
                      <button type="button" class="msg-btn" (click)="dismiss(s)">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.SUGGEST.DISMISS' | translate }}</button>
                    </span>
                  </div>
                </li>
              }
            </ul>
          }
        </section>
      }
    }
  `,
  styles: [`
    :host { display: block; }
    .msg { border: 1px solid var(--ui-line); border-radius: 8px; background: var(--ui-surface-1); margin: 8px 0; }
    .msg-head { display: flex; width: 100%; justify-content: space-between; align-items: center; gap: 8px; padding: 8px 12px; background: transparent; border: 0; color: inherit; cursor: pointer; font-size: 13px; text-align: start; }
    .msg-title { font-weight: 600; }
    .msg-toggle { font-size: 12px; color: var(--ui-muted); }
    .msg-note { margin: 0; padding: 0 12px 6px; font-size: 12px; color: var(--ui-muted); }
    .msg-note--warn { color: var(--ui-red-text); }
    .msg-list { list-style: none; margin: 0; padding: 0 12px 12px; display: grid; gap: 8px; max-height: 360px; overflow: auto; }
    .msg-card { border: 1px solid var(--ui-line); border-radius: 8px; padding: 8px 10px; font-size: 12px; }
    .msg-card-head { display: flex; gap: 8px; align-items: center; margin-bottom: 6px; }
    .msg-badge { font-size: 11px; padding: 1px 6px; border: 1px solid var(--ui-line); border-radius: 6px; color: var(--ui-muted); }
    .msg-meta { color: var(--ui-muted); }
    .msg-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px 16px; }
    .msg-col-title { font-weight: 600; margin-bottom: 2px; }
    .msg-row { display: flex; justify-content: space-between; gap: 8px; }
    .msg-foot { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: 8px; flex-wrap: wrap; }
    .msg-diff { color: var(--ui-muted); }
    .msg-actions { display: inline-flex; gap: 6px; }
    .msg-btn { font-size: 12px; padding: 3px 10px; border: 1px solid var(--ui-line); border-radius: 6px; background: var(--ui-surface-1); color: inherit; cursor: pointer; }
  `],
})
export class MatchSuggestionsComponent {
  readonly overlay = input.required<MatchOverlay>();
  readonly result = input.required<ReconciliationResult>();

  readonly open = signal(true);
  /** The last Accept was refused as stale. Cleared by the next successful action. */
  readonly refused = signal(false);

  constructor() { withTranslations('settings/banking-overview'); }

  readonly info = computed(() => this.overlay().info(this.result()));
  readonly found = computed(() => this.overlay().suggestions(this.result()));

  money(minor: number): number { return fromMinor(minor, this.overlay().afterDecimal); }
  abs(n: number): number { return Math.abs(n); }

  shapeKey(s: Suggestion): string {
    return s.shape === '1:n' ? 'BANKING_OVERVIEW.MATCH_OVERLAY.SUGGEST.SHAPE_ONE_TO_MANY' : 'BANKING_OVERVIEW.MATCH_OVERLAY.SUGGEST.SHAPE_MANY_TO_ONE';
  }

  sideKey(owner: 'statement' | 'ledger', side: Side): string {
    return `BANKING_OVERVIEW.MATCH_OVERLAY.SIDE.${owner.toUpperCase()}_${side.toUpperCase()}`;
  }

  members(s: Suggestion, kind: 'statement' | 'ledger'): MemberView[] {
    const o = this.overlay();
    const out: MemberView[] = [];
    for (const k of kind === 'statement' ? s.statement : s.ledger) {
      const l = kind === 'statement' ? o.statementLine(k) : o.ledgerLine(k);
      if (l) out.push({ key: k, dateIso: l.dateIso, text: l.reference || l.description, amount: this.money(l.minor) });
    }
    return out;
  }

  accept(s: Suggestion): void {
    this.refused.set(!this.overlay().acceptSuggestion(s.id).ok);
  }

  dismiss(s: Suggestion): void {
    this.overlay().dismissSuggestion(s.id);
  }
}
