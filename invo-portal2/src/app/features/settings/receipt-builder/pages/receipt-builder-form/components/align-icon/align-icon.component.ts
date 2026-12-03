import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CommonModule } from '@angular/common';

/**
 * AlignIconComponent
 * ──────────────────
 * Renders one of three text-alignment glyphs (left / center / right)
 * inline. Used by the alignment segmented controls on Text, SideText,
 * Logo, Image, and Table cells so the segmented buttons read with a
 * universal icon instead of localised text.
 *
 * Accepts mixed casing (`'Left'` / `'left'`) — the wire stores both
 * forms depending on element type. Anything that isn't one of the
 * three known values renders nothing, so an empty / undefined value
 * just produces a blank box.
 */
@Component({
  selector: 'app-align-icon',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './align-icon.component.html',
  styleUrl: './align-icon.component.scss',
})
export class AlignIconComponent {
  /** `'left' | 'center' | 'right'` (case-insensitive). */
  value = input<string>('');
  /** Glyph size in px. Defaults to 14 — matches a tight segmented
   *  button without crowding the row. */
  size  = input<number>(14);
}
