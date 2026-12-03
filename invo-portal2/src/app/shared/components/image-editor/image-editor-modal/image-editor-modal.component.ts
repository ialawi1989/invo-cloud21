import { Component, DestroyRef, inject, signal, viewChild, ChangeDetectionStrategy } from '@angular/core';
import { MODAL_DATA, MODAL_REF } from '../../../modal/utils/modal.tokens';
import { ModalRef } from '../../../modal/services/modal.service';
import { ImageEditorComponent } from '../image-editor.component';
import type { EditorImageSource, EditorSourceIssue } from '../utils/editor-image-source';

export interface ImageEditorModalData {
  /** URL of the image to edit. */
  imageUrl: string;
  /** Original file name (used for naming the saved blob). */
  fileName?: string;
  /** Starting crop preset ('r0' = 1:1 square). */
  initialCropPreset?: string;
  /**
   * The image is an existing library item. When true, Save asks "save as new" or "replace the original" and the modal
   * closes with an {@link ImageEditorSaveResult} instead of a bare Blob.
   */
  allowReplace?: boolean;
  /** Set when the caller could not load a same-origin copy: the editor shows the reason and keeps Save off while export is blocked. */
  sourceIssue?: EditorSourceIssue | null;
  /** Re-runs the caller's load (the /raw route, then the inline copy). Gives the editor its "Retry loading" button. */
  reloadSource?: () => Promise<EditorImageSource>;
}

/** What the modal closes with when `allowReplace` is set. */
export interface ImageEditorSaveResult {
  blob: Blob;
  mode: 'new' | 'replace';
  /** Replace only: delete the original afterwards (false = keep it in the library as the old version). */
  deleteOriginal: boolean;
}

/**
 * Modal wrapper for the image editor.
 * Opens fullscreen. Returns a Blob of the edited image on save
 * (an ImageEditorSaveResult when `allowReplace` is set).
 *
 * Usage:
 *   const ref = modalService.open(ImageEditorModalComponent, {
 *     size: 'fullscreen',
 *     closeable: false,
 *     data: { imageUrl: media.imageUrl, fileName: media.name }
 *   });
 *   const blob = await ref.afterClosed();
 *   if (blob) { // upload blob as new media }
 */
@Component({
  selector: 'app-image-editor-modal',
  standalone: true,
  imports: [ImageEditorComponent],
  templateUrl: './image-editor-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './image-editor-modal.component.scss',
})
export class ImageEditorModalComponent {
  data = inject<ImageEditorModalData>(MODAL_DATA);
  ref  = inject<ModalRef<Blob | ImageEditorSaveResult | undefined>>(MODAL_REF);

  private readonly editor = viewChild(ImageEditorComponent);
  readonly issue = signal<EditorSourceIssue | null>(this.data.sourceIssue ?? null);
  readonly retrying = signal(false);
  /** The blob: URL a successful retry created; this modal owns it (the opener revokes only the one it made). */
  private retriedObjectUrl: string | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => { if (this.retriedObjectUrl) URL.revokeObjectURL(this.retriedObjectUrl); });
  }

  /** Re-runs the caller's load; on success the editor swaps to the same-origin copy (so Save works), otherwise the new reason shows. */
  async retry(): Promise<void> {
    if (!this.data.reloadSource || this.retrying()) return;
    this.retrying.set(true);
    try {
      const src = await this.data.reloadSource();
      if (this.retriedObjectUrl) URL.revokeObjectURL(this.retriedObjectUrl);
      this.retriedObjectUrl = src.objectUrl;
      this.issue.set(src.issue);
      this.editor()?.reload(src.url);
    } finally {
      this.retrying.set(false);
    }
  }

  /** The edited image waiting for the "new or replace" answer. */
  pending = signal<Blob | null>(null);
  mode = signal<'new' | 'replace'>('new');
  deleteOriginal = signal(false);

  onSave(blob: Blob): void {
    if (this.data.allowReplace) this.pending.set(blob);
    else this.ref.close(blob);
  }

  confirm(blob: Blob): void {
    const result: ImageEditorSaveResult = { blob, mode: this.mode(), deleteOriginal: this.mode() === 'replace' && this.deleteOriginal() };
    this.ref.close(result);
  }
}
