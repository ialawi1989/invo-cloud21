import { ChangeDetectionStrategy, Component, inject, input, linkedSignal, signal } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { ToastService } from '@shared/components/toast/services/toast.service';
import { MediaService } from '../../../settings/media/services/media.service';
import { DocAttachment, DocAttachmentsComponent } from '../doc-attachments/doc-attachments.component';

/**
 * The collapsible "Attachments" card on a document's view page. Unlike the form (which defers to its own
 * Save) the view persists immediately — matching legacy's `autoUpload` + immediate-save: add and remove use
 * the media API's own two endpoints, queued through one chain so an add followed by a remove can't race
 * (a later failure-rollback must never restore a snapshot older than an earlier successful call).
 * Drop it in a view with `<app-doc-view-attachments beforePaper type="creditNote" [docId]="id" [attachments]="doc.attachment"/>`.
 */
@Component({
  selector: 'app-doc-view-attachments',
  standalone: true,
  imports: [TranslateModule, DocAttachmentsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './doc-view-attachments.component.html',
})
export class DocViewAttachmentsComponent {
  private media = inject(MediaService);
  private toast = inject(ToastService);

  /** Media type of the document (`invoice`, `creditNote`, …). */
  type = input.required<string>();
  docId = input.required<string>();
  attachments = input<DocAttachment[]>([]);

  collapsed = signal(true);
  /** Follows the document's list whenever it reloads; optimistic edits live here until then. */
  list = linkedSignal<DocAttachment[]>(() => this.attachments() ?? []);

  private queue: Promise<void> = Promise.resolve();

  onAdded(list: DocAttachment[]): void { this.queue = this.queue.then(() => this.persistAdd(list)); }
  onRemoved(a: DocAttachment): void { this.queue = this.queue.then(() => this.persistRemove(a)); }

  private async persistAdd(list: DocAttachment[]): Promise<void> {
    const previous = this.list();
    this.list.set(list);
    try {
      const ok = await this.media.appendAttachment({ type: this.type(), id: this.docId(), attachment: list.map(a => ({ id: a.id })) } as any);
      if (!ok) throw new Error();
    } catch {
      this.list.set(previous);
      this.toast.error('COMMON.SAVE_FAILED');
    }
  }

  private async persistRemove(a: DocAttachment): Promise<void> {
    const previous = this.list();
    this.list.set(previous.filter(x => x.id !== a.id));
    try {
      const ok = await this.media.deleteAttachment({ type: this.type(), id: this.docId(), mediaId: a.id } as any);
      if (!ok) throw new Error();
    } catch {
      this.list.set(previous);
      this.toast.error('COMMON.DELETE_FAILED');
    }
  }
}
