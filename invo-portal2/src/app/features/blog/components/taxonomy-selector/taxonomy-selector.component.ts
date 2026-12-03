import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { BLOG_API } from '../../services/blog-api';
import { BlogTaxonomy } from '../../services/blog.types';
import { RICH_EDITOR_AI_PROVIDER } from '@shared/components/rich-editor/utils/rich-editor-ai';
import { TooltipDirective } from '@shared/directives/tooltip.directive';

/**
 * Multi-select for categories / tags shown as chips below the picker.
 *
 * - Categories mode: chips have a "main" star toggle (only one main).
 * - Tags mode: free-form input lets the user add new tags inline; tags
 *   suggest matches as you type.
 *
 * Chip removal, "set as main", and add-from-input all bubble to the
 * parent via outputs; this component owns no model state of its own
 * beyond the search draft.
 */
@Component({
  selector: 'app-blog-taxonomy-selector',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, TooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './taxonomy-selector.component.html',
  styleUrl: './taxonomy-selector.component.scss',
})
export class TaxonomySelectorComponent implements OnInit, OnDestroy {
  private api = inject(BLOG_API);
  private destroyRef = inject(DestroyRef);
  /** Content-AI provider (blog composer supplies it). AI is hidden when absent. */
  private aiProvider = inject(RICH_EDITOR_AI_PROVIDER, { optional: true });

  mode        = input.required<'category' | 'tag'>();
  selectedIds = input.required<string[]>();
  /** Post body (HTML) used as context for AI suggestions. */
  aiContent   = input<string>('');
  /** Main category id — only meaningful in `category` mode. */
  mainId      = input<string | null>(null);
  /** Maximum selection. Enforced visually; the picker still emits and
   *  the parent should ignore extras. */
  maxCount    = input<number | null>(null);
  defaultLang = input<string>('en');
  /** Already-known taxonomies (e.g. the composer's full list) used to resolve
   *  selected-chip names even when they're outside the loaded pages. */
  known       = input<BlogTaxonomy[]>([]);

  /** When `placeholder` is omitted we render the i18n default. */
  placeholderOverride = input<string>('');
  emptyLabelOverride  = input<string>('');

  // ── Outputs ────────────────────────────────────────────────────────
  add     = output<BlogTaxonomy>();
  remove  = output<string>();
  setMain = output<string>();
  /** Tag mode only — request to create a new tag with this raw name. */
  createTag = output<string>();
  /** Category mode — request to create a new category with this raw name. */
  createCategory = output<string>();

  // ── Local state ────────────────────────────────────────────────────
  open    = signal(false);
  draft   = signal<string>('');
  loading = signal(false);
  private all     = signal<BlogTaxonomy[]>([]);
  private page    = signal(1);
  private hasMore = signal(true);
  private readonly LIMIT = 20;
  private debounce?: ReturnType<typeof setTimeout>;

  // Chips resolve from loaded pages + the parent-provided `known` list — but
  // ONLY for this picker's mode, so the category picker never renders tag
  // chips and vice-versa (selectedIds holds both types combined).
  byId = computed(() => {
    const mode = this.mode();
    const m = new Map<string, BlogTaxonomy>();
    for (const t of this.known()) if (t.taxonomyType === mode) m.set(t.id, t);
    for (const t of this.all()) if (t.taxonomyType === mode) m.set(t.id, t);
    return m;
  });

  /** Menu rows = loaded taxonomies of this mode, minus already-selected ones. */
  menuItems = computed(() => {
    const mode = this.mode();
    const selected = new Set(this.selectedIds());
    return this.all().filter(t => t.taxonomyType === mode && !selected.has(t.id));
  });

  /** Count of selected ids belonging to THIS mode (selectedIds is combined). */
  modeSelectedCount = computed(() => {
    const ids = this.byId();
    return this.selectedIds().filter(id => ids.has(id)).length;
  });

  private readonly scrollSentinel = viewChild<ElementRef<HTMLElement>>('scrollSentinel');
  private observer?: IntersectionObserver;

  constructor() {
    // (Re)attach the IntersectionObserver whenever the sentinel enters/leaves
    // the DOM (the menu is conditionally rendered).
    effect(() => {
      const el = this.scrollSentinel()?.nativeElement;
      this.observer?.disconnect();
      if (!el) return;
      this.observer = new IntersectionObserver(
        entries => { if (entries.some(e => e.isIntersecting)) this.loadMore(); },
        { root: el.closest('.ts__menu') as Element | null, rootMargin: '80px' },
      );
      this.observer.observe(el);
    });
  }

  ngOnInit(): void { void this.loadPage(1); }
  ngOnDestroy(): void { this.observer?.disconnect(); clearTimeout(this.debounce); }

  placeholder = computed(() => this.placeholderOverride() || (this.mode() === 'category' ? 'Pick a category…' : 'Type a tag…'));
  emptyLabel  = computed(() => this.emptyLabelOverride()  || (this.mode() === 'category' ? 'BLOG.COMPOSER.NO_CATEGORIES_SELECTED' : 'BLOG.COMPOSER.NO_TAGS_SELECTED'));

  // ── Behaviour ──────────────────────────────────────────────────────
  nameOf(t: BlogTaxonomy): string {
    const def = this.defaultLang();
    const tr = (t as any)?.translations;
    if (tr && typeof tr === 'object') {
      return tr[def]?.name ?? (Object.values(tr)[0] as any)?.name ?? (t as any).name ?? t.slug;
    }
    return (t as any).name ?? t.slug;
  }

  /** Load a page of taxonomies (server-side search + pagination). page 1
   *  replaces the list; later pages append. */
  async loadPage(page: number): Promise<void> {
    if (this.loading()) return;
    this.loading.set(true);
    try {
      const res = await this.api.listTaxonomiesPage({
        taxonomyType: this.mode(),
        search:       this.draft().trim() || undefined,
        page,
        limit:        this.LIMIT,
      });
      this.all.update(prev => page === 1 ? res.list : [...prev, ...res.list]);
      this.page.set(page);
      this.hasMore.set(page < res.pageCount);
    } catch {
      this.hasMore.set(false);
    } finally {
      this.loading.set(false);
    }
  }

  loadMore(): void {
    if (this.loading() || !this.hasMore()) return;
    void this.loadPage(this.page() + 1);
  }

  /** Open + ensure the first page is present when the picker is focused. */
  onFocus(): void {
    this.open.set(true);
    if (this.all().length === 0) void this.loadPage(1);
  }

  /** Debounced server-side search — resets to page 1. */
  onDraftChange(_: string): void {
    this.open.set(true);
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => void this.loadPage(1), 300);
  }

  pick(t: BlogTaxonomy): void {
    this.add.emit(t);
    this.draft.set('');
    this.open.set(false);
  }

  onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') { this.open.set(false); return; }
    if (this.mode() === 'tag' && (e.key === 'Enter' || e.key === ',')) {
      e.preventDefault();
      this.addFromDraft();
    }
  }

  async addFromDraft(): Promise<void> {
    const name = this.draft().trim().replace(/,$/, '');
    if (!name) return;
    // Match against what the (search-filtered) page has loaded.
    const existing = this.all().find(t => this.nameOf(t).toLowerCase() === name.toLowerCase());
    if (existing) {
      this.add.emit(existing);
    } else {
      this.createTag.emit(name);
    }
    this.draft.set('');
    this.open.set(false);
  }

  // ── Create with AI ─────────────────────────────────────────────────
  aiOpen        = signal(false);
  aiLoading     = signal(false);
  aiError       = signal<string>('');
  aiSuggestions = signal<{ name: string; checked: boolean }[]>([]);

  aiAvailable = computed(() => !!this.aiProvider?.available?.());
  anyChecked  = computed(() => this.aiSuggestions().some(s => s.checked));

  toggleAi(): void {
    const next = !this.aiOpen();
    this.aiOpen.set(next);
    if (next && !this.aiSuggestions().length && !this.aiLoading()) this.runAi();
  }

  toggleSuggestion(i: number): void {
    this.aiSuggestions.update(list => list.map((s, idx) => idx === i ? { ...s, checked: !s.checked } : s));
  }

  /** Ask the AI for category/tag suggestions based on the post content. */
  runAi(): void {
    if (!this.aiProvider) return;
    this.aiLoading.set(true);
    this.aiError.set('');
    this.aiSuggestions.set([]);
    const kind = this.mode() === 'category' ? 'category' : 'tag';
    const content = (this.aiContent() || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 6000);
    const prompt =
      `Suggest 6 concise blog ${kind} names for the post below. ` +
      `Each should be 1-3 words, Title Case, broad enough to group related posts. ` +
      `Return ONLY the names, one per line, with no numbering, bullets, or extra text.`;
    let last = '';
    this.aiProvider.generate({ task: 'custom', prompt, content })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (full) => { last = full; },
        error: (err) => { this.aiLoading.set(false); this.aiError.set(err?.message || 'AI request failed.'); },
        complete: () => { this.aiLoading.set(false); this.aiSuggestions.set(this.parseSuggestions(last)); },
      });
  }

  /** Split the streamed text into a clean, deduped list of names. */
  private parseSuggestions(text: string): { name: string; checked: boolean }[] {
    const seen = new Set<string>();
    return text.split(/\r?\n/)
      .map(l => l.replace(/^[\s\-*•\d.)\]]+/, '').replace(/^["']|["']$/g, '').trim())
      .filter(l => l.length > 0 && l.length <= 40)
      .filter(l => { const k = l.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
      .slice(0, 8)
      .map(name => ({ name, checked: false }));
  }

  /** Add every checked suggestion: reuse an existing taxonomy by name,
   *  otherwise ask the parent to create it. */
  async addAiSelected(): Promise<void> {
    const picks = this.aiSuggestions().filter(s => s.checked).map(s => s.name);
    if (!picks.length) return;
    for (const name of picks) {
      const existing = this.all().find(t => this.nameOf(t).toLowerCase() === name.toLowerCase());
      if (existing) { this.add.emit(existing); continue; }
      if (this.mode() === 'tag') this.createTag.emit(name);
      else this.createCategory.emit(name);
    }
    this.aiOpen.set(false);
    this.aiSuggestions.set([]);
  }
}
