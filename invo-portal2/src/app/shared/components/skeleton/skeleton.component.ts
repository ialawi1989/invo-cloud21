import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CommonModule } from '@angular/common';

/**
 * Reusable shimmer placeholder. Drop in anywhere a section is waiting on
 * async data. Three variants cover 90% of uses:
 *
 *   • `<app-skeleton variant="line" />`       — single 12-px bar (text)
 *   • `<app-skeleton variant="block" />`      — full-height block (cards)
 *   • `<app-skeleton variant="row" count="3" /> — stacked repeat (lists / tables)
 *
 * All sizing is CSS-driven via `width` / `height` inputs. Uses only a
 * `linear-gradient` + `animation`; no JS animation loop.
 */
@Component({
  selector: 'app-skeleton',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './skeleton.component.html',
  styleUrl: './skeleton.component.scss',
})
export class SkeletonComponent {
  variant = input<'line' | 'block' | 'row'>('line');
  width   = input<string | null>(null);
  height  = input<string | null>(null);
  /** Number of stacked rows when `variant='row'`. */
  count   = input<number>(3);
  /** Render as a circular avatar/icon placeholder. */
  rounded = input<boolean>(false);

  rangeArr = computed(() => Array.from({ length: this.count() }));
}
