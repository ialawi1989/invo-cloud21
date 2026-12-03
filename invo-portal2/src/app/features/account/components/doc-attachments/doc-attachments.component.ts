import '../../account-i18n';
import { Component, HostListener, computed, inject, input, output, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { LanguageService } from '@core/i18n/language.service';
import { DropdownMenuBtnComponent, DropdownMenuBtnItem } from '@shared/components/dropdown-menu-btn/dropdown-menu-btn.component';
import { SpinnerComponent } from '@shared/components/spinner';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { ConfirmModalComponent, ConfirmModalData } from '@shared/modal/demo/confirm-modal.component';
import { MediaService } from '../../../settings/media/services/media.service';

/** Media reference stored on a document's `attachment` array. Freshly-picked items carry a flat
 *  `size` (from `toAttachment()`); items reloaded from the backend carry `Media.size`'s raw JSONB
 *  shape (`{size, formatted}`) verbatim (`invoice.repo.ts`'s attachment JOIN) — `sizeMb()` below
 *  normalizes either shape rather than assuming one. */
export interface DocAttachment {
  id: string;
  size: number | { size: number; formatted?: string };
  mediaUrl: string;
  mediaType: string;
  mediaName: string;
}

// Matches legacy `AttachmentComponent`'s defaults exactly (`maxFiles = 3`, `MediaService.maxFileSize = 5242880`).
const MAX_FILES = 3;
const MAX_BYTES = 5242880;

const toAttachment = (m: any): DocAttachment => ({
  id: String(m?.id ?? m?._id ?? ''),
  size: typeof m?.getSize === 'number' ? m.getSize : Number(m?.size?.size ?? m?.mediaSize ?? 0) || 0,
  mediaUrl: m?.imageUrl || m?.url?.defaultUrl || m?.url?.original || m?.url?.thumbnail || '',
  mediaType: m?.mediaType?.fileType || m?.contentType || '',
  mediaName: m?.name || '',
});

/**
 * "Attach File(s)" block shared by every document form: upload from the desktop or pick from the
 * Documents library. The parent owns the array (`attachments`) and is told through `changed`.
 */
@Component({
  selector: 'app-doc-attachments',
  standalone: true,
  imports: [CommonModule, TranslateModule, DropdownMenuBtnComponent, SpinnerComponent],
  templateUrl: './doc-attachments.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './doc-attachments.component.scss',
})
export class DocAttachmentsComponent {
  private media = inject(MediaService);
  private modal = inject(ModalService);
  private toast = inject(ToastService);
  private lang = inject(LanguageService);

  /** The server may send `null` (or the string 'null') for a document with no files. */
  attachments = input<DocAttachment[] | null | undefined>([]);
  items = computed<DocAttachment[]>(() => { const a = this.attachments(); return Array.isArray(a) ? a : []; });
  /** Fires on every change (add or remove) with the full new list — for consumers that just track
   *  the array locally (the form pages, saved later as part of the whole document). */
  changed = output<DocAttachment[]>();
  /** Fires ONLY on add, with the full new list — an immediate-persist consumer (a view page) uses
   *  this with the add endpoint, which overwrites the whole column server-side and so needs the
   *  complete desired list, not just what's new. */
  added = output<DocAttachment[]>();
  /** Fires ONLY on remove, with the removed item — for an immediate-persist consumer that wants the
   *  real per-item delete endpoint (a server-side filter, matching legacy) instead of resending the
   *  whole list through the add endpoint's full-column overwrite. */
  removed = output<DocAttachment>();

  readonly max = MAX_FILES;
  /** Matches legacy's `FileSize` pipe (`{mega:true, precision:3}`) exactly, e.g. "5.000". */
  readonly maxSizeMb = (MAX_BYTES / (1024 * 1024)).toFixed(3);
  busy = signal(false);

  /** Warn before leaving mid-upload — the file wouldn't be attached, and there's no way to resume. */
  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(e: BeforeUnloadEvent): void {
    if (!this.busy()) return;
    e.preventDefault();
    e.returnValue = '';
  }

  menu(): DropdownMenuBtnItem[] {
    const t = (k: string) => this.lang.instant(k);
    return [
      { label: t('DOC_ATTACH.FROM_DESKTOP'), click: () => document.querySelector<HTMLInputElement>('app-doc-attachments input[type=file]')?.click(), disabled: false, danger: false },
      { label: t('DOC_ATTACH.FROM_DOCUMENTS'), click: () => void this.fromDocuments(), disabled: false, danger: false },
    ];
  }

  private add(items: DocAttachment[]): void {
    const current = this.items();
    const seen = new Set(current.map(a => a.id));
    const next = [...current, ...items.filter(a => a.id && !seen.has(a.id))];
    if (next.length > MAX_FILES) {
      this.toast.error('DOC_ATTACH.TOO_MANY');
      return;
    }
    this.changed.emit(next);
    this.added.emit(next);
  }

  async fromDesktop(input: HTMLInputElement): Promise<void> {
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length) return;
    this.busy.set(true);
    try {
      const added: DocAttachment[] = [];
      for (const f of files) {
        if (f.size > MAX_BYTES) { this.toast.error('DOC_ATTACH.TOO_BIG', f.name); continue; }
        const res = await this.media.uploadFile(f);
        (res.data ?? []).forEach(m => added.push(toAttachment(m)));
      }
      this.add(added);
    } catch (e: any) {
      this.toast.error('COMMON.OPS', e?.message ?? '');
    } finally {
      this.busy.set(false);
    }
  }

  async fromDocuments(): Promise<void> {
    const { MediaPickerModalComponent } =
      await import('../../../../shared/components/media-picker/media-picker-modal.component');
    const picked = await this.modal.open<any, any, any>(MediaPickerModalComponent, {
      size: 'xl',
      data: { contentTypes: ['document'], title: this.lang.instant('DOC_ATTACH.FROM_DOCUMENTS'), multiple: true },
      closeOnBackdrop: true,
    }).afterClosed();
    if (!picked) return;
    this.add((Array.isArray(picked) ? picked : [picked]).map(toAttachment));
  }

  async remove(a: DocAttachment): Promise<void> {
    const ok = await this.modal.open<ConfirmModalComponent, ConfirmModalData, boolean>(ConfirmModalComponent, {
      size: 'sm',
      data: {
        title: this.lang.instant('COMMON.DELETE'),
        message: this.lang.instant('DOC_ATTACH.CONFIRM_REMOVE', { name: a.mediaName || a.id }),
        danger: true,
      },
    }).afterClosed();
    if (!ok) return;
    this.changed.emit(this.items().filter(x => x.id !== a.id));
    this.removed.emit(a);
  }

  /** File extension (legacy shows a per-type icon, keyed off this). */
  extOf(a: DocAttachment): string {
    return (a.mediaName || '').split('.').pop()?.toLowerCase() ?? '';
  }

  /** Matches legacy `getFileIcon()`'s grouping exactly. */
  iconKind(a: DocAttachment): 'image' | 'pdf' | 'word' | 'excel' | 'ppt' | 'file' {
    const ext = this.extOf(a);
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(ext)) return 'image';
    if (ext === 'pdf') return 'pdf';
    if (['doc', 'docx'].includes(ext)) return 'word';
    if (['xls', 'xlsx'].includes(ext)) return 'excel';
    if (['ppt', 'pptx'].includes(ext)) return 'ppt';
    return 'file';
  }

  /** Defensive against every shape `size` has shown up as on an already-saved attachment (a flat
   *  byte count from `toAttachment()`, but also `{size:N}` when the raw invoice payload's item was
   *  never run through it) — never lets a mismatch render as "NaN". */
  sizeMb(a: DocAttachment): string {
    const raw: any = a.size;
    const bytes = typeof raw === 'number' ? raw : Number(raw?.size ?? raw) || 0;
    return (bytes / (1024 * 1024)).toFixed(3);
  }

  preview(a: DocAttachment): void {
    if (a.mediaUrl) window.open(a.mediaUrl, '_blank', 'noopener');
  }

  download(a: DocAttachment): void {
    void this.media.downloadMediaRaw(a.id, a.mediaName || a.id);
  }
}
