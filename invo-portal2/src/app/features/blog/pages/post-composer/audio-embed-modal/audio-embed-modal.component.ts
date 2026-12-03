import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalRef } from '@shared/modal/services/modal.service';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';

/** Possible outcomes from the "Add audio file" modal. Mirrors
 *  {@link VideoEmbedResult}: either an embed URL (SoundCloud / Spotify)
 *  or a hand-off to the media picker for an uploaded audio file. */
export type AudioEmbedResult =
  | { kind: 'embed';  url: string }
  | { kind: 'upload' };

/**
 * Wix-style "Add audio file" dialog — the audio twin of
 * {@link VideoEmbedModalComponent}. Two source tabs:
 *   - Embed — paste a SoundCloud / Spotify URL → `{ kind: 'embed', url }`.
 *             The caller converts it into the right player iframe.
 *   - Upload — `{ kind: 'upload' }` so the caller can open the shared
 *             MediaPickerModal scoped to audio files.
 */
@Component({
  selector: 'app-audio-embed-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './audio-embed-modal.component.html',
  styleUrl: './audio-embed-modal.component.scss',
})
export class AudioEmbedModalComponent {
  ref = inject<ModalRef<AudioEmbedResult | undefined>>(MODAL_REF);

  tab   = signal<'embed' | 'upload'>('embed');
  url   = signal<string>('');
  error = signal<string>('');

  canSubmit = computed(() => this.url().trim().length > 0);

  submitEmbed(): void {
    const url = this.url().trim();
    if (!url) return;
    if (!isLikelyAudioUrl(url)) {
      this.error.set('Couldn\'t recognise that audio URL.');
      return;
    }
    this.ref.close({ kind: 'embed', url });
  }
}

function isLikelyAudioUrl(url: string): boolean {
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    const host = u.hostname.replace(/^www\./, '');
    return (
      host === 'soundcloud.com' || host.endsWith('.soundcloud.com') ||
      host === 'spotify.com'    || host.endsWith('.spotify.com')
    );
  } catch {
    return false;
  }
}
