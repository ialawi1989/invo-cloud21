import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { MynumberPipe } from '@core/pipes/mynumber.pipe';
import { presentServerMessage } from '../../services/server-message';
import { CheckOutcome, ServerRulesStore, ShownServerIssue } from '../utils/server-rules-store';

const KEY = 'BANKING_OVERVIEW.BANK_RULES.SERVER.';

/** The server codes there is a text for; any other code is shown with the general text. */
export const SERVER_ISSUE_CODES = [
  'NOT_OBJECT', 'REQUIRED', 'TOO_LONG', 'ENABLED_INVALID', 'MATCH_MISSING', 'MODE_INVALID', 'TEXT_INVALID', 'TEXT_TOO_LONG',
  'TEXT_EMPTY', 'TOO_MANY_WORDS', 'REFERENCE_INVALID', 'NO_CONDITION', 'SIDE_INVALID', 'AMOUNT_INVALID', 'RANGE_REVERSED',
  'ACTION_MISSING', 'TYPE_INVALID', 'OFFSET_MISSING', 'ID_INVALID', 'DESCRIPTION_INVALID', 'VAT_INVALID', 'VAT_ON_JOURNAL',
] as const;

/**
 * What the user has to know about rules that live on the server: loading, a local copy, a refusal, rules that cannot be read, an
 * unanswered save with its "Check" button, the server's problems per rule, and the old rules of this browser (Import / Merge / Skip).
 * It writes nothing by itself: every write is a click.
 */
@Component({
  selector: 'app-rules-server-status',
  standalone: true,
  imports: [CommonModule, TranslateModule, MynumberPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './rules-server-status.component.html',
  styleUrl: './rules-server-status.component.scss',
})
export class RulesServerStatusComponent {
  readonly store = input.required<ServerRulesStore>();
  private translate = inject(TranslateService);

  readonly checking = signal(false);
  readonly checked = signal<CheckOutcome | null>(null);
  readonly importing = signal(false);
  readonly importResult = signal<{ added: number; overflow: number; failed: boolean } | null>(null);

  constructor() { withTranslations('settings/banking-overview'); }

  message(raw: string): string { return presentServerMessage(this.translate, raw); }

  codeKey(issue: ShownServerIssue): string {
    return KEY + 'CODE.' + ((SERVER_ISSUE_CODES as readonly string[]).includes(issue.code) ? issue.code : 'OTHER');
  }

  checkKey(outcome: CheckOutcome): string {
    return KEY + { saved: 'CHECK_SAVED', 'not-saved': 'CHECK_NOT_SAVED', changed: 'CHECK_CHANGED', 'no-answer': 'CHECK_NO_ANSWER' }[outcome];
  }

  async check(): Promise<void> {
    if (this.checking()) return;
    this.checking.set(true);
    this.checked.set(null);
    try { this.checked.set(await this.store().check()); } finally { this.checking.set(false); }
  }

  async importNow(): Promise<void> {
    if (this.importing()) return;
    this.importing.set(true);
    try {
      const { result, added, overflow } = await this.store().importLocal();
      this.importResult.set({ added, overflow, failed: !result.ok });
    } finally {
      this.importing.set(false);
    }
  }

  skip(): void { this.store().skipLocal(); }
}
