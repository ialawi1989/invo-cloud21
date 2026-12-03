import '../../../features/account/account-i18n';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { CompanyService } from '@core/auth/services/company.service';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';

/** One row of `getInvoiceJournal` / `getEstimateJournal` etc — `defaultJournals[]`. */
export interface DocJournalRow {
  accountType: string;
  debit?: number | null;
  credit?: number | null;
}

/**
 * "Journal" tab under a document's paper: the accounting entries it posted (account / debit /
 * credit), totalled, in the company's base currency. Generic — any document view can drop this in
 * as long as it has rows shaped `{accountType, debit, credit}` (invoice, bill, credit note, …).
 */
@Component({
  selector: 'app-doc-journal-tab',
  standalone: true,
  imports: [TranslateModule, MycurrencyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './doc-journal-tab.component.scss',
  templateUrl: './doc-journal-tab.component.html',
})
export class DocJournalTabComponent {
  private company = inject(CompanyService);

  rows = input<DocJournalRow[]>([]);
  /** Document-type heading above the table (e.g. "Invoice", "Estimate"). */
  heading = input<string>('');
  /** The base-currency note (shown once, above the first table). */
  showNote = input<boolean>(true);

  currencyCode = computed(() => this.company.settings()?.settings?.currencySymbol ?? '');
  totalDebit = computed(() => this.rows().reduce((s, r) => s + (Number(r.debit) || 0), 0));
  totalCredit = computed(() => this.rows().reduce((s, r) => s + (Number(r.credit) || 0), 0));
}
