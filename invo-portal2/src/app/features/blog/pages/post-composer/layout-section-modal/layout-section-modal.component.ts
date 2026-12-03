import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { TranslateModule } from '@ngx-translate/core';

import { MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalRef } from '@shared/modal/services/modal.service';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';

/**
 * "Layout section" picker — blank columns (2 / 3) + a few content
 * presets. Returns the chosen banner-preset id, which the editor's
 * `applyBannerPreset()` turns into a multi-column banner. Mirrors the
 * add-table modal's structure.
 */
@Component({
  selector: 'app-layout-section-modal',
  standalone: true,
  imports: [CommonModule, TranslateModule, ModalHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './layout-section-modal.component.html',
  styleUrl: './layout-section-modal.component.scss',
})
export class LayoutSectionModalComponent {
  ref = inject<ModalRef<string | undefined>>(MODAL_REF);
  private san = inject(DomSanitizer);

  /** Content presets → existing banner-preset ids + a mini SVG thumb. */
  readonly presets: { id: string; name: string; thumb: SafeHtml }[] = [
    { id: 'split',    name: 'Image + text', thumb: this.san.bypassSecurityTrustHtml(this.thumbImgText()) },
    { id: 'dark',     name: 'Two columns',  thumb: this.san.bypassSecurityTrustHtml(this.thumbTwoText()) },
    { id: 'lay-3img', name: '3 images',     thumb: this.san.bypassSecurityTrustHtml(this.thumbThreeImg()) },
    { id: 'lay-4img', name: '4 images',     thumb: this.san.bypassSecurityTrustHtml(this.thumbFourImg()) },
  ];

  pick(id: string): void { this.ref.close(id); }

  private thumbImgText(): string {
    return `<svg viewBox="0 0 110 64" fill="none"><rect x="2" y="2" width="50" height="60" rx="4" fill="#dbeafe"/><line x1="60" y1="16" x2="104" y2="16" stroke="#cbd5e1" stroke-width="4"/><line x1="60" y1="30" x2="104" y2="30" stroke="#e2e8f0" stroke-width="4"/><rect x="60" y="44" width="28" height="10" rx="3" fill="#2563eb"/></svg>`;
  }
  private thumbTwoText(): string {
    return `<svg viewBox="0 0 110 64" fill="none"><line x1="4" y1="14" x2="50" y2="14" stroke="#cbd5e1" stroke-width="4"/><line x1="4" y1="28" x2="50" y2="28" stroke="#e2e8f0" stroke-width="4"/><line x1="60" y1="14" x2="106" y2="14" stroke="#cbd5e1" stroke-width="4"/><line x1="60" y1="28" x2="106" y2="28" stroke="#e2e8f0" stroke-width="4"/></svg>`;
  }
  private thumbThreeImg(): string {
    return `<svg viewBox="0 0 110 64" fill="none"><rect x="2" y="2" width="32" height="40" rx="3" fill="#dbeafe"/><rect x="39" y="2" width="32" height="40" rx="3" fill="#dbeafe"/><rect x="76" y="2" width="32" height="40" rx="3" fill="#dbeafe"/><line x1="2" y1="50" x2="34" y2="50" stroke="#e2e8f0" stroke-width="3"/><line x1="39" y1="50" x2="71" y2="50" stroke="#e2e8f0" stroke-width="3"/><line x1="76" y1="50" x2="108" y2="50" stroke="#e2e8f0" stroke-width="3"/></svg>`;
  }
  private thumbFourImg(): string {
    return `<svg viewBox="0 0 110 64" fill="none"><rect x="2" y="2" width="23" height="40" rx="3" fill="#dbeafe"/><rect x="29" y="2" width="23" height="40" rx="3" fill="#dbeafe"/><rect x="56" y="2" width="23" height="40" rx="3" fill="#dbeafe"/><rect x="83" y="2" width="23" height="40" rx="3" fill="#dbeafe"/></svg>`;
  }
}
