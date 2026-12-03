import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { TooltipDirective } from '@shared/directives/tooltip.directive';

/**
 * A single headline number.
 *
 * This is the "not a chart" case: one value has no shape to plot, so it gets
 * typographic weight instead of a mark. Deliberately dumb — the caller formats
 * nothing, it just says whether the value is money and what tone it carries.
 */
@Component({
  selector: 'app-kpi-tile',
  standalone: true,
  imports: [CommonModule, TranslateModule, MycurrencyPipe, TooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './kpi-tile.component.html',
  styleUrl: './kpi-tile.component.scss',
})
export class KpiTileComponent {
  readonly label = input.required<string>();
  /** Interpolation values for the label key, e.g. the "as on <date>" suffix. */
  readonly labelParams = input<Record<string, unknown> | undefined>(undefined);
  readonly value = input.required<number>();
  readonly money = input<boolean>(true);
  readonly accent = input<boolean>(false);
  readonly hint = input<string | null>(null);
  /** Translation key for a "what does this number mean" (?) beside the label. */
  readonly tooltip = input<string | null>(null);
  /** Colour family. Always paired with a distinct icon + label, never alone. */
  readonly tone = input<'neutral' | 'brand' | 'amber' | 'violet' | 'rose' | 'green' | 'bad'>('neutral');
  readonly icon = input<'orders' | 'sales' | 'discount' | 'tax' | 'returns' | 'net' | 'card' | null>(null);
}
