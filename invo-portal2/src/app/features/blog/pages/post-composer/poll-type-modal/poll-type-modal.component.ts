import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { TranslateModule } from '@ngx-translate/core';

import { MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalRef } from '@shared/modal/services/modal.service';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';

export type PollType = 'simple' | 'image' | 'grid';

/** "Choose a Poll Type" dialog — Simple / With Image / Grid. Returns the
 *  chosen type, which the editor's `insertPoll()` turns into a poll block. */
@Component({
  selector: 'app-poll-type-modal',
  standalone: true,
  imports: [CommonModule, TranslateModule, ModalHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './poll-type-modal.component.html',
  styleUrl: './poll-type-modal.component.scss',
})
export class PollTypeModalComponent {
  ref = inject<ModalRef<PollType | undefined>>(MODAL_REF);
  private san = inject(DomSanitizer);

  readonly types: { id: PollType; name: string; thumb: SafeHtml }[] = [
    { id: 'simple', name: 'BLOG.COMPOSER.POLL_SIMPLE',     thumb: this.s(this.thumbSimple()) },
    { id: 'image',  name: 'BLOG.COMPOSER.POLL_WITH_IMAGE', thumb: this.s(this.thumbImage()) },
    { id: 'grid',   name: 'BLOG.COMPOSER.POLL_GRID',       thumb: this.s(this.thumbGrid()) },
  ];

  private s(h: string): SafeHtml { return this.san.bypassSecurityTrustHtml(h); }
  private thumbSimple(): string {
    return `<svg viewBox="0 0 96 72" fill="none"><rect x="6" y="6" width="84" height="60" rx="6" fill="#f1f5f9"/><line x1="28" y1="20" x2="68" y2="20" stroke="#94a3b8" stroke-width="3"/><rect x="18" y="32" width="60" height="9" rx="3" fill="#cbd5e1"/><rect x="18" y="46" width="60" height="9" rx="3" fill="#cbd5e1"/></svg>`;
  }
  private thumbImage(): string {
    return `<svg viewBox="0 0 96 72" fill="none"><rect x="6" y="6" width="84" height="60" rx="6" fill="#f1f5f9"/><rect x="18" y="14" width="60" height="22" rx="3" fill="#cbd5e1"/><rect x="18" y="42" width="60" height="8" rx="3" fill="#cbd5e1"/><rect x="18" y="54" width="60" height="8" rx="3" fill="#cbd5e1"/></svg>`;
  }
  private thumbGrid(): string {
    return `<svg viewBox="0 0 96 72" fill="none"><rect x="6" y="6" width="84" height="60" rx="6" fill="#f1f5f9"/><rect x="18" y="16" width="26" height="40" rx="3" fill="#cbd5e1"/><rect x="52" y="16" width="26" height="40" rx="3" fill="#cbd5e1"/></svg>`;
  }
}
