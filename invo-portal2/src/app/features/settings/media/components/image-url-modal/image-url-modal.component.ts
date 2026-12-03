import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MODAL_REF, MODAL_DATA } from '../../../../../shared/modal/utils/modal.tokens';
import { ModalRef } from '../../../../../shared/modal/services/modal.service';
import { ModalHeaderComponent } from '../../../../../shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '../../../../../shared/modal/modal-footer/modal-footer.component';
import { SpinnerComponent } from '../../../../../shared/components/spinner';
import { MediaService } from '../../services/media.service';
import { Media } from '../../models/media.model';

/**
 * A modal that asks for an image URL, fetches the image, uploads it as a
 * new media item to the server, and returns the created Media object.
 *
 * Returns `Media` on success, `undefined` on dismiss/cancel.
 */
export interface UrlModalConfig {
  title?: string;
  label?: string;
  placeholder?: string;
  mediaType?: string;
}

@Component({
  selector: 'app-image-url-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, ModalHeaderComponent, ModalFooterComponent, SpinnerComponent],
  templateUrl: './image-url-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './image-url-modal.component.scss'
})
export class ImageUrlModalComponent {
  ref = inject<ModalRef<Media | undefined>>(MODAL_REF);
  config = inject<UrlModalConfig>(MODAL_DATA, { optional: true });
  private mediaService = inject(MediaService);

  url = signal('');
  uploading = signal(false);
  uploadError = signal('');

  isValidUrl(): boolean {
    const v = this.url().trim();
    if (!v) return false;
    try { new URL(v); return true; } catch { return false; }
  }

  onPreviewError(): void {
    this.uploadError.set('Could not load image from this URL');
  }

  async save(): Promise<void> {
    const imageUrl = this.url().trim();
    if (!imageUrl || !this.isValidUrl()) return;

    this.uploading.set(true);
    this.uploadError.set('');

    try {
      // Try to fetch + upload (may fail due to CORS on external URLs)
      const media = await this.fetchAndUpload(imageUrl);
      if (media) {
        this.ref.close(media);
        return;
      }
    } catch {
      // CORS or network error — fall back to storing the URL directly
    }

    // Fallback: return a synthetic Media-like object with the external URL.
    // The image will be served from the external source.
    this.uploading.set(false);
    const fallback = new Media({
      name: this.extractFileName(imageUrl, 'jpg'),
      url: { defaultUrl: imageUrl, thumbnail: imageUrl } as any,
      contentType: 'image',
    });
    this.ref.close(fallback);
  }

  /** Try to fetch the image client-side and upload to the server. */
  private async fetchAndUpload(imageUrl: string): Promise<Media | null> {
    const response = await fetch(imageUrl);
    if (!response.ok) throw new Error(`Fetch failed: ${response.status}`);

    const blob = await response.blob();
    if (!blob.type.startsWith('image/')) throw new Error('Not an image');

    const ext = blob.type.split('/')[1] || 'png';
    const fileName = this.extractFileName(imageUrl, ext);
    const file = new File([blob], fileName, { type: blob.type });

    const result = await this.mediaService.uploadFile(file);
    if (result.success && result.data && result.data.length > 0) {
      return result.data[0];
    }
    return null;
  }

  private extractFileName(url: string, fallbackExt: string): string {
    try {
      const pathname = new URL(url).pathname;
      const lastSegment = pathname.split('/').pop() || '';
      if (lastSegment && lastSegment.includes('.')) return lastSegment;
      return `imported-image-${Date.now()}.${fallbackExt}`;
    } catch {
      return `imported-image-${Date.now()}.${fallbackExt}`;
    }
  }
}
