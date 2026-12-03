import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { TranslateModule } from '@ngx-translate/core';

/**
 * One option in the segmented control.
 *
 * `label` may be a plain string OR an i18n key — the component
 * pipes it through `| translate` so passing keys is the common
 * case. Set `translate: false` on the option (or pass a value that
 * the template should render verbatim) when you've already resolved
 * the string upstream.
 */
export interface SegmentedToggleOption<T = string> {
  value:      T;
  label:      string;
  /** Skip the `translate` pipe — useful for free-form labels that
   *  came from user input or were already translated upstream. */
  translate?: boolean;
  /** Hide this option from the toggle. Lets callers conditionally
   *  surface a third tab without restructuring their template. */
  disabled?:  boolean;
  /** Optional SVG inner markup (paths / rects / circles) rendered
   *  inside a 18×18 `viewBox="0 0 24 24"` wrapper to the left of the
   *  label. Use for filter strips with category icons (e.g. media
   *  type tabs). Caller-owned content, not sanitized — never pass
   *  user-supplied strings here. */
  icon?:      string;
  /** Optional count badge rendered to the right of the label. Use
   *  for filter strips that surface "how many records match this
   *  filter" (Media Manager, etc.). */
  count?:     number | string | null;
}

/**
 * SegmentedToggleComponent
 * ────────────────────────
 * Two-or-more option pill row used wherever the legacy form had
 * "Single Branch / Bulk Edit", "Manual / Automatic", "Fixed /
 * Percent", etc. Same visual language across the app — slate
 * track, white active pill with a soft shadow, slate text.
 *
 * Single source of truth for the toggle style means a global
 * visual refresh lands in one place; consumers stop hand-rolling
 * the markup + CSS each time.
 *
 * Usage:
 *   <app-segmented-toggle
 *     [options]="[{ value: 'manual', label: 'DISCOUNT.FORM.TYPE_MANUAL' },
 *                 { value: 'automatic', label: 'DISCOUNT.FORM.TYPE_AUTOMATIC' }]"
 *     [value]="discount().type"
 *     (valueChange)="setType($event)"
 *     [locked]="isExisting()"/>
 *
 * Inputs:
 *   • `options`  — the segment array (label can be an i18n key).
 *   • `value`    — currently selected value (controlled).
 *   • `locked`   — disables every option; selected stays
 *                  highlighted, unselected dim.
 *   • `vertical` — stack options full-width (sidebar layouts).
 *   • `size`     — `'sm'` (compact) or `'md'` (default).
 *
 * Output:
 *   • `valueChange` — fires with the picked option's `value`.
 */
@Component({
  selector: 'app-segmented-toggle',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './segmented-toggle.component.html',
  styleUrl: './segmented-toggle.component.scss',
})
export class SegmentedToggleComponent<T = string> {
  private sanitizer = inject(DomSanitizer);

  // ── Inputs ─────────────────────────────────────────────────────
  options  = input.required<SegmentedToggleOption<T>[]>();
  value    = input<T | null>(null);
  locked   = input<boolean>(false);
  vertical = input<boolean>(false);
  size     = input<'sm' | 'md'>('md');

  // ── Output ─────────────────────────────────────────────────────
  valueChange = output<T>();

  // ── Derived ────────────────────────────────────────────────────
  visibleOptions = computed(() => this.options().filter(o => !o.disabled));

  /** Memoise the sanitiser calls so we don't re-trust the same SVG
   *  inner string on every change-detection run — option icons are
   *  static catalog data, not per-render values. */
  private iconCache = new Map<string, SafeHtml>();
  safeIcon(svg: string): SafeHtml {
    let cached = this.iconCache.get(svg);
    if (!cached) {
      cached = this.sanitizer.bypassSecurityTrustHtml(svg);
      this.iconCache.set(svg, cached);
    }
    return cached;
  }

  isOn(v: T): boolean { return this.value() === v; }

  pick(v: T): void {
    if (this.locked() || v === this.value()) return;
    this.valueChange.emit(v);
  }
}
