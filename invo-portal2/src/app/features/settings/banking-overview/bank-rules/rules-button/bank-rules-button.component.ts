import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { TooltipDirective } from '@shared/directives/tooltip.directive';
import { ModalService } from '@shared/modal/services/modal.service';

import type { RulesStore } from '../models/rules-store.types';
import { RuleLinesSnapshot } from '../utils/rule-lines';
import { companyDp } from '../utils/bank-rules-scope';
import type { RulesManagerData } from '../rules-manager/rules-manager-dialog.component';

/**
 * The "Rules" button: opens the manager of the saved rules. Disabled, with a short hint, while the store does not know the company,
 * the employee or the bank account. The host places it inside its guarded branch; opening it creates nothing.
 */
@Component({
  selector: 'app-bank-rules-button',
  standalone: true,
  imports: [CommonModule, TranslateModule, TooltipDirective],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './bank-rules-button.component.html',
  styleUrl: './bank-rules-button.component.scss',
})
export class BankRulesButtonComponent {
  readonly store = input.required<RulesStore>();
  /** The current statement's lines, read when the manager opens. */
  readonly lines = input.required<() => RuleLinesSnapshot>();
  readonly accountName = input<string>('');

  private modal = inject(ModalService);
  readonly opening = signal(false);

  constructor() { withTranslations('settings/banking-overview'); }

  async open(): Promise<void> {
    if (this.store().inert() || this.opening()) return;
    this.store().syncScope();                                  // the rules of the CURRENT company, employee and account
    void this.store().refresh?.();                             // server rules: read them again, others may have changed them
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
