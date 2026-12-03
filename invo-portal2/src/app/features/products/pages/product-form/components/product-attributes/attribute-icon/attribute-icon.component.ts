import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * attribute-icon
 * ──────────────
 * Inline SVG icon for a dietary / lifestyle label tile. Each icon is hand
 * drawn at 24×24 with `currentColor` strokes — the host's `color` is set
 * per `iconKey` via a modifier class so the same SVG palette stays
 * consistent across the form.
 *
 * Falls back to a neutral tag glyph for unknown keys, so the tile always
 * renders something even if a backend extra label slips through.
 */
@Component({
  selector: 'app-pf-attribute-icon',
  standalone: true,
  templateUrl: './attribute-icon.component.html',
  styleUrl: './attribute-icon.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AttributeIconComponent {
  iconKey = input.required<string>();
}
