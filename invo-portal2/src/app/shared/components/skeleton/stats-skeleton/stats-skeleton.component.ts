import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Placeholder for a row of KPI / summary cards, optionally followed by a
 * chart-shaped block. Use while dashboard statistics or charts load so no
 * misleading zeros / empty axes are shown.
 *
 *   <app-stats-skeleton [cards]="4" />
 *   <app-stats-skeleton [cards]="0" [chart]="true" chartHeight="260px" />
 */
@Component({
  selector: 'app-stats-skeleton',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'status', 'aria-busy': 'true', 'aria-label': 'Loading' },
  templateUrl: './stats-skeleton.component.html',
  styleUrls: ['../skeleton-styles.scss', './stats-skeleton.component.scss'],
})
export class StatsSkeletonComponent {
  cards       = input<number>(4);
  chart       = input<boolean>(false);
  chartHeight = input<string>('240px');

  cardArr = computed(() => Array.from({ length: this.cards() }));
}
