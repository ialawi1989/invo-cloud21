import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Placeholder for a vertical list / feed / modal pick-list while rows load.
 *
 *   <app-list-skeleton />                          // 5 text rows
 *   <app-list-skeleton [rows]="4" [avatar]="true" /> // avatar + two lines
 *   <app-list-skeleton [rows]="3" [bordered]="false" />
 */
@Component({
  selector: 'app-list-skeleton',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'status', 'aria-busy': 'true', 'aria-label': 'Loading' },
  templateUrl: './list-skeleton.component.html',
  styleUrls: ['../skeleton-styles.scss', './list-skeleton.component.scss'],
})
export class ListSkeletonComponent {
  rows     = input<number>(5);
  /** 1 = single bar, 2 = title + subtitle. */
  lines    = input<number>(1);
  avatar   = input<boolean>(false);
  trailing = input<boolean>(false);
  bordered = input<boolean>(true);

  rowArr = computed(() => Array.from({ length: this.rows() }));
}
