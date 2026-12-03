import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { SegmentedToggleComponent, SegmentedToggleOption } from '@shared/components/segmented-toggle/segmented-toggle.component';
import { DateOrderChoice } from './utils/date-order';
import { DateOrderModel } from './models/date-order.model';

/**
 * "Date order" under the Date column picker: Auto / Day first / Month first. Shows what Auto inferred, warns when the column
 * cannot tell and nothing was chosen (amount + date matching waits), and warns about cells that could not be read.
 * Not shown for MT940 (fixed YYMMDD) or before a date column is picked.
 */
@Component({
  selector: 'app-date-order-control',
  standalone: true,
  imports: [TranslateModule, SegmentedToggleComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './date-order-control.component.html',
  styleUrl: './date-order-control.component.scss',
})
export class DateOrderControlComponent {
  model = input.required<DateOrderModel>();
  /** Emitted after the user picks an order, so a host holding earlier results can drop them. */
  changed = output<void>();

  choose(value: DateOrderChoice): void {
    this.model().setChoice(value);
    this.changed.emit();
  }

  readonly options: SegmentedToggleOption<DateOrderChoice>[] = [
    { value: 'auto', label: 'BANKING_OVERVIEW.DATE_ORDER.AUTO' },
    { value: 'dmy', label: 'BANKING_OVERVIEW.DATE_ORDER.DAY_FIRST' },
    { value: 'mdy', label: 'BANKING_OVERVIEW.DATE_ORDER.MONTH_FIRST' },
  ];

  readonly info = computed(() => this.model().info());
  readonly unreadable = computed(() => this.model().fix().unreadable);

  /** i18n text of what Auto inferred (it is shown even after the user chose, so they can see what the column says). */
  readonly inferredLabel = computed(() => {
    switch (this.info().inferred) {
      case 'dmy': return 'BANKING_OVERVIEW.DATE_ORDER.DAY_FIRST_LC';
      case 'mdy': return 'BANKING_OVERVIEW.DATE_ORDER.MONTH_FIRST_LC';
      case 'ymd': return 'BANKING_OVERVIEW.DATE_ORDER.YEAR_FIRST_LC';
      default: return 'BANKING_OVERVIEW.DATE_ORDER.NONE_LC';
    }
  });
}
