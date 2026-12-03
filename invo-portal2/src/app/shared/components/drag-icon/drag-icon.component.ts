import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * The one drag-handle icon (a six-dot grip) used wherever something can be dragged to reorder or move.
 * Use `<app-drag-icon/>` inside the handle element instead of drawing a new glyph, so every list in the app looks the same.
 * It takes its colour from the surrounding text colour (`currentColor`).
 */
@Component({
  selector: 'app-drag-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './drag-icon.component.html',
  styleUrl: './drag-icon.component.scss',
})
export class DragIconComponent {
  /** Width and height in px. */
  size = input<number>(14);
}
