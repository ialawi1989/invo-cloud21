import { Component, inject, input, output, ChangeDetectionStrategy } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { ModalService } from '@shared/modal/services/modal.service';
import { ReportColumnsModalComponent, ReportColumnsModalData } from '../report-columns-modal/report-columns-modal.component';

/**
 * The "Customize columns" button (with the count of columns on) for any report that has a column set in
 * `report-columns.ts`. It opens the shared dialog and reports the new selection; the page decides what to do with it.
 */
@Component({
  selector: 'app-report-columns-button',
  standalone: true,
  imports: [TranslateModule],
  host: { style: 'display: inline-block' },
  templateUrl: './report-columns-button.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './report-columns-button.component.scss',
})
export class ReportColumnsButtonComponent {
  private modal = inject(ModalService);

  /** The report's slug — its columns come from the registry. */
  slug = input.required<string>();
  selected = input.required<string[]>();
  selectedChange = output<string[]>();

  async open(): Promise<void> {
    const ref = this.modal.open<ReportColumnsModalComponent, ReportColumnsModalData, string[]>(
      ReportColumnsModalComponent, { size: 'md', data: { slug: this.slug(), selected: [...this.selected()] } });
    const picked = await ref.afterClosed();
    if (picked) this.selectedChange.emit(picked);
  }
}
