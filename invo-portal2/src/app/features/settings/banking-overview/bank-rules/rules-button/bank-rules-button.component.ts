import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { TooltipDirective } from '@shared/directives/tooltip.directive';
import { ModalService } from '@shared/modal/modal.service';

import { BankRulesStore } from '../bank-rules.store';
import { RuleLinesSnapshot } from '../rule-lines';
import { companyDp } from '../bank-rules-scope';
import type { RulesManagerData } from '../rules-manager/rules-manager-dialog.component';

/**
 * The "Rules" button: opens the manager of the saved rules. Disabled, with a short hint, while the store does not know the company,
 * the employee or the bank account. The host places it inside its guarded branch; opening it creates nothing.
 */
@Component({
  selector: 'app-bank-rules-button',
  standalone: true,
  imports: [CommonModule, TranslateModule, TooltipDirective],
  changeDetection: ChangeDetectionStrategy.Default,
  template: `
    <span class="rb">
      <button type="button" class="btn btn-default" [disabled]="store().inert() || opening()"
              [appTooltip]="'BANKING_OVERVIEW.BANK_RULES.BUTTON_TIP' | translate" (click)="open()">
        {{ 'BANKING_OVERVIEW.BANK_RULES.BUTTON' | translate }}
      </button>
      @if (store().inert()) { <span class="rb-hint">{{ 'BANKING_OVERVIEW.BANK_RULES.INERT_HINT' | translate }}</span> }
    </span>
  `,
  styles: [`
    .rb { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 8px; }
    .rb-hint { font-size: 12px; color: var(--ui-muted); }
  `],
})
export class BankRulesButtonComponent {
  readonly store = input.required<BankRulesStore>();
  /** The current statement's lines, read when the manager opens. */
  readonly lines = input.required<() => RuleLinesSnapshot>();
  readonly accountName = input<string>('');

  private modal = inject(ModalService);
  readonly opening = signal(false);

  constructor() { withTranslations('settings/banking-overview'); }

  async open(): Promise<void> {
    if (this.store().inert() || this.opening()) return;
    this.store().syncScope();                                  // the rules of the CURRENT company, employee and account
    this.opening.set(true);
    try {
      const { RulesManagerDialogComponent } = await import('../rules-manager/rules-manager-dialog.component');
      this.modal.open<any, RulesManagerData, void>(RulesManagerDialogComponent, {
        size: 'lg',
        data: { store: this.store(), lines: this.lines(), accountName: this.accountName(), dp: companyDp() },
      });
    } finally {
      this.opening.set(false);
    }
  }
}
