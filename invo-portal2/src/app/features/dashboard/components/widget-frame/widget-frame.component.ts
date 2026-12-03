import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { SkeletonComponent } from '@shared/components/skeleton/skeleton.component';

/**
 * The card every widget lives in. Owns the four states a widget can be in —
 * loading, error, empty, ready — so no widget re-implements them and they can't
 * drift apart.
 *
 * The legacy dashboard had none of this: a failed request left the widget blank
 * forever with no way to tell "loading" from "broken" from "no data". Each state
 * here is distinguishable and the error one is retryable.
 */
@Component({
  selector: 'app-widget-frame',
  standalone: true,
  imports: [CommonModule, TranslateModule, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './widget-frame.component.html',
  styleUrl: './widget-frame.component.scss',
})
export class WidgetFrameComponent {
  readonly title = input.required<string>();
  readonly subtitle = input<string | null>(null);
  readonly loading = input<boolean>(false);
  readonly error = input<boolean>(false);
  readonly empty = input<boolean>(false);
  readonly emptyText = input<string>('DASHBOARD.NO_DATA');
  readonly skeletonHeight = input<string>('180px');
  /** Shape of the loading placeholder — match it to what the widget renders. */
  readonly skeleton = input<'block' | 'bar' | 'hbar' | 'donut' | 'area' | 'table' | 'kpi'>('block');

  // Uneven on purpose: equal bars read as a progress meter, not a chart.
  readonly BAR_HEIGHTS = [64, 88, 46, 72, 58, 92, 40];
  readonly BAR_WIDTHS = [92, 74, 58, 44, 30];
  readonly FOUR = [0, 1, 2, 3];
  readonly FIVE = [0, 1, 2, 3, 4];

  readonly retry = output<void>();
}
