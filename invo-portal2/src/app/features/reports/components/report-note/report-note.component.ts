import { Component, input, ChangeDetectionStrategy } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

/** The notice under a report's filters — a yellow warning ("may not be fully accurate …"), a red alert or a blue information note. */
@Component({
  selector: 'app-report-note',
  standalone: true,
  imports: [TranslateModule],
  templateUrl: './report-note.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './report-note.component.scss',
})
export class ReportNoteComponent {
  /** i18n key of the note text. */
  key = input.required<string>();
  type = input<'warning' | 'info' | 'danger'>('warning');
  /** Values the note text interpolates (`{{count}}`). */
  params = input<Record<string, unknown>>({});
}
