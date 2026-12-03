import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { TooltipDirective } from '@shared/directives/tooltip.directive';

import type { CreateEntryPrefill } from '../../create-entry/models/create-entry.types';
import { RuleOffer, RuleOffers } from '../utils/rule-offers';
import { conditionsOf, isolated } from '../utils/rule-conditions';
import { prefillOf } from '../utils/rule-prefill';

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
  templateUrl: './rule-cell.component.html',
  styleUrl: './rule-cell.component.scss',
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
