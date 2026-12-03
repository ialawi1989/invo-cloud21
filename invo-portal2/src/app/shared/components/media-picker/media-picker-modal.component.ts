import { Component, inject, signal, computed, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

import { Media, IMediaUploadConfig } from '../../../features/settings/media/models/media.model';
import { MediaService } from '../../../features/settings/media/services/media.service';
import { MODAL_REF, MODAL_DATA } from '../../modal/utils/modal.tokens';
import { ModalRef, ModalService } from '../../modal/services/modal.service';
import { ModalHeaderComponent } from '../../modal/modal-header/modal-header.component';
import { SpinnerComponent } from '../spinner';
import { UploadToastService } from '../upload-toast';
import { UploadToastPanelComponent } from '../upload-toast/upload-toast-panel/upload-toast-panel.component';
import { MediaUploadComponent } from '../../../features/settings/media/components/media-upload';
import {
  ImageEditorModalComponent,
  ImageEditorModalData,
  loadEditorImage,
} from '../image-editor';

import { SkeletonComponent } from '@shared/components/skeleton/skeleton.component';
import { ConfirmModalComponent, ConfirmModalData } from '@shared/modal/demo/confirm-modal.component';
export interface MediaPickerConfig {
  /** Filter to specific content types (e.g. ['image']). Empty = all. */
  contentTypes?: string[];
  /** Allow multiple selection. Default false. */
  multiple?: boolean;
  /** Modal title. */
  title?: string;
  /** Max selectable items. Default 1 for single, unlimited for multiple. */
  maxSelect?: number;
  /** Auto-start upload when files are selected. Default true. */
  autoUpload?: boolean;
  /** IDs of already-selected media to pre-select when opening. */
  preSelectedIds?: string[];
  /** Opens the photo editor on a single browsed image before it is uploaded (e.g. `{ cropPreset: 'r0' }` for a square). */
  editBeforeUpload?: { cropPreset?: string };
}

type PickerTab = 'library' | 'upload';

/**
 * MediaPickerModalComponent
 * ─────────────────────────
 * A full media picker modal with two tabs:
 *   • Media Library — browse/search existing media with grid + selection
 *   • Upload files  — upload new media via the existing MediaUploadComponent
 *
 * Opens via ModalService.open() and returns the selected Media item(s) on close.
 *
 * Usage:
 *   const ref = modalService.open(MediaPickerModalComponent, {
 *     size: 'xl',
 *     data: { contentTypes: ['image'], title: 'Choose an Image' }
 *   });
 *   const selected = await ref.afterClosed(); // Media | Media[] | undefined
 */
@Component({
  selector: 'app-media-picker-modal',
  standalone: true,
  imports: [SkeletonComponent, CommonModule, FormsModule, ModalHeaderComponent, SpinnerComponent, MediaUploadComponent, UploadToastPanelComponent],
  templateUrl: './media-picker-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './media-picker-modal.component.scss'
})
export class MediaPickerModalComponent implements OnInit {
  ref    = inject<ModalRef<Media | Media[] | null>>(MODAL_REF);
  config = inject<MediaPickerConfig>(MODAL_DATA) ?? {};

  private mediaService = inject(MediaService);
  private uploadToast  = inject(UploadToastService);
  private modalService = inject(ModalService);

  activeTab    = signal<PickerTab>('library');
  /** True while an edited image is being uploaded back to the library. */
  editing      = signal(false);
  mediaItems   = signal<Media[]>([]);
  selected     = signal<Media[]>([]);
  loading      = signal(false);
  loadingMore  = signal(false);
  searchQuery  = '';
  page         = 1;
  hasMore      = signal(true);

  /** Explicitly focused item (for multi-select sidebar clicks). */
  focusedItem = signal<Media | null>(null);

  /** The item shown in the sidebar detail panel. */
  activeItem = computed<Media | null>(() => this.focusedItem() ?? this.selected()[0] ?? null);

  /** Total size of all selected items, formatted. */
  totalSelectedSize = computed(() => {
    const total = this.selected().reduce((sum, m) => {
      const s = m.size as any;
      const bytes = (s && typeof s === 'object') ? (s.size || 0) : (typeof s === 'number' ? s : 0);
      return sum + bytes;
    }, 0);
    return this.mediaService.formatBytes(total);
  });

  uploadConfig: IMediaUploadConfig = {
    maxFileSize: MediaService.MAX_FILE_SIZE,
    compressionEnabled: true,
    compressionQuality: 0.8,
  };

  async ngOnInit(): Promise<void> {
    await this.loadMedia();

    // Pre-select items if IDs were provided
    const preIds = this.config.preSelectedIds;
    if (preIds && preIds.length > 0) {
      const idSet = new Set(preIds);
      const matches = this.mediaItems().filter(m => m.id && idSet.has(m.id));
      if (matches.length > 0) {
        this.selected.set(matches);
      }
    }
  }

  async loadMedia(reset = true): Promise<void> {
    if (reset) {
      this.page = 1;
      this.hasMore.set(true);
      this.loading.set(true);
    } else {
      this.loadingMore.set(true);
    }

    try {
      const contentType = this.config.contentTypes ?? [];
      const result = await this.mediaService.getMediaListPaged({
        page: this.page,
        limit: 30,
        searchTerm: this.searchQuery,
        contentType,
        includeCountByType: false,
        selectedIds: reset ? (this.config.preSelectedIds ?? []) : [],
      });

      if (reset) {
        this.mediaItems.set(result.list);
      } else {
        // Append, avoiding duplicates
        const existingIds = new Set(this.mediaItems().map(m => m.id));
        const newItems = result.list.filter(m => !existingIds.has(m.id));
        this.mediaItems.update(items => [...items, ...newItems]);
      }

      this.hasMore.set(this.page < result.pageCount);
    } catch (e) {
      console.error('Media picker load failed:', e);
    } finally {
      this.loading.set(false);
      this.loadingMore.set(false);
    }
  }

  onSearch(): void {
    this.loadMedia(true);
  }

  onGridScroll(event: Event): void {
    if (!this.hasMore() || this.loadingMore()) return;
    const el = event.target as HTMLElement;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 100) {
      this.page++;
      this.loadMedia(false);
    }
  }

  isSelected(item: Media): boolean {
    return this.selected().some(s => s.id === item.id);
  }

  /** Single click = select (show in sidebar). */
  toggleSelect(item: Media): void {
    const isMultiple = this.config.multiple ?? false;
    if (this.isSelected(item)) {
      this.selected.update(arr => arr.filter(s => s.id !== item.id));
    } else {
      if (isMultiple) {
        this.selected.update(arr => [...arr, item]);
      } else {
        this.selected.set([item]);
      }
    }
  }

  /** Remove / Clear selection: drops the selection AND the focused item, because the details sidebar shows the focused item first. */
  clearSelection(): void {
    this.selected.set([]);
    this.focusedItem.set(null);
  }

  /** Remove = delete the file from the media library (after a confirmation), then clear it from the selection. */
  async deleteActive(): Promise<void> {
    const item = this.activeItem();
    if (!item?.id) return;
    // Find out where the file is used first, so the confirmation can say so. If that lookup fails, fall back to the generic warning.
    let links: { id: string; name: string; reference: string }[] | null = null;
    // The item already carries the same list the Detach dialog shows (`uploadTo`); ask the server only when it is missing.
    const own = (item as unknown as { uploadTo?: { id: string; name: string; reference: string }[] | null }).uploadTo;
    if (Array.isArray(own)) links = own;
    else { try { links = await this.mediaService.getMediaLinks(item.id); } catch { links = null; } }
    const used = links && links.length > 0;
    const shown = (links ?? []).slice(0, 8).map((l) => `• ${l.reference}: ${l.name || l.id}`);
    const more = links && links.length > shown.length ? `
… and ${links.length - shown.length} more` : '';
    const ref = this.modalService.open<ConfirmModalComponent, ConfirmModalData, boolean>(ConfirmModalComponent, {
      size: 'sm',
      closeOnBackdrop: false,
      data: {
        title: used ? 'This file is in use' : 'Delete file',
        message: used
          ? `"${item.name}" is used by ${links!.length} item${links!.length === 1 ? '' : 's'}. If you delete it, they will lose their picture.`
          : `Delete "${item.name}" from the media library?`,
        note: used ? shown.join('\n') + more : links === null ? 'Could not check whether this file is used elsewhere.' : undefined,
        confirm: used ? 'Delete anyway' : 'Delete',
        danger: true,
      },
    });
    if ((await ref.afterClosed()) !== true) return;
    try {
      const ok = await this.mediaService.deleteMedia(item.id, item.mediaType);
      if (!ok) throw new Error('The file could not be deleted.');
      this.selected.set(this.selected().filter((m) => m.id !== item.id));
      this.focusedItem.set(null);
      await this.loadMedia(true);
    } catch (e: any) {
      this.uploadToast.add({ id: `error-${Date.now()}`, name: 'Delete failed', size: '', status: 'failed', progress: 0, error: e?.message ?? 'Delete failed' });
    }
  }

  /** Double click = confirm and close (single-select only). */
  confirmItem(item: Media): void {
    if (this.config.multiple) return;
    this.ref.close(item);
  }


  onUploadComplete(uploaded: Media[]): void {
    // Toast progress is already handled by MediaUploadComponent.
    // Just switch to library tab and reload.
    // the file was uploaded and will appear in the refreshed list.
    this.activeTab.set('library');
    this.loadMedia().then(() => {
      // Try to auto-select the uploaded items in the refreshed list
      if (uploaded.length > 0) {
        const uploadedIds   = new Set(uploaded.filter(u => u.id).map(u => u.id));
        const uploadedNames = new Set(uploaded.filter(u => u.name).map(u => u.name));

        const freshMatches = this.mediaItems().filter(
          m => (m.id && uploadedIds.has(m.id)) || (m.name && uploadedNames.has(m.name)),
        );

        if (freshMatches.length > 0) {
          this.selected.set(this.config.multiple ? freshMatches : [freshMatches[0]]);
        } else {
          // Fallback: select the first (newest) item
          this.selected.set([this.mediaItems()[0]]);
        }
      } else {
        // No uploaded media info — select the first (newest) item
        if (this.mediaItems().length > 0) {
          this.selected.set([this.mediaItems()[0]]);
        }
      }
    });
  }

  confirm(): void {
    const sel = this.selected();
    if (sel.length === 0) return;
    this.ref.close(this.config.multiple ? sel : sel[0]);
  }

  onUploadError(error: string): void {
    this.uploadToast.add({
      id: `error-${Date.now()}`,
      name: 'Upload failed',
      size: '',
      status: 'failed',
      progress: 0,
      error,
    });
  }

  /** In multi-select mode, click a sidebar item to show its details. */
  setActiveItem(item: Media): void {
    this.focusedItem.set(item);
  }

  /**
   * Edit the currently-detailed image in the shared full-screen image editor,
   * then upload the result as a NEW media item (non-destructive — the original
   * is kept) and select it. Mirrors the media-preview edit flow: prefer the
   * authenticated raw blob so the canvas stays untainted and export works.
   */
  async editActive(): Promise<void> {
    const item = this.activeItem();
    if (!item || !item.isImage || this.editing()) return;

    const mediaId = item.id;
    const fallbackUrl = item.imageUrl;
    if (!mediaId && !fallbackUrl) return;

    // Same-origin copy when possible; otherwise the direct URL, the logged reason and a Retry button (see loadEditorImage).
    const load = () => loadEditorImage(this.mediaService, mediaId, fallbackUrl, 'media-picker.editImage');
    const source = await load();

    const ref = this.modalService.open<ImageEditorModalComponent, ImageEditorModalData, Blob | undefined>(
      ImageEditorModalComponent,
      {
        size: 'fullscreen',
        closeable: false,
        data: { imageUrl: source.url, fileName: item.name, sourceIssue: source.issue, reloadSource: load },
      },
    );

    let editedBlob: Blob | undefined;
    try {
      editedBlob = await ref.afterClosed();
    } finally {
      if (source.objectUrl) URL.revokeObjectURL(source.objectUrl);
    }
    if (!editedBlob) return;

    // The editor exports WebP (JPEG/PNG fallback); derive the extension from the
    // blob's actual type so the backend stores a matching content-type.
    const type = editedBlob.type || 'image/webp';
    const ext = type === 'image/jpeg' ? 'jpg' : type === 'image/png' ? 'png' : 'webp';
    const baseName = (item.name || 'image').replace(/\.[^.]+$/, '');
    const file = new File([editedBlob], `edited-${baseName}.${ext}`, { type });

    this.editing.set(true);
    try {
      const result = await this.mediaService.uploadFile(file, this.uploadConfig);
      // A server-side rejection comes back as `{ success: false }`, not an exception.
      if (result.success === false) throw new Error(result.error || result.message || 'Upload failed');
      const newMedia = result?.data?.[0];
      await this.loadMedia(true);
      if (newMedia?.id) {
        const match = this.mediaItems().find(m => m.id === newMedia.id) ?? newMedia;
        this.selected.set(this.config.multiple ? [...this.selected(), match] : [match]);
        this.focusedItem.set(match);
      }
    } catch (e: any) {
      console.error('Failed to upload edited image', e);
      this.uploadToast.add({
        id: `error-${Date.now()}`,
        name: 'Edit failed',
        size: '',
        status: 'failed',
        progress: 0,
        error: e?.message ?? 'Upload failed',
      });
    } finally {
      this.editing.set(false);
    }
  }

  private sanitizer = inject(DomSanitizer);

  emptyIcon(): SafeHtml {
    const type = (this.config.contentTypes ?? [])[0] || 'image';
    const icons: Record<string, string> = {
      image: '<svg width="48" height="48" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24" style="color:#94a3b8"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>',
      video: '<svg width="48" height="48" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24" style="color:#94a3b8"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>',
      audio: '<svg width="48" height="48" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24" style="color:#94a3b8"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
      document: '<svg width="48" height="48" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24" style="color:#94a3b8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
    };
    return this.sanitizer.bypassSecurityTrustHtml(icons[type] || icons['image']);
  }

  onImgError(event: Event): void {
    const img = event.target as HTMLImageElement;
    img.style.display = 'none';
  }

  formatSize(size: any): string {
    let bytes = 0;
    if (size && typeof size === 'object') bytes = size.size || 0;
    else if (typeof size === 'number') bytes = size;
    return this.mediaService.formatBytes(bytes);
  }

  formatDate(d: any): string {
    if (!d) return '—';
    const date = typeof d === 'string' ? new Date(d) : d;
    return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  getContentType(item: Media): string {
    return item.contentType || item.mediaType?.fileType || 'file';
  }

  getDimensions(item: Media): string {
    const s = item.size as any;
    if (s?.width && s?.height) return `${s.width} × ${s.height}`;
    return '—';
  }
}
