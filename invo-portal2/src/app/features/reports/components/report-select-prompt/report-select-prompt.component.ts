import { Component, input, ChangeDetectionStrategy } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

/**
 * "Choose something first" state of a report that needs an employee (or similar) before it can run: an illustration, a title and a hint
 * pointing at the Filters button. The sibling of `app-report-empty`, so both read as one family.
 */
/** What a report can be waiting for: a filter choice (employee / branch / product / discount) or the row of another report it is opened from (`record`). */
export type ReportPromptKind = 'employee' | 'branch' | 'product' | 'discount' | 'record';

@Component({
  selector: 'app-report-select-prompt',
  standalone: true,
  imports: [TranslateModule],
  templateUrl: './report-select-prompt.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './report-select-prompt.component.scss',
})
export class ReportSelectPromptComponent {
  /** What the report needs chosen first; picks the pictogram and the `REPORTS.PROMPT.<KIND>_TITLE / _HINT` texts. */
  kind = input<ReportPromptKind>('employee');
}
