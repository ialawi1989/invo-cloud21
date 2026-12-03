import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { ColorPickerComponent } from '@shared/components/color-picker/color-picker.component';

import { COLOR_SCHEMES, MenuSectionColor, DEFAULT_COLOR_SCHEME } from '../../../../services/menu-builder.types';

export interface ColorPickerModalData {
  current: MenuSectionColor | null;
}

/**
 * Section / product colour picker.
 *
 * Two ways to pick a colour:
 *   1. Tap a *named* preset from the legacy palette (Razzmatazz, Sky,
 *      Plum, …) — fastest path for a section banner.
 *   2. Use the inline `<input type="color">` controls to pick a
 *      custom start, end, and border colour for a gradient banner.
 *
 * Returns a full `MenuSectionColor` object so the same modal can be
 * reused for both section colours (gradient banner) and per-product
 * border colours (caller squashes start/end into the border value).
 */
@Component({
  selector: 'app-color-picker-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent, ColorPickerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './color-picker-modal.component.html',
  styleUrl: './color-picker-modal.component.scss'
})
export class ColorPickerModalComponent {
  data = inject<ColorPickerModalData>(MODAL_DATA);
  ref  = inject<ModalRef<MenuSectionColor>>(MODAL_REF);

  presets = COLOR_SCHEMES;

  colorName   = signal<string>('');
  colorStart  = signal<string>('');
  colorEnd    = signal<string>('');
  borderColor = signal<string>('');

  constructor() {
    const c = this.data?.current ?? DEFAULT_COLOR_SCHEME;
    this.colorName.set(c.colorName);
    this.colorStart.set(c.colorStart);
    this.colorEnd.set(c.colorEnd);
    this.borderColor.set(c.borderColor);
  }

  pickPreset(s: MenuSectionColor): void {
    this.colorName.set(s.colorName);
    this.colorStart.set(s.colorStart);
    this.colorEnd.set(s.colorEnd);
    this.borderColor.set(s.borderColor);
  }

  onCustom(key: 'colorStart' | 'colorEnd' | 'borderColor', hex: string): void {
    const rgba = this.hexToRgba(hex);
    if (key === 'colorStart')   this.colorStart.set(rgba);
    if (key === 'colorEnd')     this.colorEnd.set(rgba);
    if (key === 'borderColor')  this.borderColor.set(rgba);
    this.colorName.set('Custom');
  }

  confirm(): void {
    this.ref.close({
      colorName:   this.colorName(),
      colorStart:  this.colorStart(),
      colorEnd:    this.colorEnd(),
      borderColor: this.borderColor(),
    });
  }

  /** Best-effort `rgba(r, g, b, a)` → `#rrggbb` for `<input type=color>`. */
  toHex(rgba: string): string {
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgba);
    if (!m) return /^#/.test(rgba) ? rgba : '#000000';
    const [r, g, b] = m.slice(1, 4).map(Number);
    return '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('');
  }

  hexToRgba(hex: string): string {
    const m = /^#([\da-f]{6})$/i.exec(hex);
    if (!m) return hex;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, 1)`;
  }
}
