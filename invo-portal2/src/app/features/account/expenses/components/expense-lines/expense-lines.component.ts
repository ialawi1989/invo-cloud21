import '../../../account-i18n';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';

import { Expense, ExpenseLine } from '../../../models/expense.model';
import { DocumentLineEditor } from '../../../services/document-line-editor';
import { DocLinesTableComponent } from '../../../components/doc-lines-table/doc-lines-table.component';
import { DocLinesConfig } from '../../../components/doc-lines-table/models/doc-lines.types';

/**
 * The lines of an expense (and of a recurring expense's template) in the shared document lines table - an expense
 * account, a note, an amount and a tax per line, like every other document - with the notes box and the totals
 * under it. It edits the expense in place through the given line editor and raises `changed`.
 */
@Component({
  selector: 'app-expense-lines',
  standalone: true,
  imports: [FormsModule, TranslateModule, MycurrencyPipe, DocLinesTableComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './expense-lines.component.html',
  styleUrl: './expense-lines.component.scss',
})
export class ExpenseLinesComponent {
  expense = input.required<Expense>();
  editor = input.required<DocumentLineEditor>();
  formStatus = input<string>('new');
  changed = output<void>();

  readonly config: DocLinesConfig = {
    columns: [
      { key: 'account', type: 'account', label: 'EXPENSES.FORM.EXPENSE_ACCOUNT', field: 'accountId', required: true, width: '300px' },
      { key: 'note', type: 'text', label: 'DOC_LINES.DESCRIPTION', field: 'note' },
      { key: 'amount', type: 'money', label: 'EXPENSES.FORM.AMOUNT', field: 'amount', width: '150px', required: true, min: 0.001 },
      { key: 'tax', type: 'tax', label: 'DOC_LINES.COL_TAX', width: '190px' },
      { key: 'total', type: 'amount', label: 'EXPENSES.FORM.LINE_TOTAL', width: '130px' },
    ],
    itemSearch: async () => ({ list: [], hasNext: false }),
    isBlank: l => !l.accountId && !(l.amount > 0),
    canRemove: () => this.expense().liveLines.length > 1,
  };
}
