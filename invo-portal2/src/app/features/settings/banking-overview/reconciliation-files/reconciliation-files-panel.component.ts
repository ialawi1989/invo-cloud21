import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { ConfirmModalComponent, ConfirmModalData } from '@shared/modal/demo/confirm-modal.component';
import { ModalService } from '@shared/modal/services/modal.service';

import { ATTACHMENT_EXTENSIONS } from './utils/reconciliation-files.rules';
import { ReconciliationFilesService } from './services/reconciliation-files.service';
import { presentServerMessage, serverMessageOfError, toastDetail } from '../services/server-message';
import { PendingFile, StoredFile, UploadTarget } from './models/reconciliation-files.types';
import { UploadQueue } from './utils/upload-queue';

/**
 * The files of one reconciliation: the ones the server holds (statement file and attachments), the ones still waiting to be
 * sent with their state, and the actions on them. It never saves the reconciliation: "Retry upload" sends the files only.
 *
 * The host owns the {@link UploadQueue} (it fills the queue and runs it after its own save) and tells the panel where retry
 * should send (`target`) and which period's stored files to list (`reconciliationId`).
 */
@Component({
  selector: 'app-reconciliation-files-panel',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reconciliation-files-panel.component.html',
  styleUrl: './reconciliation-files-panel.component.scss',
})
export class ReconciliationFilesPanelComponent {
  readonly queue = input.required<UploadQueue>();
  /** The period whose stored files are listed; null while the period is not saved yet. */
  readonly reconciliationId = input<string | null>(null);
  /** Where "Retry upload" sends. Null disables retry (nothing to send to yet). */
  readonly target = input<UploadTarget | null>(null);
  /** A completed period: files can only be downloaded. */
  readonly readonly = input<boolean>(false);
  /** Everything queued has been stored after a retry. The host may now move on (e.g. leave the page). */
  readonly settled = output<void>();

  private files = inject(ReconciliationFilesService);
  private toast = inject(ToastService);
  private modal = inject(ModalService);
  private translate = inject(TranslateService);

  readonly stored = signal<StoredFile[]>([]);
  readonly listFailed = signal<boolean>(false);
  readonly downloading = signal<string>('');
  readonly accept = ATTACHMENT_EXTENSIONS.map(e => '.' + e).join(',');

  constructor() {
    withTranslations('settings/banking-overview');
    effect(() => {
      const id = this.reconciliationId();
      untracked(() => { void this.refresh(id); });
    });
  }

  /** Reads the period's files from the server. */
  async refresh(id: string | null = this.reconciliationId()): Promise<void> {
    if (!id || id === '0') { this.stored.set([]); this.listFailed.set(false); return; }
    try {
      this.stored.set(await this.files.list(id));
      this.listFailed.set(false);
      this.queue().dropUploaded();
    } catch {
      this.listFailed.set(true);
    }
  }

  pick(event: Event): void {
    const input = event.target as HTMLInputElement;
    for (const file of Array.from(input.files ?? [])) {
      const problem = this.queue().add(file, 'attachment', this.stored().length);
      if (problem) this.toast.warning(this.translate.instant('BANKING_OVERVIEW.FILES.ERR.' + problem, { name: file.name }));
    }
    input.value = '';
  }

  discard(item: PendingFile): void { this.queue().discard(item.key); }

  /** File-only retry: the reconciliation is not saved again. */
  async retry(): Promise<void> {
    const target = this.target();
    if (!target) return;
    const summary = await this.queue().run(target);
    if (summary.skipped) return;
    await this.refresh();
    if (!this.queue().hasUnfinished()) this.settled.emit();
  }

  async download(file: StoredFile): Promise<void> {
    if (this.downloading()) return;
    this.downloading.set(file.id);
    try {
      // A fresh link each time, opened at once and never kept: it lives for 5 minutes and each issue is audited.
      const { url } = await this.files.downloadUrl(file.id);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      this.toast.error('BANKING_OVERVIEW.FILES.DOWNLOAD_FAILED', toastDetail(this.translate, serverMessageOfError(e)));
    } finally {
      this.downloading.set('');
    }
  }

  async remove(file: StoredFile): Promise<void> {
    const ref = this.modal.open<ConfirmModalComponent, ConfirmModalData, boolean>(ConfirmModalComponent, {
      size: 'sm',
      data: {
        title: this.translate.instant('BANKING_OVERVIEW.FILES.REMOVE_TITLE'),
        message: this.translate.instant('BANKING_OVERVIEW.FILES.REMOVE_MESSAGE', { name: file.fileName }),
        confirm: this.translate.instant('COMMON.YES'),
      },
    });
    if ((await ref.afterClosed()) !== true) return;
    try {
      const res = await this.files.remove(file.id);
      if (!res.ok) { this.toast.error('BANKING_OVERVIEW.FILES.REMOVE_FAILED', toastDetail(this.translate, res.message)); return; }
      await this.refresh();
    } catch (e) {
      this.toast.error('BANKING_OVERVIEW.FILES.REMOVE_FAILED', toastDetail(this.translate, serverMessageOfError(e)));
    }
  }

  /** The "why" of a refused upload: the server's words, cleaned (the queue keeps them as received). */
  why(message: string): string {
    return presentServerMessage(this.translate, message);
  }

  sizeLabel(bytes: number): string {
    return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
}
