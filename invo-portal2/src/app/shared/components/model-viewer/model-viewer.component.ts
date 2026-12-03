import {
  ChangeDetectionStrategy, Component, computed, CUSTOM_ELEMENTS_SCHEMA, OnDestroy, effect, inject, input, signal, untracked,
} from '@angular/core';
import { CommonModule } from '@angular/common';

import { usdzToGlb } from './utils/usdz-to-glb';
import { MediaService } from '../../../features/settings/media/services/media.service';

/**
 * A 3D model viewer (GLB / GLTF): drag to rotate, wheel / pinch to zoom, and an AR button on phones that support it.
 * USDZ files are converted to GLB in the browser for display only (see `usdz-to-glb.ts`); if that fails, Apple's AR is offered.
 * It wraps Google's `<model-viewer>` web component, which is loaded on first use (its own lazy chunk) so pages without a
 * model never download it.
 *
 * Give it the media id: the bytes are read through the authenticated backend (the same-origin route the Photo Editor uses),
 * because the storage address has no CORS headers and the viewer could not fetch the file from it. A plain `src` (a `blob:`
 * or same-origin URL) works too.
 */
@Component({
  selector: 'app-model-viewer',
  standalone: true,
  imports: [CommonModule],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './model-viewer.component.html',
  styleUrl: './model-viewer.component.scss',
})
export class ModelViewerComponent implements OnDestroy {
  private media = inject(MediaService);

  /** The media item to show (preferred). */
  mediaId = input<string | null>(null);
  /** Or a ready URL (`blob:` / same-origin). */
  src = input<string | null>(null);
  name = input('3D model');
  /** The file's extension (`usdz` is shown through Apple's AR instead of the in-page viewer). Falls back to the end of `name`. */
  extension = input<string | null>(null);
  isUsdz = computed(() => (this.extension() ?? this.name().split('.').pop() ?? '').toLowerCase() === 'usdz');
  height = input('360px');

  url = signal<string | null>(null);
  /** The original USDZ as a blob URL: what Apple's AR Quick Look opens (`ios-src`, or the "Open in AR" link). */
  arUrl = signal<string | null>(null);
  /** The USDZ could not be converted for display; Apple AR is offered instead. */
  usdzFailed = signal(false);
  state = signal<'loading' | 'ready' | 'error'>('loading');

  private objectUrl: string | null = null;
  private glbUrl: string | null = null;
  private seq = 0;

  constructor() {
    // The web component is registered once, the first time any viewer is created.
    void import('@google/model-viewer');

    effect(() => {
      const id = this.mediaId();
      const src = this.src();
      untracked(() => void this.load(id, src));
    });
  }

  private async load(id: string | null, src: string | null): Promise<void> {
    const mine = ++this.seq;
    this.release();
    this.state.set('loading');
    this.url.set(null);
    this.arUrl.set(null);
    this.usdzFailed.set(false);
    try {
      if (id) {
        const blob = await this.media.getMediaRawBlob(id);
        if (mine !== this.seq) return;
        this.objectUrl = URL.createObjectURL(blob);
        if (this.isUsdz()) {
          // Browsers can't draw USDZ: convert it to a GLB just for display (the stored file is untouched).
          this.arUrl.set(this.objectUrl);
          try {
            const glb = await usdzToGlb(blob);
            if (mine !== this.seq) return;
            this.glbUrl = URL.createObjectURL(glb);
            this.url.set(this.glbUrl);
          } catch {
            if (mine === this.seq) this.usdzFailed.set(true);
          }
        } else {
          this.url.set(this.objectUrl);
        }
      } else if (src) {
        this.url.set(src);
      } else {
        this.state.set('error');
      }
    } catch {
      if (mine === this.seq) this.state.set('error');
    }
  }

  private release(): void {
    if (this.objectUrl) { URL.revokeObjectURL(this.objectUrl); this.objectUrl = null; }
    if (this.glbUrl) { URL.revokeObjectURL(this.glbUrl); this.glbUrl = null; }
  }

  ngOnDestroy(): void { this.seq++; this.release(); }
}
