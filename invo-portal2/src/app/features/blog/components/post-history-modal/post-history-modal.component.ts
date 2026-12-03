import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import type { ModalRef } from '@shared/modal/services/modal.service';
import { ToastService } from '@shared/components/toast/services/toast.service';

// Modals resolve from the ROOT injector, so the route-scoped BLOG_API token
// isn't visible here — inject the root-provided concrete directly.
import { BlogHttpApi } from '../../services/blog-http-api';
import { BlogPost, BlogPostVersion } from '../../services/blog.types';

export interface PostHistoryModalData { postId: string; }

/**
 * Full-screen Post History: a left rail of saved versions (current +
 * published/draft/autosave snapshots) and a right preview of the selected
 * version, with a Restore action.
 */
@Component({
  selector: 'app-blog-post-history-modal',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './post-history-modal.component.html',
  styleUrl: './post-history-modal.component.scss',
})
export class PostHistoryModalComponent implements OnInit {
  private api      = inject(BlogHttpApi);
  private toast    = inject(ToastService);
  private sanitizer = inject(DomSanitizer);
  private modalRef = inject<ModalRef<BlogPost | undefined>>(MODAL_REF);
  private data     = inject<PostHistoryModalData>(MODAL_DATA);

  loading       = signal(true);
  loadingDetail = signal(false);
  restoring     = signal(false);
  versions      = signal<BlogPostVersion[]>([]);
  selectedId    = signal<string | null>(null);
  detail        = signal<BlogPost | null>(null);

  previewTitle = computed(() => {
    const d = this.detail();
    if (!d) return '';
    const lang = d.defaultLanguage || 'en';
    return d.translations?.[lang]?.title ?? (Object.values(d.translations ?? {})[0] as any)?.title ?? (d as any).title ?? '';
  });
  previewContent = computed<SafeHtml>(() => {
    const d = this.detail();
    if (!d) return '';
    const lang = d.defaultLanguage || 'en';
    const html = d.translations?.[lang]?.content ?? (Object.values(d.translations ?? {})[0] as any)?.content ?? (d as any).content ?? '';
    return this.sanitizer.bypassSecurityTrustHtml(html);
  });

  async ngOnInit(): Promise<void> {
    try {
      const list = await this.api.getPostHistory(this.data.postId);
      this.versions.set(list);
      const first = list.find(v => v.isCurrent) ?? list[0];
      if (first) await this.select(first);
    } catch {
      this.versions.set([]);
    } finally {
      this.loading.set(false);
    }
  }

  async select(v: BlogPostVersion): Promise<void> {
    this.selectedId.set(v.id);
    this.loadingDetail.set(true);
    try {
      this.detail.set(await this.api.getPostVersion(v.id));
    } catch {
      this.detail.set(null);
    } finally {
      this.loadingDetail.set(false);
    }
  }

  async restore(): Promise<void> {
    const id = this.selectedId();
    if (!id || this.restoring()) return;
    this.restoring.set(true);
    try {
      const post = await this.api.restorePostVersion(this.data.postId, id);
      this.toast.success('BLOG.HISTORY.RESTORED');
      this.modalRef.close(post);
    } catch (e: any) {
      this.toast.error('COMMON.SAVE_FAILED', e?.message);
      this.restoring.set(false);
    }
  }

  close(): void { this.modalRef.close(undefined); }
}
