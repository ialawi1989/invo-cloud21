import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { MynumberPipe } from '@core/pipes/mynumber.pipe';

import { MatchOverlay } from '../utils/match-overlay';
import { fromMinor } from '../utils/match-overlay.money';
import { Suggestion } from '../utils/match-overlay.suggest';
import { ReconciliationResult, Side } from '../models/match-overlay.types';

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
  templateUrl: './match-suggestions.component.html',
  styleUrl: './match-suggestions.component.scss',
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
