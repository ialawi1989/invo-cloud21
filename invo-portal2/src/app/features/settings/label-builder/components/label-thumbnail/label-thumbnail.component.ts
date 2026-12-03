import {
  ChangeDetectionStrategy,
  Component,
  computed,
  Input,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';

import { LabelTemplate } from '../../services/label-template.types';

/**
 * Renders a label template as a scaled-down preview tile. Used by
 * the list page so each row shows what the template actually looks
 * like, not just an empty aspect-ratio chip.
 *
 * Approach: lay out a "real-size" canvas (labelWidth × dpi by
 * labelHeight × dpi pixels) with each element absolutely positioned,
 * then apply a single `transform: scale(N)` to shrink it to the
 * target footprint. Avoids re-doing every per-element coordinate
 * calculation; CSS transforms are GPU-accelerated so this is cheap
 * even with dozens of rows on screen.
 *
 * Element rendering is intentionally simplified — barcodes / QR
 * codes are unreadable at thumb scale, so we render representative
 * shapes (striped bar, checker grid) instead of pulling in the full
 * preview components. Images and Logos get the real `<img>` though;
 * the visual hint matters more there.
 */
@Component({
  selector: 'app-label-thumbnail',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './label-thumbnail.component.html',
  styleUrl: './label-thumbnail.component.scss',
})
export class LabelThumbnailComponent {
  /** The full template to render. `null` paints just the stage frame
   *  — useful as a placeholder while the list page lazy-fetches. */
  @Input() set template(v: LabelTemplate | null) { this._template.set(v); }
  get template(): LabelTemplate | null { return this._template(); }
  private _template = signal<LabelTemplate | null>(null);

  /** Maximum pixel footprint along the longer side. The component
   *  preserves the label's aspect ratio inside this box. */
  @Input() set maxSize(v: number) { this._maxSize.set(v); }
  private _maxSize = signal<number>(56);

  /** Placeholder dimensions used while `template` is null — keeps
   *  the chip at the right aspect ratio so the row layout doesn't
   *  jump when the full template lazy-loads. List rows pass these
   *  from the lightweight summary. */
  @Input() set placeholderWidth(v: number)  { this._placeholderW.set(v); }
  @Input() set placeholderHeight(v: number) { this._placeholderH.set(v); }
  @Input() set placeholderDpi(v: number)    { this._placeholderDpi.set(v); }
  private _placeholderW   = signal<number>(1);
  private _placeholderH   = signal<number>(1);
  private _placeholderDpi = signal<number>(203);

  /** Native pixel size of the label (labelWidth/Height in inches × DPI).
   *  When the template hasn't loaded yet, falls back to the
   *  `placeholderWidth/Height/Dpi` inputs so the chip already has
   *  the right aspect ratio for the row layout. */
  canvasSize = computed(() => {
    const t = this._template();
    const w   = t?.labelWidth  ?? this._placeholderW();
    const h   = t?.labelHeight ?? this._placeholderH();
    const dpi = t?.dpi         ?? this._placeholderDpi();
    return {
      w: Math.max(1, Math.round((w || 1) * (dpi || 203))),
      h: Math.max(1, Math.round((h || 1) * (dpi || 203))),
    };
  });

  /** Scale factor applied to `.lt-canvas` so it fits inside the
   *  thumbnail's stage. Picked from the longer side so neither
   *  axis overflows. */
  scale = computed(() => {
    const c = this.canvasSize();
    const max = this._maxSize();
    return Math.min(max / c.w, max / c.h);
  });

  /** Stage size — the actual rendered footprint, derived from the
   *  scaled canvas dimensions so the chip is exactly snug around
   *  its content. */
  stageSize = computed(() => {
    const c = this.canvasSize();
    const s = this.scale();
    return {
      w: Math.max(8, Math.round(c.w * s)),
      h: Math.max(8, Math.round(c.h * s)),
    };
  });

  /** `any` cast helper for the template — the element-class fields
   *  vary by type and the template uses @switch to pick the right
   *  shape. Keeps the markup compact without a wall of `as` casts. */
  any(el: any): any { return el; }
}
