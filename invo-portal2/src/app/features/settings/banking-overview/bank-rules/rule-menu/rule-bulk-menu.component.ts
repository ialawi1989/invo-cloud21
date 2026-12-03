import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { MynumberPipe } from '@core/pipes/mynumber.pipe';
import { DropdownMenuBtnComponent, DropdownMenuBtnItem } from '@shared/components/dropdown-menu-btn/dropdown-menu-btn.component';

import type { CreateEntryPrefill } from '../../create-entry/models/create-entry.types';
import { OfferGroup, RuleOffers } from '../utils/rule-offers';
import { prefillOf } from '../utils/rule-prefill';

/** What the menu needs of the Create entry flow. */
export interface RuleMenuFlow {
  busy(): boolean;
  selected: { set(ids: Set<string>): void };
  createSelectedWithPrefill(prefill: CreateEntryPrefill): Promise<void>;
}

/**
 * "Create all from rule": one entry per saved rule that applies to creatable "Not in books" lines, with how many lines. Choosing one
 * selects exactly THAT rule's lines and opens the existing Bulk dialog with the rule's type and offset account filled in: its review
 * screen and run button are the confirmation. It also says, never as "no match", when rules were paused because they were too slow or
 * the lines are still being checked.
 */
@Component({
  selector: 'app-rule-bulk-menu',
  standalone: true,
  imports: [CommonModule, TranslateModule, MynumberPipe, DropdownMenuBtnComponent],
  providers: [MynumberPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './rule-bulk-menu.component.html',
  styleUrl: './rule-bulk-menu.component.scss',
})
export class RuleBulkMenuComponent {
  readonly offers = input.required<RuleOffers>();
  readonly flow = input.required<RuleMenuFlow>();

  private number = inject(MynumberPipe);

  constructor() { withTranslations('settings/banking-overview'); }

  readonly groups = computed(() => this.offers().groups());
  readonly paused = computed(() => this.offers().pausedRules());

  readonly items = computed<DropdownMenuBtnItem[]>(() =>
    this.groups().map(g => ({ label: `${g.rule.name} (${this.number.transform(g.rowIds.length, 0)})`, click: () => { void this.run(g); } })));

  /** Selects exactly this rule's lines and opens the Bulk dialog; nothing is created until the user runs it there. */
  async run(g: OfferGroup): Promise<void> {
    if (this.flow().busy()) return;
    this.flow().selected.set(new Set(g.rowIds));
    await this.flow().createSelectedWithPrefill(prefillOf(g.rule));
  }
}
