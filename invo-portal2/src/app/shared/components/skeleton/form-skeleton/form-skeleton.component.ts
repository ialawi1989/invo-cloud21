import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Placeholder for a form / settings page while its record loads.
 * Renders `cards` bordered cards, each with a heading bar and a grid of
 * label + input placeholders, so the real form replaces it without a
 * layout jump.
 *
 *   <app-form-skeleton />                         // 2 cards × 4 fields
 *   <app-form-skeleton [cards]="1" [fields]="6" />
 */
@Component({
  selector: 'app-form-skeleton',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'status', 'aria-busy': 'true', 'aria-label': 'Loading' },
  templateUrl: './form-skeleton.component.html',
  styleUrls: ['../skeleton-styles.scss', './form-skeleton.component.scss'],
})
export class FormSkeletonComponent {
  cards   = input<number>(2);
  fields  = input<number>(4);
  columns = input<number>(2);

  cardArr  = computed(() => Array.from({ length: this.cards() }));
  fieldArr = computed(() => Array.from({ length: this.fields() }));
}
