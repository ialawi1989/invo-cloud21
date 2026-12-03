import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { TooltipDirective } from '@shared/directives/tooltip.directive';

import type { CreateEntryPrefill } from '../../create-entry/create-entry.types';
import { RuleOffer, RuleOffers } from '../rule-offers';
import { conditionsOf, isolated } from '../rule-conditions';
import { prefillOf } from '../rule-prefill';

/** What the cell needs of an entry row and of the Create entry flow (structural, so the page and the modal both fit). */
export interface RuleCellRow { id: string; canCreate: boolean }
export interface RuleCellFlow {
  busy(): boolean;
  createOneWithPrefill(row: any, prefill: CreateEntryPrefill): Promise<void>;
}

/**
 * The saved rule that applies to one "Not in books" line: a "Rule: <name>" badge (its condition in the tooltip) and a "Create from
 * rule" button. The button only opens the Create entry dialog with the rule's suggestion filled in; the user confirms there as ever.
 * Nothing is drawn when no rule applies, the line cannot be created, or the rules are not available (an inert store has none).
 */
@Component({
  selector: 'app-rule-cell',
  standalone: true,
  imports: [CommonModule, TranslateModule, TooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (offer(); as o) {
      <span class="rc">
        <span class="rc-badge" [appTooltip]="tip(o)">{{ 'BANKING_OVERVIEW.BANK_RULES.OFFER.BADGE' | translate }} <bdi dir="auto">{{ o.rule.name }}</bdi></span>
        <button type="button" class="rc-btn" [disabled]="flow().busy()" (click)="create(o)">{{ 'BANKING_OVERVIEW.BANK_RULES.OFFER.CREATE' | translate }}</button>
      </span>
    }
  `,
  styles: [`
    .rc { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; }
    .rc-badge { font-size: 11px; padding: 1px 6px; border: 1px solid var(--ui-line); border-radius: 6px; color: var(--ui-muted); max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .rc-btn { font-size: 12px; padding: 3px 10px; border: 1px solid var(--ui-line); border-radius: 6px; background: var(--ui-surface-1); color: inherit; cursor: pointer; }
    .rc-btn:disabled { opacity: .5; cursor: not-allowed; }
  `],
})
export class RuleCellComponent {
  readonly offers = input.required<RuleOffers>();
  readonly entry = input.required<RuleCellRow>();
  readonly flow = input.required<RuleCellFlow>();

  private translate = inject(TranslateService);

  constructor() { withTranslations('settings/banking-overview'); }

  readonly offer = computed<RuleOffer | null>(() => (this.entry().canCreate ? this.offers().offerFor(this.entry().id) : null));

  /** The rule's condition, for the tooltip. */
  tip(o: RuleOffer): string {
    const t = (k: string) => this.translate.instant('BANKING_OVERVIEW.BANK_RULES.LIST.' + k);
    return conditionsOf(o.rule)
      .map(c => `${t(c.field)} ${t(c.mode === 'pattern' ? 'PATTERN' : 'CONTAINS')}: ${c.items.map(isolated).join(' + ')}`)
      .join(' · ');
  }

  /** Only from the user's click, and it only opens the dialog. */
  async create(o: RuleOffer): Promise<void> {
    await this.flow().createOneWithPrefill(this.entry(), prefillOf(o.rule));
  }
}
