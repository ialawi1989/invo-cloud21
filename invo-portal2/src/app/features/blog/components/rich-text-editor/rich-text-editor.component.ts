import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  ViewChild,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { BLOG_API } from '../../services/blog-api';
import { estimateReadingTime } from '../../utils/blog-utils';

import { TooltipDirective } from '@shared/directives/tooltip.directive';
/**
 * Minimal-but-functional rich text editor backed by the browser's
 * `contenteditable` API and `document.execCommand`. Chosen over a
 * heavyweight (TipTap / CKEditor) dependency so this slice ships
 * without pulling new packages into the bundle.
 *
 * Features the composer relies on:
 *   - Bold / italic, H2 / H3, ul / ol, blockquote, code, divider, link
 *   - Image upload via `BLOG_API.upload(file)` → inserted as `<img>`
 *   - Hashtag autocomplete: typing `#` triggers a popover with matching
 *     hashtag suggestions queried from the API (debounced).
 *   - Live word count + reading-time estimate (200 wpm).
 *
 * The component is uncontrolled — the editable div owns its DOM. The
 * parent reads/writes via `value` + `valueChange`; we re-seed the HTML
 * when `value` changes from outside (e.g. language tab switch).
 */
@Component({
  selector: 'app-blog-rich-text-editor',
  standalone: true,
  imports: [TooltipDirective, CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './rich-text-editor.component.html',
  styleUrl: './rich-text-editor.component.scss',
})
export class RichTextEditorComponent {
  private api = inject(BLOG_API);

  // ── Inputs ─────────────────────────────────────────────────────────
  value = input<string>('');
  rtl   = input<boolean>(false);

  // ── Outputs ────────────────────────────────────────────────────────
  valueChange = output<string>();

  // ── DOM ────────────────────────────────────────────────────────────
  @ViewChild('editor', { static: true }) editorRef!: ElementRef<HTMLDivElement>;

  // ── State ──────────────────────────────────────────────────────────
  private syncedValue = signal<string>('');
  hashtagOpen        = signal(false);
  hashtagSuggestions = signal<string[]>([]);
  hashtagPos         = signal<{ top: number; left: number }>({ top: 0, left: 0 });
  private hashtagQuery = signal('');
  private hashtagTimer: any = null;
  private rangeBeforePicker: Range | null = null;

  wordCount   = computed(() => {
    const text = this.syncedValue().replace(/<[^>]*>/g, ' ');
    return text.split(/\s+/).filter(Boolean).length;
  });
  readingTime = computed(() => estimateReadingTime(this.syncedValue()));

  constructor() {
    // Re-seed the editor when the parent replaces the value (e.g. switching
    // language tab). Avoid round-trips: only re-set innerHTML when the
    // outside value differs from our last synced one.
    effect(() => {
      const v = this.value() ?? '';
      if (v === this.syncedValue()) return;
      this.syncedValue.set(v);
      if (this.editorRef?.nativeElement && this.editorRef.nativeElement.innerHTML !== v) {
        this.editorRef.nativeElement.innerHTML = v;
      }
    });
  }

  // ── Commands ───────────────────────────────────────────────────────
  cmd(command: string, arg?: string): void {
    this.editorRef.nativeElement.focus();
    document.execCommand(command, false, arg);
    this.onInput();
  }

  promptLink(): void {
    const url = window.prompt('https://…');
    if (!url) return;
    this.cmd('createLink', url);
  }

  wrapCode(): void {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    const code = document.createElement('code');
    code.textContent = range.toString();
    range.deleteContents();
    range.insertNode(code);
    sel.removeAllRanges();
    this.onInput();
  }

  async onImageFile(files: FileList | null): Promise<void> {
    const file = files?.[0];
    if (!file) return;
    const { url } = await this.api.upload(file);
    this.cmd('insertImage', url);
  }

  // ── Input handler ──────────────────────────────────────────────────
  onInput(): void {
    const html = this.editorRef.nativeElement.innerHTML;
    this.syncedValue.set(html);
    this.valueChange.emit(html);
    this.maybeOpenHashtag();
  }

  onKeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape' && this.hashtagOpen()) {
      this.hashtagOpen.set(false);
    }
  }

  // ── Hashtag autocomplete ───────────────────────────────────────────
  private maybeOpenHashtag(): void {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return this.closeHashtagMenu();
    const range = sel.getRangeAt(0);
    const node  = range.endContainer;
    if (node.nodeType !== Node.TEXT_NODE) return this.closeHashtagMenu();

    const text = (node.textContent ?? '').slice(0, range.endOffset);
    // Look for the last `#word` immediately preceding the caret.
    const match = text.match(/#([\p{L}\p{N}_]*)$/u);
    if (!match) return this.closeHashtagMenu();

    this.rangeBeforePicker = range.cloneRange();
    const query = match[1] ?? '';
    this.hashtagQuery.set(query);

    const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
    this.hashtagPos.set({ top: rect.bottom + 4, left: rect.left });
    this.hashtagOpen.set(true);

    if (this.hashtagTimer) clearTimeout(this.hashtagTimer);
    this.hashtagTimer = setTimeout(() => this.loadHashtagSuggestions(query), 180);
  }

  private async loadHashtagSuggestions(q: string): Promise<void> {
    try {
      const rows = await this.api.listTaxonomies({ taxonomyType: 'hashtag', search: q });
      this.hashtagSuggestions.set(rows.slice(0, 8).map(r => r.slug));
    } catch {
      this.hashtagSuggestions.set([]);
    }
  }

  pickHashtag(name: string): void {
    const range = this.rangeBeforePicker;
    if (!range) { this.closeHashtagMenu(); return; }

    // Replace the partial `#xxx` typed so far with the full tag.
    const sel = window.getSelection();
    if (!sel) return;
    sel.removeAllRanges();
    sel.addRange(range);

    const node = range.endContainer;
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? '';
      const start = text.slice(0, range.endOffset).search(/#[\p{L}\p{N}_]*$/u);
      if (start >= 0) {
        const before = text.slice(0, start);
        const after  = text.slice(range.endOffset);
        (node as Text).textContent = `${before}#${name} ${after}`;
        const newRange = document.createRange();
        newRange.setStart(node, before.length + name.length + 2);
        newRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(newRange);
      }
    }
    this.closeHashtagMenu();
    this.onInput();
  }

  closeHashtagMenu(): void {
    if (this.hashtagOpen()) this.hashtagOpen.set(false);
  }

  @HostListener('window:click', ['$event'])
  onWindowClick(e: MouseEvent): void {
    if (!this.hashtagOpen()) return;
    const target = e.target as HTMLElement | null;
    if (!target?.closest('.rte__hashtag') && !target?.closest('.rte__area')) {
      this.closeHashtagMenu();
    }
  }
}
