import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalRef } from '@shared/modal/services/modal.service';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';

/** Possible outcomes from the "Add a video" modal. The composer uses
 *  the discriminant to decide whether to insert an iframe (embed) or
 *  open the media picker (upload). */
export type VideoEmbedResult =
  | { kind: 'embed';  url: string }
  | { kind: 'upload' };

/**
 * Wix-style "Add a video" dialog. Two tabs:
 *   - Embed — paste a YouTube / Vimeo URL → returned to the caller
 *             as `{ kind: 'embed', url }`. The caller is responsible
 *             for converting the URL into an iframe.
 *   - Upload — closes with `{ kind: 'upload' }` so the caller can
 *             hand off to the shared MediaPickerModal in the next
 *             tick. Keeps this dialog focused on choosing a source.
 */
@Component({
  selector: 'app-video-embed-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './video-embed-modal.component.html',
  styleUrl: './video-embed-modal.component.scss',
})
export class VideoEmbedModalComponent {
  ref = inject<ModalRef<VideoEmbedResult | undefined>>(MODAL_REF);

  tab   = signal<'embed' | 'upload'>('embed');
  url   = signal<string>('');
  error = signal<string>('');

  canSubmit = computed(() => this.url().trim().length > 0);

  submitEmbed(): void {
    const url = this.url().trim();
    if (!url) return;
    if (!isLikelyVideoUrl(url)) {
      this.error.set('Couldn\'t recognise that video URL.');
      return;
    }
    this.ref.close({ kind: 'embed', url });
  }
}

function isLikelyVideoUrl(url: string): boolean {
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    const host = u.hostname.replace(/^www\./, '');
    return (
      host === 'youtu.be' ||
      host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' ||
      host === 'vimeo.com'   || host.endsWith('.vimeo.com') ||
      host === 'facebook.com'|| host.endsWith('.facebook.com') ||
      host === 'fb.watch'
    );
  } catch {
    return false;
  }
}
