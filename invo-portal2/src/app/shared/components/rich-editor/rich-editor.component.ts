import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  ViewChild,
  computed,
  effect,
  forwardRef,
  inject,
  input,
  output,
  signal,
  WritableSignal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ControlValueAccessor, FormsModule, NG_VALUE_ACCESSOR } from '@angular/forms';
import { ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import { RichTooltipDirective } from './directives/rich-tooltip.directive';
import { RichNumSliderComponent } from './rich-num-slider/rich-num-slider.component';
import { RichLinkPanelComponent, RichLinkValue } from './rich-link-panel/rich-link-panel.component';
import {
  RichGalleryPanelComponent, GalleryConfig, GalleryImage, GalleryLayout,
  DEFAULT_GALLERY_CONFIG,
} from './rich-gallery-panel/rich-gallery-panel.component';
import { ModalService } from '../../modal/services/modal.service';
import { BannerPresetPickerComponent, BannerPresetPickerData } from './banner-preset-picker/banner-preset-picker.component';
import { SearchDropdownComponent } from '@shared/components/dropdown/search-dropdown.component';
import { ColorsPanelComponent } from '@shared/components/colors-panel/colors-panel.component';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { RichAiPanelComponent } from './rich-ai-panel/rich-ai-panel.component';
import { AiRequest, RICH_EDITOR_AI_PROVIDER } from './utils/rich-editor-ai';
import { Subscription } from 'rxjs';

/**
 * Block-format options surfaced in the "Paragraph" dropdown.
 * Mapped 1:1 onto `formatBlock` execCommand values.
 */
interface BlockOption { tag: 'P' | 'H1' | 'H2' | 'H3' | 'H4' | 'H5' | 'H6' | 'BLOCKQUOTE' | 'PRE'; label: string; cls: string; }

/** Table border configurations applied across a cell selection. */
type TableBorderMode = 'all' | 'outer' | 'inner' | 'top' | 'bottom' | 'left' | 'right' | 'horizontal' | 'vertical' | 'none';

/**
 * Alignment options in the toolbar's align dropdown — each maps to
 * one of `justifyLeft|Center|Right|Full` execCommands.
 */
interface AlignOption { value: 'left' | 'center' | 'right' | 'justify'; cmd: string; iconPath: string; label: string; }

const BLOCKS: readonly BlockOption[] = [
  { tag: 'P',          label: 'Paragraph',  cls: 're-block-p'   },
  { tag: 'H1',         label: 'Heading 1',  cls: 're-block-h1'  },
  { tag: 'H2',         label: 'Heading 2',  cls: 're-block-h2'  },
  { tag: 'H3',         label: 'Heading 3',  cls: 're-block-h3'  },
  { tag: 'H4',         label: 'Heading 4',  cls: 're-block-h4'  },
  { tag: 'H5',         label: 'Heading 5',  cls: 're-block-h5'  },
  { tag: 'H6',         label: 'Heading 6',  cls: 're-block-h6'  },
  { tag: 'BLOCKQUOTE', label: 'Quote',      cls: 're-block-q'   },
  { tag: 'PRE',        label: 'Code block', cls: 're-block-pre' },
];

const SIZES: readonly string[] = ['10','12','14','16','18','20','24','28','32','40','48'];
const LINE_HEIGHTS: readonly string[] = ['1.0','1.15','1.25','1.5','1.75','2.0'];

const PALETTE: readonly string[] = [
  '#000000','#1e293b','#475569','#94a3b8','#cbd5e1','#ffffff',
  '#dc2626','#ea580c','#d97706','#ca8a04','#65a30d','#16a34a',
  '#0d9488','#0284c7','#2563eb','#7c3aed','#c026d3','#db2777',
];

const HIGHLIGHTS: readonly string[] = [
  'transparent','#fde68a','#fca5a5','#fdba74','#fcd34d','#bef264',
  '#86efac','#67e8f9','#93c5fd','#c4b5fd','#f9a8d4','#fda4af',
];

const ALIGNS: readonly AlignOption[] = [
  { value: 'left',    cmd: 'justifyLeft',   label: 'Left',    iconPath: 'M3 6h18M3 12h12M3 18h18' },
  { value: 'center',  cmd: 'justifyCenter', label: 'Center',  iconPath: 'M3 6h18M6 12h12M3 18h18' },
  { value: 'right',   cmd: 'justifyRight',  label: 'Right',   iconPath: 'M3 6h18M9 12h12M3 18h18' },
  { value: 'justify', cmd: 'justifyFull',   label: 'Justify', iconPath: 'M3 6h18M3 12h18M3 18h18' },
];

type MenuKey = 'block' | 'size' | 'color' | 'highlight' | 'align' | 'lineheight' | 'info' | null;
type ResizeDir = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';

/**
 * Tiny built-in WYSIWYG editor — zero third-party dependencies.
 *
 * Relies on `document.execCommand` to apply formatting to the
 * selection inside a single `contenteditable` root and reads the
 * resulting innerHTML back out as the model value. Implements
 * `ControlValueAccessor` so it plugs into reactive forms,
 * template-driven forms, and the `[(value)]` signal shorthand.
 *
 * Toolbar (left → right): Paragraph picker · Font-size picker ·
 * Bold / Italic / Underline · Text colour · Highlight · Link /
 * Quote / Code · Bullet / Numbered list · Alignment · Line height ·
 * Indent / Outdent · Info · HTML toggle.
 *
 * Intentionally small — if you need image uploads, tables, or a
 * block-level structured model, reach for a proper editor
 * (ProseMirror / Lexical / TipTap). This one handles ~95% of
 * product-description-sized text and strips rich HTML on paste so
 * editors don't smuggle in attacker-supplied styles.
 */
@Component({
  selector: 'app-rich-editor',
  standalone: true,
  imports: [CommonModule, FormsModule, OverlayModule, TranslateModule, RichTooltipDirective, RichNumSliderComponent, RichLinkPanelComponent, RichGalleryPanelComponent, SearchDropdownComponent, ColorsPanelComponent, RichAiPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => RichEditorComponent),
      multi: true,
    },
  ],
  templateUrl: './rich-editor.component.html',
  styleUrl: './rich-editor.component.scss',
})
export class RichEditorComponent implements ControlValueAccessor, AfterViewInit, OnDestroy {
  private cdr  = inject(ChangeDetectorRef);
  private elRef = inject(ElementRef<HTMLElement>);
  private translate = inject(TranslateService);
  private sanitizer = inject(DomSanitizer);

  /** Optional placeholder shown when the editor is empty. */
  placeholder = input<string>('');
  /** Hint shown on the focused empty line (next to the "+"). */
  linePlaceholder = input<string>('Start writing or type / for plugins');
  /** Insertable elements for the "/" slash menu. Each item's `label` is
   *  run through `| translate`; `icon` is raw SVG markup. When empty the
   *  slash menu is disabled. Supplied by the host (e.g. the blog
   *  composer flattens its add-tool groups). */
  slashCommands = input<{ key: string; label: string; icon: string }[]>([]);
  /** Minimum editor height. Defaults to 220px — override per usage. */
  height      = input<string>('220px');
  /** When true, pasted URLs on their own line are converted to embed cards
   *  (YouTube/Vimeo iframe; generic link card otherwise). */
  embedOnPaste = input<boolean>(false);
  /** "Bare" mode — drops the editor's border/background so it blends
   *  into a larger canvas (composer-style composer). The toolbar still
   *  pins to the top; the surface fills the rest. */
  bare = input<boolean>(false);
  /** When true, an "Add plugin" floating button appears to the left
   *  of empty paragraphs while the caret is on that line. Click
   *  emits `addClick` — the composer wires this to opening the Add
   *  panel, matching the the rich editor UX. */
  addButton = input<boolean>(false);

  // ─── "Link to" target lists (host-provided) ─────────────────────────
  // TODO(link-targets): these three kinds are scaffolded but their data
  // sources don't exist in the app yet. The Link panel already shows
  // the picker UI; when the host gains real pages / blog posts /
  // dynamic-page collections, bind them via these inputs and the panel
  // will render a selectable list instead of the "not available" note.
  //   - Each item: { id: string; label: string; url: string }
  //   - `url` is what gets written to the button's href on select.
  //   - Leaving an input empty keeps the current "wire the host" note.
  // The selection plumbing (saveCellButtonLink / editCellButtonLink +
  // data-link-kind round-trip) already handles arbitrary hrefs, so no
  // extra wiring is needed once the lists are passed in.
  /** TODO(link-targets): site pages for the "Page" link kind. */
  linkPages        = input<Array<{ id: string; label: string; url: string }>>([]);
  /** TODO(link-targets): blog posts for the "Blog post" link kind. */
  linkBlogPosts    = input<Array<{ id: string; label: string; url: string }>>([]);
  /** TODO(link-targets): dynamic-page items for the "Dynamic page" kind. */
  linkDynamicItems = input<Array<{ id: string; label: string; url: string }>>([]);
  /** When true, the Content AI button is rendered at the start of the
   *  toolbar — but it only actually appears if an AI provider is also
   *  injected (see aiProvider). Clicking it opens the built-in AI panel. */
  showContentAi  = input<boolean>(false);
  /** Legacy: still emitted on AI-button click for any host that wants to
   *  handle AI itself. Built-in panel is preferred when a provider exists. */
  contentAiClick = output<void>();

  // ─── Content AI ─────────────────────────────────────────────────────
  /** Optional — supplied by the host (e.g. blog composer) via
   *  RICH_EDITOR_AI_PROVIDER. AI is only available where it's injected. */
  private readonly aiProvider = inject(RICH_EDITOR_AI_PROVIDER, { optional: true });
  /** True when AI features can run (a provider was injected). */
  get aiAvailable(): boolean { return !!this.aiProvider; }
  /** True when the button is actually usable — provider present AND, if
   *  the provider reports readiness, it says Content AI is configured.
   *  When the provider omits `available`, the button stays enabled. */
  get aiReady(): boolean {
    if (!this.aiProvider) return false;
    return this.aiProvider.available ? this.aiProvider.available() : true;
  }
  aiPanelOpen     = signal(false);
  aiPanelPos      = signal<{ top: number; left: number } | null>(null);
  aiPanelOffset   = signal<{ x: number; y: number }>({ x: 0, y: 0 });
  aiStreaming     = signal('');
  aiBusy          = signal(false);
  aiError         = signal<string | null>(null);
  aiHasSelection  = signal(false);
  /** Saved selection range to insert/replace into once the user accepts. */
  private aiRange: Range | null = null;
  private aiSelectedText = '';
  private aiSub: Subscription | null = null;

  /** Open the Content AI panel — capture the current selection (so we can
   *  insert / replace once the user accepts) and anchor the panel under
   *  the toolbar's ✨ button. Emits the legacy contentAiClick too. */
  openAiPanel(): void {
    this.contentAiClick.emit();
    if (!this.aiAvailable) return;
    if (this.aiPanelOpen()) { this.closeAiPanel(); return; }

    // Capture the live selection range + text (only if it's inside the editor).
    const editable = this.editable?.nativeElement;
    const sel = window.getSelection();
    this.aiRange = null;
    this.aiSelectedText = '';
    if (editable && sel && sel.rangeCount > 0) {
      const r = sel.getRangeAt(0);
      if (editable.contains(r.commonAncestorContainer)) {
        this.aiRange = r.cloneRange();
        this.aiSelectedText = r.toString().trim();
      }
    }
    this.aiHasSelection.set(!!this.aiSelectedText);
    this.aiStreaming.set('');
    this.aiError.set(null);
    this.aiBusy.set(false);
    this.aiPanelOffset.set({ x: 0, y: 0 });

    // Anchor under the ✨ button; clamp into the viewport.
    const host = this.elRef.nativeElement as HTMLElement;
    const btn = host.querySelector('.re__btn--ai') as HTMLElement | null;
    const PANEL_W = 320;
    if (btn) {
      const r = btn.getBoundingClientRect();
      const left = Math.max(12, Math.min(r.left, window.innerWidth - PANEL_W - 12));
      this.aiPanelPos.set({ top: r.bottom + 6, left });
    } else {
      this.aiPanelPos.set({ top: 90, left: 90 });
    }
    this.aiPanelOpen.set(true);
  }

  closeAiPanel(): void {
    this.stopAi();
    this.aiPanelOpen.set(false);
    this.aiStreaming.set('');
    this.aiError.set(null);
    this.aiRange = null;
    this.aiSelectedText = '';
  }

  /** Run a request through the injected provider and stream the result
   *  into the panel preview. */
  runAi(req: AiRequest): void {
    if (!this.aiProvider) return;
    this.aiSub?.unsubscribe();
    // Preset tasks act on the selection if present, otherwise the whole post.
    const editable = this.editable?.nativeElement;
    const content = this.aiSelectedText || (editable?.innerText ?? '').trim();
    const full: AiRequest = { task: req.task, prompt: req.prompt, content };
    this.aiStreaming.set('');
    this.aiError.set(null);
    this.aiBusy.set(true);
    this.aiSub = this.aiProvider.generate(full).subscribe({
      next: (text) => this.aiStreaming.set(text),
      error: (err) => {
        this.aiBusy.set(false);
        this.aiError.set(err?.message || 'AI request failed. Please try again.');
      },
      complete: () => this.aiBusy.set(false),
    });
  }

  /** Abort the in-flight request, keeping whatever text streamed so far. */
  stopAi(): void {
    this.aiSub?.unsubscribe();
    this.aiSub = null;
    this.aiBusy.set(false);
  }

  /** Clear the preview and go back to the action menu. */
  discardAi(): void {
    this.stopAi();
    this.aiStreaming.set('');
    this.aiError.set(null);
  }

  /** Apply the generated text — insert at the cursor or replace the
   *  original selection — then close the panel and emit the change. */
  acceptAi(mode: 'insert' | 'replace'): void {
    const text = this.aiStreaming().trim();
    const editable = this.editable?.nativeElement;
    if (!text || !editable) { this.closeAiPanel(); return; }

    editable.focus();
    const sel = window.getSelection();
    if (sel && this.aiRange) {
      sel.removeAllRanges();
      const range = this.aiRange.cloneRange();
      // Insert collapses to the end of the original selection; replace
      // overwrites the selected text.
      if (mode === 'insert') range.collapse(false);
      sel.addRange(range);
    }
    // execCommand keeps this in the editor's existing undo stack and lets
    // contenteditable build the block markup (paragraphs / line breaks).
    document.execCommand('insertText', false, text);
    this.normalizeBlockNesting();
    this.emit();
    this.refreshState();
    this.closeAiPanel();
  }
  /** Fullscreen toggle — pins the editor at `position: fixed; inset: 0;
   *  z-index: 9999` so it covers the whole viewport. Toggled by the
   *  expand-corners button at the top-right of the editor host. */
  isFullscreen = signal<boolean>(false);
  toggleFullscreen(): void { this.isFullscreen.update(v => !v); }
  /** When true, render a built-in title <textarea> above the editable
   *  surface (sits inside `.re-editor-column` above `.re-editor-content`).
   *  Off by default — consumers that already provide their own title
   *  field (e.g. post-composer) leave this off. */
  showTitle      = input<boolean>(false);
  /** Maximum length for the built-in title. Hard-clamped via maxlength
   *  on the textarea. */
  titleMaxLength = input<number>(200);
  /** Two-way bind for the built-in title value. Use [(title)] or
   *  (titleChange) — keeps the field controlled while the textarea
   *  auto-grows. */
  title          = input<string>('');
  titleChange    = output<string>();
  /** Internal mirror of the title input so we can auto-grow the
   *  textarea + show the character counter without forcing the caller
   *  to wire two-way binding. Seeded from the input via effect(). */
  titleValue     = signal<string>('');
  titleFocused   = signal<boolean>(false);
  /** Lets the parent observe blur/commit events (on top of CVA onChange). */
  changed = output<string>();
  /** Fired when the floating "+" button (see `addButton` input) is
   *  clicked. The caller is expected to open whatever insert UI it
   *  owns — typically an Add panel listing image / video / divider
   *  / table / etc. */
  addClick = output<void>();
  /** Fired when the user picks an item from the "/" slash menu. Emits
   *  the command `key`; the host inserts the element (same handler the
   *  Add panel uses). The editor has already removed the typed "/query"
   *  and left the caret on the now-empty line. */
  slashSelect = output<string>();
  /** Fired when the user clicks the "Replace" action on a selected
   *  embed block (video iframe / hosted video). The caller is
   *  responsible for opening its own picker / modal and calling
   *  back into `replaceSelectedFigure(html)` with the new HTML. */
  blockReplace = output<HTMLElement>();
  /** Fired when the user clicks the "+" image-fill placeholder in the
   *  Banner / Layout-section panel. The caller is expected to open
   *  its own media picker and call back into `setBannerBgImage(url)`. */
  bgImageClick = output<void>();
  /** Emitted when the user clicks the empty/replace tile inside the
   *  Column-background Image picker. Parent opens its media-library
   *  modal and pipes the picked URL back via `setColBgImage()`. */
  colBgImageClick = output<void>();
  /** Poll background image — host opens its media library and pipes the
   *  chosen URL back via `setPollBgImageUrl()`. */
  pollBgImageClick = output<void>();
  /** Product card — host opens its product picker and pipes the chosen
   *  product back via `setProductCard()`. Emitted both for the initial
   *  insert and the toolbar "Change product" action. */
  productPickClick = output<void>();
  /** Fires when the user clicks an "Add image" placeholder inside a
   *  cell. Hosts can hook this to launch their own media library and
   *  then call `replaceCellImagePlaceholder(el, url)`. If nothing
   *  detaches the placeholder, the editor falls back to a native
   *  file picker. */
  cellImageClick  = output<HTMLElement>();

  disabled = signal(false);

  /** `'wysiwyg'` (default) shows the visual editor; `'html'` shows a raw textarea. */
  mode = signal<'wysiwyg' | 'html'>('wysiwyg');
  /** Mirror of the current HTML shown in the source textarea while in html mode. */
  htmlSource = signal<string>('');

  /** Which toolbar dropdown is open. Click-outside closes it. */
  openMenu = signal<MenuKey>(null);

  /** Current block tag at the caret — drives the "Paragraph" picker label. */
  currentBlock = signal<BlockOption['tag']>('P');
  /** Current font size (px) at the caret — drives the size-picker label. */
  currentSize  = signal<string>('14');
  /** Current alignment at the caret — drives the align dropdown icon. */
  currentAlign = signal<AlignOption['value']>('left');
  /** Last applied colours — shown as the swatch under the toolbar buttons. */
  lastColor     = signal<string>('#1e293b');
  lastHighlight = signal<string>('#fde68a');

  /** Live `queryCommandState` snapshot — keeps the active-button styling
   *  in sync with the caret as the user types or selects. */
  state = signal<{ bold: boolean; italic: boolean; underline: boolean; ul: boolean; ol: boolean }>({
    bold: false, italic: false, underline: false, ul: false, ol: false,
  });

  // Static config exposed to the template.
  readonly blocks      = BLOCKS;
  readonly sizes       = SIZES;
  readonly palette     = PALETTE;
  readonly highlights  = HIGHLIGHTS;
  readonly aligns      = ALIGNS;
  readonly lineHeights = LINE_HEIGHTS;

  /** CDK overlay positioning for every dropdown — anchor below the
   *  trigger by default, flip above when there's no room. Same
   *  config for all menus so the visual rhythm stays consistent. */
  readonly overlayPositions: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top',    offsetY: 4 },
    { originX: 'end',   originY: 'bottom', overlayX: 'end',   overlayY: 'top',    offsetY: 4 },
    { originX: 'start', originY: 'top',    overlayX: 'start', overlayY: 'bottom', offsetY: -4 },
    { originX: 'end',   originY: 'top',    overlayX: 'end',   overlayY: 'bottom', offsetY: -4 },
  ];

  @ViewChild('editable', { static: true }) editable!: ElementRef<HTMLDivElement>;
  /** Re-packs justified galleries when the surface width changes (panels
   *  open/close), which `window:resize` doesn't catch. */
  private galleryResizeObserver?: ResizeObserver;

  // ControlValueAccessor plumbing
  private onChange: (v: string) => void = () => {};
  private onTouched: () => void = () => {};
  private pendingValue = '';
  private viewReady = false;

  constructor() {
    // Mirror the [title] input into the internal titleValue signal so
    // the textarea (which binds to titleValue for auto-grow + counter)
    // stays in sync with the caller's bound value without forcing
    // two-way wiring at every consumer.
    effect(() => { this.titleValue.set(this.title() ?? ''); });
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    // Force <p> blocks on Enter so line breaks behave consistently
    // across browsers. Without this, Chromium uses <div> and Firefox
    // uses <br>, and on empty content Enter often does nothing at all.
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* legacy API */ }
    // CSS-style commands so `fontSize` etc. produce inline styles
    // instead of legacy `<font>` tags.
    try { document.execCommand('styleWithCSS', false, 'true'); } catch { /* legacy API */ }
    this.setHtml(this.pendingValue);
    this.refreshState();

    // Re-pack width-dependent galleries when the editing surface width
    // changes (side panels open/close) — `window:resize` misses these.
    const el = this.editable?.nativeElement;
    if (el && typeof ResizeObserver !== 'undefined') {
      let lastW = el.clientWidth;
      this.galleryResizeObserver = new ResizeObserver(() => {
        const w = el.clientWidth;
        if (w === lastW) return;
        lastW = w;
        this.layoutAllMasonry();
      });
      this.galleryResizeObserver.observe(el);
    }

    // Keep the selected figure's toolbar clamped in view as the page scrolls.
    window.addEventListener('scroll', this.onWindowScrollForToolbar, { capture: true, passive: true });
  }

  ngOnDestroy(): void {
    // Abort any in-flight AI request; other listeners are template-bound.
    this.aiSub?.unsubscribe();
    this.galleryResizeObserver?.disconnect();
    window.removeEventListener('scroll', this.onWindowScrollForToolbar, { capture: true } as EventListenerOptions);
  }

  // ─── CVA ────────────────────────────────────────────────────────────────
  writeValue(value: unknown): void {
    const html = typeof value === 'string' ? value : '';
    this.pendingValue = html;
    this.htmlSource.set(html);
    if (this.viewReady) this.setHtml(html);
  }
  registerOnChange(fn: (v: string) => void): void { this.onChange = fn; }
  registerOnTouched(fn: () => void): void { this.onTouched = fn; }
  setDisabledState(isDisabled: boolean): void { this.disabled.set(isDisabled); }

  // ─── Selection / caret tracking ─────────────────────────────────────────
  /** Refresh `state()` / `currentBlock()` / `currentSize()` /
   *  `currentAlign()` so the toolbar reflects the caret. Called on
   *  selection-affecting input events. */
  private refreshState(): void {
    if (this.mode() !== 'wysiwyg') return;
    try {
      this.state.set({
        bold:      document.queryCommandState('bold'),
        italic:    document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        ul:        document.queryCommandState('insertUnorderedList'),
        ol:        document.queryCommandState('insertOrderedList'),
      });
    } catch { /* execCommand state may throw on detached selection */ }

    // Block tag — walk up to the first block-level ancestor inside
    // the editable root.
    const block = this.currentBlockTag();
    if (block) this.currentBlock.set(block);

    // Font size — read computed style of the anchor node's element.
    const size = this.currentFontSize();
    if (size) this.currentSize.set(size);

    // Alignment — text-align of the nearest block.
    const align = this.currentAlignValue();
    if (align) this.currentAlign.set(align);

    this.cdr.markForCheck();
  }

  onSelectionMaybeChanged(): void {
    this.refreshState();
    // Keep a real line after a trailing table so focusing below it lands
    // on a proper block (placeholder + slash work there).
    this.ensureTrailingBlock();
    this.refreshAddBtn();
    this.updateSlashMenu();
  }

  /** Position + visibility for the floating "+" button. Recomputed
   *  on every selection / input event when `addButton` is enabled. */
  addBtn = signal<{ show: boolean; top: number; left: number; lineLeft: number }>(
    { show: false, top: 0, left: 0, lineLeft: 0 },
  );

  /** Wix-style "insert line": shown on hover near a boundary next to a
   *  non-editable block, where you otherwise can't click to add a line.
   *  `before` is the child index to insert the new paragraph before. */
  insertGap = signal<{ top: number; left: number; width: number; before: number } | null>(null);

  /** Is an element a non-editable block widget (gallery, accordion,
   *  banner, poll, product, embed, table, image figure…)? */
  private isBlockObject(el: Element | null | undefined): boolean {
    return !!el && el.nodeType === 1 &&
      ((el as HTMLElement).getAttribute('contenteditable') === 'false'
        || el.tagName === 'TABLE' || el.tagName === 'FIGURE');
  }

  /** Surface-relative position of the nearest insertable gap to the
   *  cursor (between/around block widgets), or null. */
  private updateInsertGap(ev: MouseEvent): void {
    const editable = this.editable?.nativeElement;
    const wrap = editable?.parentElement;
    if (!editable || !wrap) { this.insertGap.set(null); return; }
    const blocks = Array.from(editable.children) as HTMLElement[];
    if (!blocks.length) { this.insertGap.set(null); return; }

    const wrapRect = wrap.getBoundingClientRect();
    const y = ev.clientY;
    const THRESH = 18;

    // Candidate boundaries: a gap is insertable when one side is a block.
    const cands: { y: number; before: number }[] = [];
    for (let i = 0; i < blocks.length; i++) {
      if (this.isBlockObject(blocks[i]) || this.isBlockObject(blocks[i - 1])) {
        cands.push({ y: blocks[i].getBoundingClientRect().top, before: i });
      }
    }
    const last = blocks[blocks.length - 1];
    if (this.isBlockObject(last)) cands.push({ y: last.getBoundingClientRect().bottom, before: blocks.length });

    let best: { y: number; before: number } | null = null;
    let bestDist = THRESH + 1;
    for (const c of cands) {
      const d = Math.abs(y - c.y);
      if (d <= THRESH && d < bestDist) { best = c; bestDist = d; }
    }

    if (best) {
      const r0 = blocks[0].getBoundingClientRect();
      this.insertGap.set({
        top: best.y - wrapRect.top,
        left: r0.left - wrapRect.left,
        width: r0.width,
        before: best.before,
      });
    } else {
      this.insertGap.set(null);
    }
  }

  /** Click the insert line → drop an empty paragraph at that gap, focus
   *  it, and surface the "+" so the user can type or add a plugin. */
  onInsertGapClick(ev: MouseEvent, before: number): void {
    ev.preventDefault();
    const editable = this.editable?.nativeElement;
    if (!editable) return;
    const p = document.createElement('p');
    p.appendChild(document.createElement('br'));
    editable.insertBefore(p, editable.children[before] ?? null);
    this.placeCaretAtStart(p);
    this.insertGap.set(null);
    this.onInput();
    this.onSelectionMaybeChanged();
  }

  private refreshAddBtn(): void {
    if (!this.addButton()) return;
    const editable = this.editable?.nativeElement;
    if (!editable) { this.hideAddBtn(); return; }

    // The button only shows when the caret is on an empty block —
    // mirroring the "click + to add a plugin" UX. Anything else
    // hides it so the toolbar above and the typed text below stay
    // uncluttered. Coordinates are relative to the SURFACE element
    // (its parent in the DOM), so the button can never escape into
    // the toolbar above it.
    const line = this.resolveEditLine();
    if (!line || line.text.trim() !== '') { this.hideAddBtn(); return; }

    const surfaceRect = editable.getBoundingClientRect();
    const r = line.rect;
    // Belt-and-suspenders: if the resolved line's box vertically overlaps
    // any table, don't show — covers edge cases (e.g. backspacing into a
    // table) where the caret line's rect lands on the grid.
    for (const t of Array.from(editable.querySelectorAll<HTMLElement>('table'))) {
      const tr = t.getBoundingClientRect();
      if (r.top < tr.bottom && r.bottom > tr.top) { this.hideAddBtn(); return; }
    }
    // Centre on the line. `lineLeft` is the line's left edge in surface
    // coords; the template adds the Ricos inline-start var (-36px
    // default) to position the button to the left of the line.
    const top      = r.top  - surfaceRect.top + (Math.max(r.height, 21) - 26) / 2;
    const lineLeft = r.left - surfaceRect.left;
    const left     = Math.max(2, lineLeft - 32);
    this.addBtn.set({ show: true, top, left, lineLeft });
  }

  /** Resolve the current edit line from the caret — handling three
   *  cases that all need the same line text + rect:
   *    1. a block-level element (p / h1.. / li / …),
   *    2. a bare top-level text node (an unwrapped line — common on the
   *       first line and after tables, where `nearestBlock` returns null),
   *    3. the caret sitting directly in the editable (empty line).
   *  Returns null when there's no usable line or the caret is on a table
   *  (the +/placeholder/slash menu must never render over the grid). */
  private resolveEditLine(): { text: string; rect: DOMRect; block: HTMLElement | null; bare: Text | null } | null {
    const editable = this.editable?.nativeElement;
    const sel = window.getSelection();
    if (!editable || !sel || sel.rangeCount === 0 || !editable.contains(sel.anchorNode)) return null;
    const anchor = sel.anchorNode;

    const block = this.nearestBlock(anchor, editable);
    if (block) {
      // Never surface the +/placeholder/slash on a table or an
      // expandable list — those manage their own inline placeholders.
      if (block.closest('table') || block.querySelector('table')
          || block.closest('.re-expand-group') || block.querySelector('.re-expand-group')
          || block.closest('.re-embed') || block.querySelector('.re-embed')
          || block.closest('.re-poll') || block.querySelector('.re-poll')
          || block.closest('.re-product') || block.querySelector('.re-product')) return null;
      return { text: block.textContent ?? '', rect: block.getBoundingClientRect(), block, bare: null };
    }
    if (anchor && anchor.nodeType === Node.TEXT_NODE && anchor.parentNode === editable) {
      const bare = anchor as Text;
      const rng = document.createRange();
      rng.selectNodeContents(bare);
      return { text: bare.textContent ?? '', rect: rng.getBoundingClientRect(), block: null, bare };
    }
    if (anchor === editable) {
      // Caret sits between top-level children (common right after a
      // table). Resolve the actual node at the caret offset so the hint
      // + slash query reflect the real line — NOT a blanket empty line.
      const off  = sel.getRangeAt(0).startOffset;
      const node = (editable.childNodes[off] ?? editable.childNodes[off - 1]) as Node | undefined;
      if (node) {
        if (node.nodeType === Node.TEXT_NODE && node.parentNode === editable) {
          const bare = node as Text;
          const rng = document.createRange();
          rng.selectNodeContents(bare);
          return { text: bare.textContent ?? '', rect: rng.getBoundingClientRect(), block: null, bare };
        }
        if (node.nodeType === Node.ELEMENT_NODE) {
          const el = node as HTMLElement;
          if (el.tagName === 'TABLE' || el.closest('table') || el.querySelector('table')) return null;
          return { text: el.textContent ?? '', rect: el.getBoundingClientRect(), block: el, bare: null };
        }
      }
      // Truly empty editor — synthesize a one-line rect at the content
      // top-left (a 0×0 collapsed-range rect would otherwise center the
      // hint mid-surface).
      if (editable.childNodes.length === 0) {
        const er = editable.getBoundingClientRect();
        const cs = getComputedStyle(editable);
        const padTop  = parseFloat(cs.paddingTop)  || 0;
        const padLeft = parseFloat(cs.paddingLeft) || 0;
        return { text: '', rect: new DOMRect(er.left + padLeft, er.top + padTop, 0, 21), block: null, bare: null };
      }
      return null;
    }
    return null;
  }

  private hideAddBtn(): void {
    if (this.addBtn().show) this.addBtn.set({ show: false, top: 0, left: 0, lineLeft: 0 });
  }

  /** Click handler for the floating "+". Stops the default mousedown
   *  so the editor surface keeps its caret, then bubbles up to the
   *  parent via `addClick`. */
  onAddBtn(ev: MouseEvent): void {
    ev.preventDefault();
    this.addClick.emit();
  }

  // ─── "/" slash menu ──────────────────────────────────────────────────────
  slashOpen   = signal(false);
  slashQuery  = signal('');
  slashPos    = signal<{ top: number; left: number }>({ top: 0, left: 0 });
  slashActive = signal(0);
  /** The block element holding the typed "/query" — cleared on select. */
  private slashBlock: HTMLElement | null = null;
  /** Bare text node holding the typed "/query" (unwrapped line). */
  private slashBareNode: Text | null = null;

  /** Commands filtered by the typed query (matched against the
   *  translated label or the raw key). */
  slashFiltered = computed(() => {
    const q = this.slashQuery().toLowerCase().trim();
    const items = this.slashCommands();
    if (!q) return items;
    return items.filter(i =>
      this.translate.instant(i.label).toLowerCase().includes(q) ||
      i.key.toLowerCase().includes(q),
    );
  });

  /** Render a command's raw SVG markup safely. */
  slashIcon(svg: string): SafeHtml { return this.sanitizer.bypassSecurityTrustHtml(svg || ''); }

  /** Recompute slash-menu state from the caret. Opens when the current
   *  block's text starts with "/"; closes otherwise. Called on input +
   *  selection change. */
  /** Set when the user dismisses the menu (Escape) so it doesn't pop
   *  straight back open on the next caret event while the "/" is still
   *  there — letting them type a literal "/". Cleared once the line no
   *  longer starts with "/". */
  private slashDismissed = false;

  private updateSlashMenu(): void {
    if (!this.slashCommands().length) { this.closeSlash(); return; }
    const editable = this.editable?.nativeElement;
    const line = this.resolveEditLine();
    if (!editable || !line || !line.text.startsWith('/')) {
      // Not a slash line anymore — re-arm so a future "/" opens again.
      this.slashDismissed = false;
      this.closeSlash();
      return;
    }

    const query = line.text.slice(1);
    // Any whitespace in the query (regular space OR the &nbsp; the browser
    // inserts at line end), or an Escape-dismissed line, means the user
    // wants a literal slash — hide the menu. `\s` also matches  .
    if (/\s/.test(query) || this.slashDismissed) { this.closeSlash(); return; }
    // Reset the highlighted row only when first opening or the query
    // changed — NOT on every caret event (would break arrow-key nav).
    if (!this.slashOpen() || query !== this.slashQuery()) this.slashActive.set(0);
    this.slashBlock = line.block;
    this.slashBareNode = line.bare;
    this.slashQuery.set(query);

    const surfaceRect = editable.getBoundingClientRect();
    this.slashPos.set({ top: line.rect.bottom - surfaceRect.top + 4, left: line.rect.left - surfaceRect.left });
    this.slashOpen.set(true);
  }

  closeSlash(): void {
    if (this.slashOpen()) this.slashOpen.set(false);
    this.slashBlock = null;
    this.slashBareNode = null;
  }

  /** Pick a command: remove the typed "/query", then emit the key so
   *  the host inserts the element at the now-empty line. */
  chooseSlash(cmd: { key: string }): void {
    if (this.slashBlock) {
      this.slashBlock.innerHTML = '<br>';
      this.placeCaretAtStart(this.slashBlock);
    } else if (this.slashBareNode) {
      // Unwrapped line — clear the text node and drop the caret into it.
      const bare = this.slashBareNode;
      bare.textContent = '';
      const rng = document.createRange();
      rng.setStart(bare, 0); rng.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges(); sel?.addRange(rng);
    }
    this.closeSlash();
    this.emit();
    this.slashSelect.emit(cmd.key);
  }

  /** Keyboard nav while the slash menu is open. */
  onSlashKeydown(ev: KeyboardEvent): void {
    if (!this.slashOpen()) return;
    const items = this.slashFiltered();
    switch (ev.key) {
      case 'ArrowDown': ev.preventDefault(); this.slashActive.set(Math.min(items.length - 1, this.slashActive() + 1)); break;
      case 'ArrowUp':   ev.preventDefault(); this.slashActive.set(Math.max(0, this.slashActive() - 1)); break;
      case 'Enter':     if (items.length) { ev.preventDefault(); this.chooseSlash(items[this.slashActive()]); } break;
      case 'Escape':    ev.preventDefault(); this.slashDismissed = true; this.closeSlash(); break;
    }
  }

  // ─── Banner-column selection ───────────────────────────────────────────
  /** Currently-selected banner column within a banner figure, or
   *  null. Drives the secondary "Add column / Move / Delete" toolbar
   *  that floats above the column. */
  selectedColumn = signal<HTMLElement | null>(null);
  columnToolbar  = signal<{ show: boolean; top: number; left: number }>({ show: false, top: 0, left: 0 });
  /** User-adjusted offsets for the floating toolbars — added on top
   *  of the auto-computed positions so the user can drag a toolbar
   *  out of the way when it covers content. Reset on every fresh
   *  selection so it doesn't follow into the wrong context. */
  columnToolbarOffset      = signal<{ x: number; y: number }>({ x: 0, y: 0 });
  figureToolbarOffset      = signal<{ x: number; y: number }>({ x: 0, y: 0 });
  cellElementToolbarOffset = signal<{ x: number; y: number }>({ x: 0, y: 0 });
  /** Drag offset for the button-settings panel that pops out of the
   *  cell-element toolbar's gear icon. */
  btnPanelOffset           = signal<{ x: number; y: number }>({ x: 0, y: 0 });
  /** Open/close state + drag offset for the button-LINK panel. */
  buttonLinkOpen           = signal<boolean>(false);
  btnLinkOffset            = signal<{ x: number; y: number }>({ x: 0, y: 0 });
  /** Sponsored rel toggle (in addition to the existing nofollow /
   *  noreferrer / new-tab signals that the main toolbar already uses). */
  linkSponsored            = signal<boolean>(false);
  /** "Link to" kind — selects which target picker the panel shows.
   *  - web:     plain URL input (default).
   *  - section: list of headings inside the editable surface.
   *  - page / blog / dynamic: stub picker; the host can populate
   *    via the (linkTargetsRequest) output. */
  linkKind                 = signal<'web' | 'section' | 'page' | 'blog' | 'dynamic'>('web');
  /** Headings found in the editable surface when the user opens the
   *  Section kind — refreshed each time the panel opens or kind
   *  changes. Used as the "Select a section to link to" options. */
  linkSections             = signal<Array<{ id: string; label: string; tag: string }>>([]);

  /** Generic drag handler for a floating toolbar. The toolbar's
   *  base position is signal-driven (auto-tracking the selected
   *  element); this drag adds a user offset that the template adds
   *  on top of the base. The `which` arg picks which offset signal
   *  to mutate. */
  startToolbarDrag(ev: MouseEvent, which: 'column' | 'figure' | 'cellElement' | 'btnPanel' | 'btnLink' | 'gallery' | 'ai' | 'divider' | 'table'): void {
    ev.preventDefault();
    ev.stopPropagation();
    const target = which === 'column'
      ? this.columnToolbarOffset
      : which === 'figure'
        ? this.figureToolbarOffset
        : which === 'cellElement'
          ? this.cellElementToolbarOffset
          : which === 'btnPanel'
            ? this.btnPanelOffset
            : which === 'gallery'
              ? this.galleryPanelOffset
              : which === 'ai'
                ? this.aiPanelOffset
                : which === 'divider'
                  ? this.dividerToolbarOffset
                  : which === 'table'
                    ? this.tableToolbarOffset
                    : this.btnLinkOffset;
    const startX = ev.clientX;
    const startY = ev.clientY;
    const start  = target();
    const onMove = (m: MouseEvent) => {
      target.set({ x: start.x + (m.clientX - startX), y: start.y + (m.clientY - startY) });
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
    };
    document.body.style.cursor = 'grabbing';
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }
  columnMenu     = signal<'add' | 'more' | null>(null);

  // ─── Embed-block selection ─────────────────────────────────────────────
  /** Currently-selected `figure.re-embed-figure`, or null when nothing
   *  is selected. Drives the floating selection toolbar.
   *
   *  Two shapes are recognised as "banners" today (see `isBannerEl`):
   *
   *    1. Legacy:   `<figure class="re-banner">`   — kept for content
   *                 already saved in this shape; new banners are no
   *                 longer created as figures.
   *    2. Current:  `<section class="re-banner">` — semantic landmark,
   *                 columns are real `.re-banner-col` children rather
   *                 than CSS-grid pseudo-columns inside a figure.
   *
   *  All banner data lives on the root element as `data-*` attrs (kind,
   *  colour, gradient, image, opacity, columns, gap, padding, valign,
   *  v-margin). The data shape is identical between the two — only the
   *  outer tag differs — so the read path can be polymorphic. */
  selectedFigure = signal<HTMLElement | null>(null);

  /** True if `el` is either banner shape — drop-in replacement for
   *  ad-hoc `classList.contains('re-banner')` checks scattered through
   *  the read path. Lives as a static so it's callable from places that
   *  don't have a component instance handy (e.g. parse helpers). */
  static isBannerEl(el: HTMLElement | null | undefined): boolean {
    return !!el && el.classList.contains('re-banner');
  }

  /** True only for the new `<section>`-based banner. Used by code paths
   *  that need to know whether they're operating on a structural
   *  landmark vs the legacy figure (mostly: column-children iteration,
   *  since sections hold real `.re-banner-col` children while figure
   *  banners use CSS-grid placement inside the figure). */
  static isBannerSection(el: HTMLElement | null | undefined): boolean {
    return !!el && el.tagName === 'SECTION' && el.classList.contains('re-banner');
  }
  figMenu        = signal<'size' | 'align' | 'link' | 'settings' | 'design' | 'valign' | 'more' | null>(null);

  // ─── Link popover state ───
  linkUrl       = signal<string>('');
  linkNewTab    = signal<boolean>(true);
  linkNoFollow  = signal<boolean>(false);
  linkNoReferrer = signal<boolean>(true);

  // ─── Settings popover state ───
  imageAlt          = signal<string>('');
  imageDecorative   = signal<boolean>(false);
  imageClickExpand  = signal<boolean>(false);
  imageAllowDownload = signal<boolean>(false);

  // ─── Design popover state ───
  designBorderWidth   = signal<number>(0);
  designCornerRadius  = signal<number>(0);
  designBorderColor   = signal<string>('#000000');
  designBorderOpacity = signal<number>(100);

  // ─── Banner state ───
  bannerVAlign = signal<'top' | 'middle' | 'bottom'>('middle');

  // ─── Banner Layout-section panel state ───
  bannerBgShow      = signal<boolean>(true);
  bannerBgKind      = signal<'color' | 'gradient' | 'image'>('color');
  bannerBgColor     = signal<string>('#ffffff');
  bannerBgOpacity   = signal<number>(100);
  bannerBgGradient  = signal<string>('linear-gradient(180deg, #32acc1 0%, #ffffff 100%)');

  /** Whether the floating Colors panel popover is open. */
  bgPanelOpen = signal<boolean>(false);
  /** Whichever tab the user last interacted with in the Colors panel —
   *  drives both the panel's initial tab the next time it opens and the
   *  background kind we revert to when an image is removed. */
  bgPanelMode = signal<'color' | 'gradient'>('color');

  /** Which colour-only target (column fill, column border, section
   *  overlay, design border) is currently editing in the popover. `null`
   *  closes the popover. One shared overlay handles all four — the
   *  target id routes the emitted hex to the right signal. */
  colorPanelTarget = signal<'colFill' | 'colBorder' | 'sectionOverlay' | 'designBorder' | 'colOverlay' | 'btnFill' | 'btnText' | 'btnBorder' | 'colOvFill' | 'colOvBorder' | 'tableBorder' | 'tableBg' | 'pollBg' | 'prodPrimary' | 'prodSecondary' | 'prodFill' | 'prodBorder' | null>(null);

  // ─── Per-column Design overrides ────────────────────────────────────
  /** Whether the per-column design popover is open. Anchored to the
   *  Design button on the column toolbar. Edits inline styles on the
   *  selected `.re-banner-cell` so the override applies only to that
   *  column, not the banner-wide defaults. */
  colDesignOpen = signal<boolean>(false);
  colOvFillColor    = signal<string>('#ffffff');
  colOvFillOpacity  = signal<number>(0);
  colOvBorderColor  = signal<string>('#000000');
  colOvBorderOpacity = signal<number>(100);
  colOvBorderWidth  = signal<number>(0);
  colOvCornerRadius = signal<number>(0);

  /** Hex value to show in the colour-only ColorsPanel — picks the
   *  signal that matches the active target. */
  colorPanelValue = computed<string>(() => {
    switch (this.colorPanelTarget()) {
      case 'colFill':         return this.colFillColor();
      case 'colBorder':       return this.colBorderColor();
      case 'sectionOverlay':  return this.sectionOverlayColor();
      case 'designBorder':    return this.designBorderColor();
      case 'colOverlay':      return this.colOverlayColor();
      case 'btnFill':         return this.btnFillColor();
      case 'btnText':         return this.btnTextColor();
      case 'btnBorder':       return this.btnBorderColor();
      case 'colOvFill':       return this.colOvFillColor();
      case 'colOvBorder':     return this.colOvBorderColor();
      case 'tableBorder':     return this.tableBorderColor();
      case 'tableBg':         return this.tableBgColor();
      case 'pollBg':          return this.pollBgValue();
      case 'prodPrimary':     return this.prodPrimary();
      case 'prodSecondary':   return this.prodSecondary();
      case 'prodFill':        return this.prodFill() || '#ffffff';
      case 'prodBorder':      return this.prodBorderColor();
      default:                return '#000000';
    }
  });

  /** Route the panel's emit back into whichever setter the active
   *  target wants. Defined as a method (not a closure) so the template
   *  binding is cheap. */
  onColorPanelChange(v: string): void {
    switch (this.colorPanelTarget()) {
      case 'colFill':         this.setColFillColor(v); break;
      case 'colBorder':       this.setColBorderColor(v); break;
      case 'sectionOverlay':  this.setSectionOverlayColor(v); break;
      case 'designBorder':    this.onDesignBorderColor(v); break;
      case 'colOverlay':      this.setColOverlayColor(v); break;
      case 'btnFill':         this.setBtnFillColor(v); break;
      case 'btnText':         this.setBtnTextColor(v); break;
      case 'btnBorder':       this.setBtnBorderColor(v); break;
      case 'colOvFill':       this.setColOvFillColor(v); break;
      case 'colOvBorder':     this.setColOvBorderColor(v); break;
      case 'tableBorder':     this.tableBorderColor.set(v); this.applyTblBorders(); break;
      case 'tableBg':         this.tableBgColor.set(v); this.setTblBg(v); break;
      case 'pollBg':          this.setPollBgColor(v); break;
      case 'prodPrimary':     this.setProdPrimary(v); break;
      case 'prodSecondary':   this.setProdSecondary(v); break;
      case 'prodFill':        this.setProdFill(v); break;
      case 'prodBorder':      this.setProdBorderColor(v); break;
    }
  }

  /** Value pushed into the ColorsPanel via ngModel — either the current
   *  solid colour or the gradient CSS string, picked by `bgPanelMode`. */
  bgPanelValue = computed<string>(() =>
    this.bgPanelMode() === 'gradient' ? this.bannerBgGradient() : this.bannerBgColor(),
  );

  /** What the trigger swatch chip in the panel shows — mirrors the
   *  current colour/gradient choice (NOT the image, which has its own
   *  preview tile right below). */
  bgTriggerPreview = computed<string>(() =>
    this.bgPanelMode() === 'gradient'
      ? this.bannerBgGradient()
      : this.composeRgba(this.bannerBgColor(), this.bannerBgOpacity()),
  );
  bannerBgImage     = signal<string>('');
  bannerColumns     = signal<1 | 2 | 3 | 4>(1);
  /** Ratio of the first column's width over the inner container's
   *  total width, in the range [0.15, 0.85]. 0.5 = equal-width columns.
   *  Driven by dragging the `.re-banner-col-divider` between the two
   *  cells. Persisted to `dataset['colRatio']`. */
  bannerColRatio    = signal<number>(0.5);
  bannerColGap      = signal<number>(20);
  bannerColPadX     = signal<number>(0);
  // Per-edge padding — added on top of the legacy X / Y values so the
  // panel can expose 4 individual chips (top/right/bottom/left).
  // Loaded from data-padTop/padRight/padBottom/padLeft when present;
  // otherwise seeded from padX (left + right) and padY (top + bottom).
  bannerColPadTop    = signal<number>(0);
  bannerColPadRight  = signal<number>(0);
  bannerColPadBottom = signal<number>(0);
  bannerColPadLeft   = signal<number>(0);
  bannerColPadY     = signal<number>(18);
  bannerVMargin     = signal<number>(50);
  bannerBreakpoint  = signal<number>(440);
  /** When true, the X / Y padding inputs move together (single value
   *  applied to both). Mirrors the link-button in the spacing UI. */
  bannerPadLinked      = signal<boolean>(false);
  bannerResponsiveOpen = signal<boolean>(false);
  bannerBehavior       = signal<'stacked' | 'horizontal'>('stacked');

  // ─── Column background (applied to all .re-banner-col children) ───
  colBgKind        = signal<'color' | 'image'>('color');
  /** Per-column background image URL. Empty when no image is set —
   *  the picker shows an empty "+" tile in that state. */
  colBgImage       = signal<string>('');
  /** Column image display controls — mirror of the section-background
   *  set so the per-column image gets the same opacity / overlay /
   *  scaling / position knobs. */
  colImageOpacity   = signal<number>(100);
  colOverlayColor   = signal<string>('#000000');
  colOverlayOpacity = signal<number>(0);
  colImageScaling   = signal<'cover' | 'contain' | 'fill' | 'tile'>('cover');
  colImagePosition  = signal<string>('5');
  colFillColor     = signal<string>('#ffffff');
  colFillOpacity   = signal<number>(0);
  colBorderColor   = signal<string>('#000000');
  colBorderOpacity = signal<number>(0);
  colBorderWidth   = signal<number>(0);
  colCornerRadius  = signal<number>(0);
  /** When true, the column stretches to fill the banner's full
   *  height — cells use the resizer's available height instead of
   *  auto-sizing to content. Toggled from the Column-design panel. */
  colFullHeight    = signal<boolean>(false);
  /** Per-cell content alignment — driven by the column toolbar.
   *  vertical maps to the cell's flex justify-content; horizontal
   *  maps to text-align. Both are read from / written to the
   *  selected cell so different columns can have different alignment. */
  cellVAlign = signal<'top' | 'middle' | 'bottom'>('top');
  cellHAlign = signal<'left' | 'center' | 'right'>('left');

  // ─── Section background image extras ───
  sectionImageOpacity = signal<number>(100);
  sectionOverlayColor = signal<string>('#000000');
  sectionOverlayOpacity = signal<number>(0);
  sectionImageScaling = signal<'cover' | 'contain' | 'fill' | 'tile'>('cover');
  sectionImagePosition = signal<string>('5'); // 1-9, where 5 is center.

  /** Items + display/compare helpers for the SearchDropdown that
   *  replaces the native <select> for Image scaling. Kept on the
   *  class (not inline in the template) so the array reference
   *  stays stable across change detection. */
  /** Options for the "Link to" picker in the cell-button Link panel.
   *  Matches the kind list: web / section / page / blog post /
   *  dynamic page. Only web + section are fully wired in-editor; the
   *  others stub out to "No options available" until the host
   *  populates them. */
  readonly linkKindOptions = [
    { id: 'web',     label: 'Web address' },
    { id: 'section', label: 'Section' },
    { id: 'page',    label: 'Page' },
    { id: 'blog',    label: 'Blog post' },
    { id: 'dynamic', label: 'Dynamic page' },
  ];
  linkKindDisplay = (v: any): string => v?.label ?? this.linkKindOptions.find(o => o.id === v)?.label ?? '';
  linkKindCompare = (a: any, b: any) => (a?.id ?? a) === (b?.id ?? b);
  linkKindToValue = (i: { id: string; label: string }) => i.id;

  /** The host-provided item list for the currently-selected link kind
   *  (page / blog / dynamic). Empty for web / section (which have their
   *  own pickers) and until the host wires the corresponding input.
   *  TODO(link-targets): see the linkPages / linkBlogPosts /
   *  linkDynamicItems inputs. */
  activeLinkTargets = computed<Array<{ id: string; label: string; url: string }>>(() => {
    switch (this.linkKind()) {
      case 'page':    return this.linkPages();
      case 'blog':    return this.linkBlogPosts();
      case 'dynamic': return this.linkDynamicItems();
      default:        return [];
    }
  });

  /** Snapshot of the current link signals as the value object the
   *  shared <app-re-link-panel> consumes. */
  linkPanelValue = computed<RichLinkValue>(() => ({
    kind: this.linkKind(),
    url: this.linkUrl(),
    newTab: this.linkNewTab(),
    noReferrer: this.linkNoReferrer(),
    noFollow: this.linkNoFollow(),
    sponsored: this.linkSponsored(),
  }));

  /** Push a value emitted by the shared link panel back into the
   *  editor's link signals so the existing save methods (which read
   *  those signals) apply it unchanged. */
  private applyLinkPanelValue(v: RichLinkValue): void {
    this.linkKind.set(v.kind);
    this.linkUrl.set(v.kind === 'web' ? RichEditorComponent.normalizeWebUrl(v.url) : v.url);
    this.linkNewTab.set(v.newTab);
    this.linkNoReferrer.set(v.noReferrer);
    this.linkNoFollow.set(v.noFollow);
    this.linkSponsored.set(v.sponsored);
  }

  /** A bare web address like `www.google.com` has no scheme, so the browser
   *  treats it as a RELATIVE path (→ /en/www.google.com). Prepend https://
   *  unless it already has a scheme / is an anchor / root- or
   *  protocol-relative / mailto / tel. */
  private static normalizeWebUrl(url: string): string {
    const u = (url || '').trim();
    if (!u) return u;
    if (/^(https?:\/\/|\/\/|mailto:|tel:|\/|#|\?)/i.test(u)) return u;
    return 'https://' + u;
  }

  /** Shared link panel Save handlers — one per consumer surface. */
  onCellButtonLinkSave(v: RichLinkValue): void {
    this.applyLinkPanelValue(v);
    this.saveCellButtonLink();
  }
  onImageLinkSave(v: RichLinkValue): void {
    this.applyLinkPanelValue(v);
    this.applyLink();
  }

  readonly imageScalingOptions = [
    { id: 'cover',   label: 'Cover'   },
    { id: 'contain', label: 'Contain' },
    { id: 'fill',    label: 'Fill'    },
    { id: 'tile',    label: 'Tile'    },
  ];
  scalingDisplay = (v: any): string => v?.label ?? this.imageScalingOptions.find(o => o.id === v)?.label ?? v ?? '';
  scalingCompare = (a: any, b: any) => (a?.id ?? a) === (b?.id ?? b);
  scalingToValue = (i: { id: string; label: string }) => i.id;

  // ─── Draggable Image panel (Settings + Design tabs) ───
  // Lives at the top-right of the surface initially; the user can
  // grab the title bar and drag it anywhere within the editor.
  // Closed state = null; opened with active tab = 'settings' | 'design'.
  figPanel    = signal<'settings' | 'design' | 'banner-design' | 'banner-layout' | null>(null);
  figPanelPos = signal<{ top: number; left: number } | null>(null);
  private dragOffset: { x: number; y: number } | null = null;

  openFigPanel(tab: 'settings' | 'design' | 'banner-design' | 'banner-layout'): void {
    // Banner figures use a completely different panel (Layout
    // section) so the toolbar's gear button routes there instead.
    if ((tab === 'settings' || tab === 'design') && this.isBannerFigure()) {
      tab = 'banner-design';
    }
    if (tab === 'settings')      this.seedSettingsState();
    else if (tab === 'design')   this.seedDesignState();
    else                          this.seedBannerState();
    this.figMenu.set(null);
    this.figPanel.set(tab);
    // Default position: snap to the right edge of the editor surface,
    // ~16px gutter from the top. The panel is `position: fixed`, so we
    // compute the initial top/left in viewport coordinates from the
    // surface's bounding rect (already viewport-relative).
    if (!this.figPanelPos()) {
      const surface = this.editable?.nativeElement;
      const PANEL_W = 300;
      if (surface) {
        const rect = surface.getBoundingClientRect();
        const left = Math.min(window.innerWidth - PANEL_W - 16, Math.max(16, rect.right - PANEL_W));
        const top  = Math.max(16, rect.top + 16);
        this.figPanelPos.set({ top, left });
      } else {
        this.figPanelPos.set({ top: 16, left: 16 });
      }
    }
  }

  closeFigPanel(): void {
    this.figPanel.set(null);
  }

  /** mousedown on the panel header — start dragging. */
  startPanelDrag(ev: MouseEvent): void {
    ev.preventDefault();
    const pos = this.figPanelPos();
    if (!pos) return;
    // Close any open slider popovers before the drag starts. The
    // sliders are anchored to a chip's bounding rect at focus time;
    // once the panel moves, that anchor goes stale and the popover
    // floats in space. Blurring the active element flips the row's
    // :focus-within off so the slider hides itself.
    const active = document.activeElement as HTMLElement | null;
    if (active && typeof active.blur === 'function' && active.closest('.re__figPanel')) {
      active.blur();
    }
    this.dragOffset = { x: ev.clientX - pos.left, y: ev.clientY - pos.top };
    document.addEventListener('mousemove', this.onPanelDrag);
    document.addEventListener('mouseup', this.onPanelDragEnd);
  }

  /** Generic header-drag for a floating panel whose position lives in a
   *  `{ top, left, … }` signal (embed Edit-HTML, expandable settings). */
  startGenericPanelDrag<T extends { top: number; left: number }>(ev: MouseEvent, sig: WritableSignal<T>): void {
    ev.preventDefault();
    const start = sig();
    const offX = ev.clientX - start.left;
    const offY = ev.clientY - start.top;
    const move = (m: MouseEvent) => sig.set({ ...sig(), left: m.clientX - offX, top: m.clientY - offY });
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  }
  private onPanelDrag = (ev: MouseEvent): void => {
    if (!this.dragOffset) return;
    // Clamp to the VIEWPORT (not the editor surface) so the panel can
    // be dragged anywhere on the page. The 20px right / 60px bottom
    // insets ensure the close button stays clickable even when the
    // user drags into the screen corners.
    const PANEL_W = 300;
    const HEADER_MIN_VISIBLE = 60;
    const left = Math.max(0, Math.min(window.innerWidth - 20, ev.clientX - this.dragOffset.x));
    const top  = Math.max(0, Math.min(window.innerHeight - HEADER_MIN_VISIBLE, ev.clientY - this.dragOffset.y));
    this.figPanelPos.set({ top, left });
    void PANEL_W;
  };
  private onPanelDragEnd = (): void => {
    this.dragOffset = null;
    document.removeEventListener('mousemove', this.onPanelDrag);
    document.removeEventListener('mouseup', this.onPanelDragEnd);
  };
  figureToolbar  = signal<{ show: boolean; top: number; left: number }>({ show: false, top: 0, left: 0 });

  /** Per-element contextual toolbar — appears above a clicked
   *  button/anchor, image, or text block INSIDE a banner cell.
   *  Different action set per element type. Cleared when the user
   *  clicks elsewhere or the banner deselects. */
  cellElementToolbar = signal<{ type: 'button' | 'image' | 'text' | null; top: number; left: number }>({ type: null, top: 0, left: 0 });
  private cellElementRef: HTMLElement | null = null;

  // ─── Divider (<hr>) selection + toolbar ─────────────────────────────
  selectedDivider      = signal<HTMLElement | null>(null);
  dividerToolbar       = signal<{ show: boolean; top: number; left: number }>({ show: false, top: 0, left: 0 });
  dividerToolbarOffset = signal<{ x: number; y: number }>({ x: 0, y: 0 });
  dividerStyleOpen     = signal(false);
  dividerSizeOpen      = signal(false);
  dividerAlignOpen     = signal(false);

  /** Current divider settings (read off the selected <hr>'s data-* attrs,
   *  with the same defaults applied at insert time). */
  dividerStyle(): string { return this.selectedDivider()?.dataset['dividerStyle'] || 'line'; }
  dividerSize():  string { return this.selectedDivider()?.dataset['dividerSize']  || 'extended'; }
  dividerAlign(): string { return this.selectedDivider()?.dataset['dividerAlign'] || 'center'; }

  /** Select an <hr> and float the divider toolbar above it (falling back
   *  to below when there's no room). Clears any figure/column/cell pick. */
  private selectDivider(hr: HTMLElement): void {
    this.clearCellElementToolbar();
    this.clearFigureSelection();
    this.clearColumnSelection();
    this.selectedDivider()?.classList.remove('is-selected');
    this.selectedDivider.set(hr);
    hr.classList.add('is-selected');
    const surface = this.editable?.nativeElement;
    if (!surface) return;
    const sr = surface.getBoundingClientRect();
    const er = hr.getBoundingClientRect();
    const toolbarH = 36;
    const aboveTop = er.top - sr.top - toolbarH - 8;
    const top = aboveTop >= 8 ? aboveTop : (er.bottom - sr.top + 8);
    this.dividerToolbar.set({ show: true, top, left: er.left - sr.left + er.width / 2 });
    this.dividerToolbarOffset.set({ x: 0, y: 0 });
    this.dividerStyleOpen.set(false);
    this.dividerSizeOpen.set(false);
    this.dividerAlignOpen.set(false);
  }

  clearDividerSelection(): void {
    const hr = this.selectedDivider();
    if (hr) { hr.classList.remove('is-selected'); this.selectedDivider.set(null); }
    if (this.dividerToolbar().show) this.dividerToolbar.set({ show: false, top: 0, left: 0 });
    this.dividerStyleOpen.set(false);
    this.dividerSizeOpen.set(false);
    this.dividerAlignOpen.set(false);
  }

  /** Open one divider dropdown at a time (toggle). */
  toggleDividerMenu(which: 'style' | 'size' | 'align'): void {
    this.dividerStyleOpen.set(which === 'style' ? !this.dividerStyleOpen() : false);
    this.dividerSizeOpen.set(which === 'size' ? !this.dividerSizeOpen() : false);
    this.dividerAlignOpen.set(which === 'align' ? !this.dividerAlignOpen() : false);
  }

  setDividerStyle(v: string): void {
    const hr = this.selectedDivider(); if (!hr) return;
    hr.dataset['dividerStyle'] = v;
    this.dividerStyleOpen.set(false);
    this.emit();
  }
  setDividerSize(v: string): void {
    const hr = this.selectedDivider(); if (!hr) return;
    hr.dataset['dividerSize'] = v;
    this.dividerSizeOpen.set(false);
    this.emit();
    // Width changed → re-anchor the toolbar to the new bounds.
    queueMicrotask(() => { const el = this.selectedDivider(); if (el) this.selectDivider(el); });
  }
  setDividerAlign(v: string): void {
    const hr = this.selectedDivider(); if (!hr) return;
    hr.dataset['dividerAlign'] = v;
    this.dividerAlignOpen.set(false);
    this.emit();
    queueMicrotask(() => { const el = this.selectedDivider(); if (el) this.selectDivider(el); });
  }
  deleteDivider(): void {
    const hr = this.selectedDivider(); if (!hr) return;
    hr.remove();
    this.clearDividerSelection();
    this.emit();
  }

  // ─── Table editing ──────────────────────────────────────────────────
  tableEl            = signal<HTMLTableElement | null>(null);
  selectedCells      = signal<HTMLTableCellElement[]>([]);
  /** Selected table's box (surface-relative) — drives the edge +-handles. */
  tableRect          = signal<{ top: number; left: number; width: number; height: number } | null>(null);
  /** Row-select tabs (left edge) — one per <tr>, surface-relative. */
  rowHandles         = signal<{ top: number; idx: number }[]>([]);
  /** Column-select tabs (top edge) — one per first-row cell, surface-relative. */
  colHandles         = signal<{ left: number; cell: HTMLTableCellElement }[]>([]);
  tableToolbar       = signal<{ show: boolean; top: number; left: number }>({ show: false, top: 0, left: 0 });
  tableToolbarOffset = signal<{ x: number; y: number }>({ x: 0, y: 0 });
  tableMenu          = signal<'bg' | 'border' | 'halign' | 'valign' | 'insert' | 'more' | null>(null);
  tableBorderColor   = signal('#d7dde3');
  tableBorderOpacity = signal(100);
  tableBorderWidth   = signal(1);
  tableBorderMode    = signal<TableBorderMode>('all');
  tableBgColor       = signal('#000000');
  readonly tableSwatches = ['', '#ffffff', '#f1f5f9', '#fde68a', '#bbf7d0', '#bfdbfe', '#fbcfe8', '#fecaca', '#1f2937'];
  readonly tableBorderModes: { id: TableBorderMode; label: string }[] = [
    { id: 'all', label: 'All' }, { id: 'outer', label: 'Outer' }, { id: 'inner', label: 'Inner' },
    { id: 'left', label: 'Left' }, { id: 'right', label: 'Right' }, { id: 'horizontal', label: 'Horizontal' },
    { id: 'vertical', label: 'Vertical' }, { id: 'top', label: 'Top' }, { id: 'bottom', label: 'Bottom' },
  ];
  private tableDragAnchor: HTMLTableCellElement | null = null;

  /** Mousedown inside a table cell starts a (possible) drag range-select.
   *  A plain click that doesn't leave the cell falls through to normal
   *  caret placement; dragging across cells selects a rectangle. */
  onSurfaceMouseDown(ev: MouseEvent): void {
    // Expandable item grip → pointer-based reorder (before table logic).
    const grip = (ev.target as HTMLElement | null)?.closest('.re-expand__drag') as HTMLElement | null;
    if (grip) { this.startExpandDrag(ev, grip); return; }
    const cell = (ev.target as HTMLElement | null)?.closest('.re-table td, .re-table th') as HTMLTableCellElement | null;
    if (!cell) return;
    const table = cell.closest('.re-table') as HTMLTableElement | null;
    if (!table) return;
    // Edge-drag resize: near the right edge → resize the column, near the
    // bottom edge → resize the row. Takes priority over cell selection.
    const EDGE = 6;
    const rect = cell.getBoundingClientRect();
    if (ev.clientX >= rect.right - EDGE) { this.startColResize(ev, cell, table); return; }
    if (ev.clientY >= rect.bottom - EDGE) { this.startRowResize(ev, cell); return; }
    this.tableDragAnchor = cell;
    let dragged = false;
    const onMove = (m: MouseEvent) => {
      const over = (m.target as HTMLElement | null)?.closest('.re-table td, .re-table th') as HTMLTableCellElement | null;
      if (!over || over === this.tableDragAnchor) return;
      dragged = true;
      m.preventDefault();
      window.getSelection()?.removeAllRanges();
      this.selectTableCells(this.cellsInRect(table, this.tableDragAnchor!, over), table);
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      if (!dragged) this.selectTableCells([cell], table);
      this.tableDragAnchor = null;
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  /** Hover hint — show a col/row-resize cursor near a table cell's
   *  right / bottom edge. */
  onSurfaceMouseMove(ev: MouseEvent): void {
    this.updateInsertGap(ev);
    const cell = (ev.target as HTMLElement | null)?.closest('.re-table td, .re-table th') as HTMLTableCellElement | null;
    if (!cell) { this.clearHoverHighlight(); return; }
    const EDGE = 6;
    const r = cell.getBoundingClientRect();
    // Near the right edge → column boundary (drag to resize the column);
    // near the bottom edge → row boundary. Mirror the resize cursor.
    const kind: 'col' | 'row' | null = ev.clientX >= r.right - EDGE ? 'col'
      : ev.clientY >= r.bottom - EDGE ? 'row' : null;
    cell.style.cursor = kind === 'col' ? 'col-resize' : kind === 'row' ? 'row-resize' : '';
    this.highlightHoverEdge(cell, kind);
  }

  /** Cells whose edge is currently bolded to show a draggable boundary. */
  private edgeHi: HTMLElement[] = [];
  private edgeKey = '';

  /** Bold ONLY the hovered boundary (a column's right edge or a row's
   *  bottom edge), full span, so it's clear that border can be dragged
   *  to resize. Transient (stripped from saved HTML); recomputed only
   *  when the hovered boundary changes. */
  private highlightHoverEdge(cell: HTMLTableCellElement, kind: 'col' | 'row' | null): void {
    const table = cell.closest('.re-table') as HTMLTableElement | null;
    if (!table || !kind) { this.clearHoverHighlight(); return; }
    const g = this.tableGrid(table);
    const info = g.info.get(cell);
    if (!info) { this.clearHoverHighlight(); return; }

    const key = kind === 'col' ? `col:${info.c + info.cs - 1}` : `row:${info.r + info.rs - 1}`;
    if (key === this.edgeKey) return;
    this.clearHoverHighlight();

    const cells: HTMLElement[] = [];
    if (kind === 'col') {
      const C = info.c + info.cs - 1;          // boundary = right edge of this column
      for (let r = 0; r < g.rows; r++) {
        const cc = g.matrix[r]?.[C];
        const i2 = cc && g.info.get(cc);
        if (cc && i2 && i2.c + i2.cs - 1 === C) cells.push(cc as HTMLElement);
      }
      cells.forEach(c => c.classList.add('re-col-edge'));
    } else {
      const R = info.r + info.rs - 1;          // boundary = bottom edge of this row
      for (let c = 0; c < g.cols; c++) {
        const cc = g.matrix[R]?.[c];
        const i2 = cc && g.info.get(cc);
        if (cc && i2 && i2.r + i2.rs - 1 === R) cells.push(cc as HTMLElement);
      }
      cells.forEach(c => c.classList.add('re-row-edge'));
    }
    this.edgeHi = cells;
    this.edgeKey = key;
  }

  private clearHoverHighlight(): void {
    if (!this.edgeHi.length) { this.edgeKey = ''; return; }
    this.edgeHi.forEach(c => c.classList.remove('re-col-edge', 're-row-edge'));
    this.edgeHi = [];
    this.edgeKey = '';
  }

  /** Drag the cell's right edge to resize its whole column (table-layout
   *  is fixed, so a width on the column's cells defines it). */
  private startColResize(ev: MouseEvent, cell: HTMLTableCellElement, table: HTMLTableElement): void {
    ev.preventDefault(); ev.stopPropagation();
    const g = this.tableGrid(table);
    const colIdx = g.info.get(cell)!.c + g.info.get(cell)!.cs - 1;
    const colCells = Array.from(g.info.entries())
      .filter(([, i]) => i.cs === 1 && i.c === colIdx).map(([el]) => el);
    const startX = ev.clientX, startW = cell.offsetWidth;
    const onMove = (m: MouseEvent) => {
      const w = Math.max(30, startW + (m.clientX - startX));
      colCells.forEach(c => c.style.width = `${w}px`);
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      this.emit(); this.refreshTableToolbar();
    };
    document.body.style.cursor = 'col-resize';
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  /** Drag the cell's bottom edge to resize its row height. */
  private startRowResize(ev: MouseEvent, cell: HTMLTableCellElement): void {
    ev.preventDefault(); ev.stopPropagation();
    const row = cell.closest('tr'); if (!row) return;
    const startY = ev.clientY, startH = row.offsetHeight;
    const onMove = (m: MouseEvent) => { row.style.height = `${Math.max(24, startH + (m.clientY - startY))}px`; };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      this.emit(); this.refreshTableToolbar();
    };
    document.body.style.cursor = 'row-resize';
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  /** Mark a set of cells selected, anchor the table toolbar above the table. */
  private selectTableCells(cells: HTMLTableCellElement[], table: HTMLTableElement): void {
    this.clearFigureSelection();
    this.clearDividerSelection();
    this.selectedCells().forEach(c => c.classList.remove('re-cell-sel'));
    cells.forEach(c => c.classList.add('re-cell-sel'));
    this.selectedCells.set(cells);
    this.tableEl.set(table);
    this.tableMenu.set(null);
    this.tableToolbarOffset.set({ x: 0, y: 0 });
    const surface = this.editable?.nativeElement;
    if (surface) {
      const sr = surface.getBoundingClientRect();
      const tr = table.getBoundingClientRect();
      const aboveTop = tr.top - sr.top - 40;
      const top = aboveTop >= 8 ? aboveTop : (tr.top - sr.top + 8);
      this.tableToolbar.set({ show: true, top, left: tr.left - sr.left + tr.width / 2 });
      this.tableRect.set({ top: tr.top - sr.top, left: tr.left - sr.left, width: tr.width, height: tr.height });
      // Header tabs — measure each row (left) and each first-row cell (top).
      this.rowHandles.set(Array.from(table.rows).map((row, idx) => {
        const rr = row.getBoundingClientRect();
        return { top: rr.top - sr.top + rr.height / 2 - 12, idx };
      }));
      const firstRow = table.rows[0];
      this.colHandles.set(firstRow ? Array.from(firstRow.cells).map(cell => {
        const cr = cell.getBoundingClientRect();
        return { left: cr.left - sr.left + cr.width / 2 - 12, cell };
      }) : []);
    }
  }

  /** Select an entire row / column via its header tab. */
  selectTableRow(idx: number): void {
    const table = this.tableEl(); const row = table?.rows[idx];
    if (!table || !row) return;
    this.selectTableCells(Array.from(row.cells), table);
  }
  selectTableColByCell(cell: HTMLTableCellElement): void {
    const table = this.tableEl(); if (!table) return;
    const g = this.tableGrid(table);
    const info = g.info.get(cell); if (!info) return;
    const set = new Set<HTMLTableCellElement>();
    for (let r = 0; r < g.rows; r++) for (let c = info.c; c < info.c + info.cs; c++) { const cc = g.matrix[r]?.[c]; if (cc) set.add(cc); }
    this.selectTableCells([...set], table);
  }

  clearTableSelection(): void {
    this.selectedCells().forEach(c => c.classList.remove('re-cell-sel'));
    this.selectedCells.set([]);
    this.tableEl.set(null);
    this.tableMenu.set(null);
    this.tableRect.set(null);
    this.rowHandles.set([]);
    this.colHandles.set([]);
    if (this.tableToolbar().show) this.tableToolbar.set({ show: false, top: 0, left: 0 });
  }

  /** Append a column at the right edge / a row at the bottom — the table's
   *  edge +-handles, independent of the current cell selection. */
  addTableColEnd(): void {
    const table = this.tableEl(); if (!table) return;
    Array.from(table.rows).forEach(tr => { const td = document.createElement('td'); td.innerHTML = '&nbsp;'; tr.appendChild(td); });
    this.emit(); this.refreshTableToolbar();
  }
  addTableRowEnd(): void {
    const table = this.tableEl(); if (!table) return;
    const cols = this.tableGrid(table).cols;
    const tr = document.createElement('tr');
    for (let c = 0; c < cols; c++) { const td = document.createElement('td'); td.innerHTML = '&nbsp;'; tr.appendChild(td); }
    (table.tBodies[0] ?? table).appendChild(tr);
    this.emit(); this.refreshTableToolbar();
  }

  toggleTableMenu(m: 'bg' | 'border' | 'halign' | 'valign' | 'insert' | 'more'): void {
    this.tableMenu.set(this.tableMenu() === m ? null : m);
  }

  private refreshTableToolbar(): void {
    const t = this.tableEl(); if (t) this.selectTableCells(this.selectedCells().filter(c => t.contains(c)), t);
  }

  /** Logical grid map — resolves rowspan/colspan so column/row ops and
   *  merges work on logical coordinates, not raw DOM cell order. */
  private tableGrid(table: HTMLTableElement): {
    matrix: (HTMLTableCellElement | null)[][];
    info: Map<HTMLTableCellElement, { r: number; c: number; rs: number; cs: number }>;
    rows: number; cols: number;
  } {
    const matrix: (HTMLTableCellElement | null)[][] = [];
    const info = new Map<HTMLTableCellElement, { r: number; c: number; rs: number; cs: number }>();
    const rowEls = Array.from(table.rows);
    rowEls.forEach((tr, r) => {
      if (!matrix[r]) matrix[r] = [];
      let c = 0;
      Array.from(tr.cells).forEach(cellEl => {
        const cell = cellEl;
        while (matrix[r][c]) c++;
        const rs = cellEl.rowSpan || 1, cs = cellEl.colSpan || 1;
        info.set(cell, { r, c, rs, cs });
        for (let dr = 0; dr < rs; dr++) {
          if (!matrix[r + dr]) matrix[r + dr] = [];
          for (let dc = 0; dc < cs; dc++) matrix[r + dr][c + dc] = cell;
        }
        c += cs;
      });
    });
    const cols = matrix.reduce((m, row) => Math.max(m, row.length), 0);
    return { matrix, info, rows: rowEls.length, cols };
  }

  private cellsInRect(table: HTMLTableElement, a: HTMLTableCellElement, b: HTMLTableCellElement): HTMLTableCellElement[] {
    const g = this.tableGrid(table);
    const ai = g.info.get(a), bi = g.info.get(b);
    if (!ai || !bi) return [a];
    const r1 = Math.min(ai.r, bi.r), r2 = Math.max(ai.r + ai.rs - 1, bi.r + bi.rs - 1);
    const c1 = Math.min(ai.c, bi.c), c2 = Math.max(ai.c + ai.cs - 1, bi.c + bi.cs - 1);
    const set = new Set<HTMLTableCellElement>();
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) { const cell = g.matrix[r]?.[c]; if (cell) set.add(cell); }
    return [...set];
  }

  // ── Cell styling (tbl* prefix avoids the banner-cell setCell* methods) ──
  /** Background fill — swatch passes a color (or '' for none); the colour
   *  picker live-updates via onColorPanelChange. */
  setTblBg(color: string): void {
    this.tableBgColor.set(color || '#000000');
    // Inline `!important` so it beats the default `th { background … !important }`
    // and the striped/header preset rules on header cells.
    this.selectedCells().forEach(c => {
      if (color) c.style.setProperty('background-color', color, 'important');
      else c.style.removeProperty('background-color');
    });
    this.emit();
  }
  setTblAlign(a: 'left' | 'center' | 'right' | 'justify'): void {
    this.selectedCells().forEach(c => c.style.textAlign = a);
    this.tableMenu.set(null);
    this.emit();
  }
  setTblVAlign(v: 'top' | 'middle' | 'bottom'): void {
    // Default rule sets `vertical-align: top !important`, so override inline.
    this.selectedCells().forEach(c => c.style.setProperty('vertical-align', v, 'important'));
    this.tableMenu.set(null);
    this.emit();
  }
  /** Dark line segments to draw for a border-mode icon (viewBox 0 0 18 18). */
  borderIconLines(mode: TableBorderMode): { x1: number; y1: number; x2: number; y2: number }[] {
    const T = { x1: 1, y1: 1, x2: 17, y2: 1 }, B = { x1: 1, y1: 17, x2: 17, y2: 17 };
    const L = { x1: 1, y1: 1, x2: 1, y2: 17 }, R = { x1: 17, y1: 1, x2: 17, y2: 17 };
    const H = { x1: 1, y1: 9, x2: 17, y2: 9 }, V = { x1: 9, y1: 1, x2: 9, y2: 17 };
    switch (mode) {
      case 'all':        return [T, B, L, R, H, V];
      case 'outer':      return [T, B, L, R];
      case 'inner':      return [H, V];
      case 'top':        return [T];
      case 'bottom':     return [B];
      case 'left':       return [L];
      case 'right':      return [R];
      case 'horizontal': return [H];
      case 'vertical':   return [V];
      default:           return [];
    }
  }

  /** Pick a border configuration; re-applied live when colour/width change. */
  setTblBorders(mode: TableBorderMode): void {
    this.tableBorderMode.set(mode);
    this.applyTblBorders();
  }
  /** Apply the current border mode/colour/width per-side across the
   *  selection rectangle (outer = boundary edges, inner = between cells…). */
  applyTblBorders(): void {
    const table = this.tableEl(); const cells = this.selectedCells();
    if (!table || !cells.length) return;
    const g = this.tableGrid(table);
    const infos = cells.map(c => g.info.get(c)!).filter(Boolean);
    const r1 = Math.min(...infos.map(i => i.r)), r2 = Math.max(...infos.map(i => i.r + i.rs - 1));
    const c1 = Math.min(...infos.map(i => i.c)), c2 = Math.max(...infos.map(i => i.c + i.cs - 1));
    const mode = this.tableBorderMode();
    const line = `${this.tableBorderWidth()}px solid ${this.composeRgba(this.tableBorderColor(), this.tableBorderOpacity())}`;
    cells.forEach(cell => {
      const i = g.info.get(cell)!;
      const isTop = i.r === r1, isBottom = i.r + i.rs - 1 === r2, isLeft = i.c === c1, isRight = i.c + i.cs - 1 === c2;
      let top = false, right = false, bottom = false, left = false;
      switch (mode) {
        case 'all':        top = right = bottom = left = true; break;
        case 'none':       break;
        case 'outer':      top = isTop; bottom = isBottom; left = isLeft; right = isRight; break;
        case 'inner':      top = !isTop; bottom = !isBottom; left = !isLeft; right = !isRight; break;
        case 'top':        top = isTop; break;
        case 'bottom':     bottom = isBottom; break;
        case 'left':       left = isLeft; break;
        case 'right':      right = isRight; break;
        case 'horizontal': top = !isTop; bottom = !isBottom; break;
        case 'vertical':   left = !isLeft; right = !isRight; break;
      }
      // The default `.re-table td/th { border: …!important }` rule would
      // otherwise override inline styles, so set these per-side borders
      // as inline `!important` — inline !important still beats a
      // stylesheet !important, letting the toolbar's width/colour/mode win.
      cell.style.setProperty('border-top',    top    ? line : 'none', 'important');
      cell.style.setProperty('border-right',  right  ? line : 'none', 'important');
      cell.style.setProperty('border-bottom', bottom ? line : 'none', 'important');
      cell.style.setProperty('border-left',   left   ? line : 'none', 'important');
    });
    this.emit();
  }

  // ── Structure ──
  insertTableRow(where: 'above' | 'below'): void {
    const table = this.tableEl(); const cells = this.selectedCells();
    if (!table || !cells.length) return;
    const g = this.tableGrid(table);
    const rsArr = cells.map(c => g.info.get(c)!).filter(Boolean);
    const r = where === 'above' ? Math.min(...rsArr.map(i => i.r)) : Math.max(...rsArr.map(i => i.r + i.rs - 1));
    const tr = document.createElement('tr');
    for (let c = 0; c < g.cols; c++) { const td = document.createElement('td'); td.innerHTML = '&nbsp;'; tr.appendChild(td); }
    const refRow = table.rows[where === 'above' ? r : r + 1];
    if (refRow) refRow.parentNode!.insertBefore(tr, refRow);
    else (table.tBodies[0] ?? table).appendChild(tr);
    this.tableMenu.set(null); this.emit(); this.refreshTableToolbar();
  }
  insertTableCol(where: 'left' | 'right'): void {
    const table = this.tableEl(); const cells = this.selectedCells();
    if (!table || !cells.length) return;
    const g = this.tableGrid(table);
    const infos = cells.map(c => g.info.get(c)!).filter(Boolean);
    const col = where === 'left' ? Math.min(...infos.map(i => i.c)) : Math.max(...infos.map(i => i.c + i.cs - 1)) + 1;
    for (let r = 0; r < g.rows; r++) {
      const occupying = g.matrix[r]?.[col];
      // A cell spanning across the insertion column just grows by one.
      if (occupying) {
        const ci = g.info.get(occupying)!;
        if (ci.c < col && ci.c + ci.cs > col) { if (ci.r === r) occupying.colSpan = ci.cs + 1; continue; }
      }
      const td = document.createElement('td'); td.innerHTML = '&nbsp;';
      const ref = (occupying && g.info.get(occupying)!.r === r) ? occupying : null;
      if (ref) ref.parentNode!.insertBefore(td, ref); else table.rows[r]?.appendChild(td);
    }
    this.tableMenu.set(null); this.emit(); this.refreshTableToolbar();
  }
  moveTableCol(dir: 'left' | 'right'): void {
    const table = this.tableEl(); const cells = this.selectedCells();
    if (!table || !cells.length) return;
    const g = this.tableGrid(table);
    const col = g.info.get(cells[0])!.c;
    const target = dir === 'left' ? col - 1 : col + 1;
    if (target < 0 || target >= g.cols) return;
    for (let r = 0; r < g.rows; r++) {
      const a = g.matrix[r]?.[col] ?? null;
      const b = g.matrix[r]?.[target] ?? null;
      if (!a || !b || a === b) continue;
      if (g.info.get(a)!.r !== r || g.info.get(b)!.r !== r) continue; // skip spanned rows
      if (dir === 'left') a.parentNode!.insertBefore(a, b); else b.parentNode!.insertBefore(b, a);
    }
    this.emit(); this.refreshTableToolbar();
  }
  deleteTableRow(): void {
    const table = this.tableEl(); const cells = this.selectedCells();
    if (!table || !cells.length) return;
    const g = this.tableGrid(table);
    const rowIdx = [...new Set(cells.map(c => g.info.get(c)!.r))].sort((x, y) => y - x);
    rowIdx.forEach(r => table.rows[r]?.remove());
    if (table.rows.length === 0) { this.deleteTable(); return; }
    this.tableMenu.set(null); this.emit(); this.clearTableSelection();
  }
  deleteTableCol(): void {
    const table = this.tableEl(); const cells = this.selectedCells();
    if (!table || !cells.length) return;
    const g = this.tableGrid(table);
    const colIdx = [...new Set(cells.map(c => g.info.get(c)!.c))];
    const toRemove = new Set<HTMLElement>();
    for (let r = 0; r < g.rows; r++) for (const c of colIdx) { const cell = g.matrix[r]?.[c]; if (cell) toRemove.add(cell); }
    toRemove.forEach(c => c.remove());
    if (table.rows[0] && table.rows[0].cells.length === 0) { this.deleteTable(); return; }
    this.tableMenu.set(null); this.emit(); this.clearTableSelection();
  }
  deleteTable(): void {
    const table = this.tableEl(); if (!table) return;
    table.remove();
    this.clearTableSelection();
    this.emit();
  }

  /** Begin dragging the whole table to reposition it. Reuses the
   *  cell-element drag engine (onEditableDragOver / onEditableDrop) by
   *  pointing `draggingCellElement` at the table itself. */
  startTableDrag(ev: DragEvent): void {
    const table = this.tableEl();
    if (!table) return;
    this.draggingCellElement = table;
    table.classList.add('re-cell-elem-dragging');
    ev.dataTransfer?.setData('text/plain', 're-table');
    if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move';
  }
  endTableDrag(): void {
    this.tableEl()?.classList.remove('re-cell-elem-dragging');
    this.draggingCellElement = null;
    this.removeDropIndicator();
    // The table moved; recompute the toolbar/handle positions.
    this.refreshTableToolbar();
  }

  /** Whole-table Cut / Copy / Duplicate — mirrors `figureCmd` so tables
   *  behave like the other block elements. */
  tableCmd(cmd: 'cut' | 'copy' | 'duplicate'): void {
    const table = this.tableEl();
    this.tableMenu.set(null);
    if (!table) return;
    switch (cmd) {
      case 'copy':
        navigator.clipboard?.writeText(table.outerHTML).catch(() => {});
        break;
      case 'cut':
        navigator.clipboard?.writeText(table.outerHTML).catch(() => {});
        this.deleteTable();
        break;
      case 'duplicate': {
        const clone = table.cloneNode(true) as HTMLElement;
        table.parentNode?.insertBefore(clone, table.nextSibling);
        this.emit();
        break;
      }
    }
  }

  // ── Merge / Unmerge ──
  mergeCells(): void {
    const table = this.tableEl(); const cells = this.selectedCells();
    if (!table || cells.length < 2) return;
    const g = this.tableGrid(table);
    const infos = cells.map(c => g.info.get(c)!).filter(Boolean);
    const r1 = Math.min(...infos.map(i => i.r)), r2 = Math.max(...infos.map(i => i.r + i.rs - 1));
    const c1 = Math.min(...infos.map(i => i.c)), c2 = Math.max(...infos.map(i => i.c + i.cs - 1));
    const target = g.matrix[r1]?.[c1] ?? null;
    if (!target) return;
    const inRect = new Set<HTMLTableCellElement>();
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) { const cell = g.matrix[r]?.[c]; if (cell) inRect.add(cell); }
    inRect.forEach(cell => {
      if (cell === target) return;
      const html = cell.innerHTML.trim();
      if (html && html !== '&nbsp;') target.innerHTML += ' ' + html;
      cell.remove();
    });
    target.rowSpan = r2 - r1 + 1;
    target.colSpan = c2 - c1 + 1;
    this.emit();
    this.selectTableCells([target], table);
  }
  unmergeCells(): void {
    const table = this.tableEl(); if (!table) return;
    let changed = false;
    [...this.selectedCells()].forEach(cell => {
      const rs = cell.rowSpan || 1, cs = cell.colSpan || 1;
      if (rs <= 1 && cs <= 1) return;
      changed = true;
      const info = this.tableGrid(table).info.get(cell);
      if (!info) return;
      const tag = cell.tagName.toLowerCase() === 'th' ? 'th' : 'td';
      const mk = () => { const td = document.createElement(tag); td.innerHTML = '&nbsp;'; return td; };
      cell.rowSpan = 1; cell.colSpan = 1;
      for (let i = 1; i < cs; i++) cell.insertAdjacentElement('afterend', mk());
      for (let dr = 1; dr < rs; dr++) {
        const tr = table.rows[info.r + dr]; if (!tr) continue;
        const rg = this.tableGrid(table);
        let ref: HTMLElement | null = null;
        for (let c = info.c; c < rg.cols; c++) { const cc = rg.matrix[info.r + dr]?.[c]; if (cc && rg.info.get(cc)!.r === info.r + dr) { ref = cc as HTMLElement; break; } }
        for (let i = 0; i < cs; i++) { const td = mk(); if (ref) tr.insertBefore(td, ref); else tr.appendChild(td); }
      }
    });
    if (changed) { this.emit(); this.refreshTableToolbar(); }
  }

  /** Open/close state for the button-settings popover that pops out
   *  of the cell-element toolbar's gear icon when a button is picked. */
  buttonSettingsOpen = signal<boolean>(false);
  /** Open state for the per-element toolbar's 3-dot overflow menu
   *  (Cut / Copy / Duplicate / Delete). */
  cellElementMoreOpen = signal<boolean>(false);
  /** Top-level tab inside the popover — Settings (text only) or
   *  Design (size + colors + border + radius). */
  btnPanelTab = signal<'settings' | 'design'>('settings');
  /** Mirror signals for the picked button's properties — bound by the
   *  popover's inputs. Read/written via syncButtonState() and the
   *  set* handlers below. */
  btnText         = signal<string>('');
  btnFillColor    = signal<string>('#0f172a');
  btnFillOpacity  = signal<number>(100);
  btnTextColor    = signal<string>('#ffffff');
  btnTextOpacity  = signal<number>(100);
  btnCornerRadius = signal<number>(4);
  btnBorderWidth  = signal<number>(0);
  btnBorderColor  = signal<string>('#0f172a');
  btnBorderOpacity= signal<number>(100);
  /** Button size preset — small / medium / large. Drives padding +
   *  font-size on the picked button. */
  btnSize        = signal<'small' | 'medium' | 'large'>('medium');
  /** Open/close state for the alignment dropdown that lives next to
   *  the button-settings gear in the cell-element toolbar. */
  btnAlignOpen   = signal<boolean>(false);
  /** Horizontal alignment of the button within its parent flow.
   *  Maps to the parent block's text-align (since buttons are
   *  inline-block by default in our presets). */
  btnAlign       = signal<'left' | 'center' | 'right'>('left');
  /** Wrap text toggle in the alignment dropdown — when true, the
   *  button uses `display: inline-block` so text flows around it
   *  (the default for buttons inside paragraphs). When false, the
   *  button becomes `display: block` so it occupies its own line. */
  btnWrap        = signal<boolean>(true);

  /** Read the picked button's inline styles into the mirror signals
   *  so the popover's inputs show the button's actual current values. */
  private syncButtonState(): void {
    const el = this.cellElementRef as HTMLElement | null;
    if (!el) return;
    this.btnText.set(el.textContent?.trim() ?? '');
    const cs = getComputedStyle(el);
    // Use computed style for fill/colour so user-visible values match
    // even when set via a CSS class.
    this.btnFillColor.set(rgbToHex(cs.backgroundColor) || '#0f172a');
    this.btnFillOpacity.set(Math.round(rgbaAlphaPct(cs.backgroundColor)));
    this.btnTextColor.set(rgbToHex(cs.color) || '#ffffff');
    this.btnTextOpacity.set(Math.round(rgbaAlphaPct(cs.color)));
    const radius = parseInt(cs.borderRadius, 10);
    this.btnCornerRadius.set(Number.isFinite(radius) ? radius : 4);
    const bw = parseInt(cs.borderTopWidth, 10);
    this.btnBorderWidth.set(Number.isFinite(bw) ? bw : 0);
    this.btnBorderColor.set(rgbToHex(cs.borderTopColor) || '#0f172a');
    // Size — infer from font-size since the preset map writes that.
    const fs = parseInt(cs.fontSize, 10);
    this.btnSize.set(fs <= 12 ? 'small' : fs >= 16 ? 'large' : 'medium');
    // Alignment — read the parent block's text-align.
    const parent = el.parentElement;
    const ta = parent ? getComputedStyle(parent).textAlign : '';
    this.btnAlign.set(ta === 'center' ? 'center' : ta === 'right' ? 'right' : 'left');
    // Wrap text — inline-block flows with surrounding text;
    // block forces its own line.
    const disp = cs.display;
    this.btnWrap.set(disp !== 'block');
  }

  openButtonSettings(): void {
    this.syncButtonState();
    // Mutually exclusive — close the Link panel so the two never
    // render on top of each other at the same coords.
    this.buttonLinkOpen.set(false);
    this.buttonSettingsOpen.set(true);
  }
  closeButtonSettings(): void { this.buttonSettingsOpen.set(false); }

  /** Mutate the picked button's text content. Preserves child anchor
   *  structure: if the button is an <a>, the new text replaces its
   *  inner text but keeps existing icon spans. */
  setBtnText(v: string): void {
    this.btnText.set(v);
    const el = this.cellElementRef; if (!el) return;
    // Replace text node children only; keep nested icons/spans.
    const children = Array.from(el.childNodes);
    const textNode = children.find((n) => n.nodeType === Node.TEXT_NODE) as Text | null;
    if (textNode) { textNode.textContent = v; }
    else el.textContent = v;
    this.emit();
  }
  composeRgba(hex: string, opacityPct: number): string {
    const { r, g, b } = hexToRgb(hex);
    const a = Math.max(0, Math.min(1, opacityPct / 100));
    return `rgba(${r},${g},${b},${a})`;
  }
  private applyBtnFill(): void {
    if (this.cellElementRef) (this.cellElementRef as HTMLElement).style.backgroundColor = this.composeRgba(this.btnFillColor(), this.btnFillOpacity());
  }
  private applyBtnText(): void {
    if (this.cellElementRef) (this.cellElementRef as HTMLElement).style.color = this.composeRgba(this.btnTextColor(), this.btnTextOpacity());
  }
  setBtnFillColor(v: string): void {
    this.btnFillColor.set(v);
    this.applyBtnFill();
    this.emit();
  }
  setBtnFillOpacity(v: number): void {
    this.btnFillOpacity.set(Math.max(0, Math.min(100, Number(v) || 0)));
    this.applyBtnFill();
    this.emit();
  }
  setBtnTextColor(v: string): void {
    this.btnTextColor.set(v);
    this.applyBtnText();
    this.emit();
  }
  setBtnTextOpacity(v: number): void {
    this.btnTextOpacity.set(Math.max(0, Math.min(100, Number(v) || 0)));
    this.applyBtnText();
    this.emit();
  }
  setBtnBorderOpacity(v: number): void {
    this.btnBorderOpacity.set(Math.max(0, Math.min(100, Number(v) || 0)));
    const el = this.cellElementRef as HTMLElement | null;
    if (el && this.btnBorderWidth() > 0) {
      el.style.borderColor = this.composeRgba(this.btnBorderColor(), this.btnBorderOpacity());
    }
    this.emit();
  }
  setBtnCornerRadius(v: number): void {
    const r = Math.max(0, Math.min(200, Number(v) || 0));
    this.btnCornerRadius.set(r);
    if (this.cellElementRef) (this.cellElementRef as HTMLElement).style.borderRadius = `${r}px`;
    this.emit();
  }
  setBtnBorderWidth(v: number): void {
    const w = Math.max(0, Math.min(32, Number(v) || 0));
    this.btnBorderWidth.set(w);
    const el = this.cellElementRef as HTMLElement | null; if (!el) return;
    el.style.borderWidth = `${w}px`;
    el.style.borderStyle = w > 0 ? 'solid' : '';
    if (w > 0) el.style.borderColor = this.composeRgba(this.btnBorderColor(), this.btnBorderOpacity());
    this.emit();
  }
  setBtnBorderColor(v: string): void {
    this.btnBorderColor.set(v);
    const el = this.cellElementRef as HTMLElement | null;
    if (el && this.btnBorderWidth() > 0) {
      el.style.borderColor = this.composeRgba(this.btnBorderColor(), this.btnBorderOpacity());
    }
    this.emit();
  }
  /** Button size preset — writes inline padding + font-size so the
   *  preset survives any later inline-style edits the user makes. */
  setBtnSize(v: 'small' | 'medium' | 'large'): void {
    this.btnSize.set(v);
    const el = this.cellElementRef as HTMLElement | null; if (!el) return;
    const map: Record<typeof v, { padding: string; font: string }> = {
      small:  { padding: '6px 14px',  font: '12px' },
      medium: { padding: '8px 20px',  font: '14px' },
      large:  { padding: '12px 28px', font: '16px' },
    };
    el.style.padding  = map[v].padding;
    el.style.fontSize = map[v].font;
    this.emit();
  }
  /** Set the horizontal alignment of the picked button within its
   *  parent block by writing text-align on the parent. Closes the
   *  alignment dropdown after the choice. */
  setBtnAlign(v: 'left' | 'center' | 'right'): void {
    this.btnAlign.set(v);
    const el = this.cellElementRef as HTMLElement | null;
    const parent = el?.parentElement;
    if (parent) parent.style.textAlign = v;
    this.btnAlignOpen.set(false);
    this.emit();
  }
  toggleBtnAlign(): void { this.btnAlignOpen.update((v) => !v); }
  /** Toggle wrap-text behaviour on the picked button. inline-block
   *  (default) lets text flow around it; block forces it onto its
   *  own line — useful for hero-style centered buttons. */
  setBtnWrap(v: boolean): void {
    this.btnWrap.set(v);
    const el = this.cellElementRef as HTMLElement | null; if (!el) return;
    el.style.display = v ? 'inline-block' : 'block';
    this.emit();
  }

  /** Compute toolbar position above the given element and set the
   *  signal so the floating chrome renders. Also tags the element
   *  with `.re-cell-elem-active` so CSS can paint a selection ring
   *  around it — without that, users have no visual cue for which
   *  element the floating toolbar is acting on. */
  private showCellElementToolbar(type: 'button' | 'image' | 'text', el: HTMLElement): void {
    const surface = this.editable?.nativeElement;
    if (!surface) return;
    // Strip the active class off any previously-picked element before
    // moving the toolbar to the new one.
    if (this.cellElementRef && this.cellElementRef !== el) {
      this.cellElementRef.classList.remove('re-cell-elem-active');
      this.cellElementRef.removeAttribute('draggable');
    }
    el.classList.add('re-cell-elem-active');
    // Make the picked element draggable so the user can move it
    // elsewhere in the document. The element-level dragstart wires
    // up a custom data payload so the editable surface's drop
    // handler can move the actual DOM node (not just dump its text).
    this.attachCellElementDrag(el);
    const sr = surface.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    this.cellElementRef = el;
    // Buttons are edited via the Settings panel only — block inline typing.
    if (el.classList.contains('re-btn-block')) el.setAttribute('contenteditable', 'false');
    // Preferred: 40px above the element. Fallback: below the element
    // if there isn't enough room above (e.g. a button parked near the
    // top of the surface would land behind the static editor toolbar).
    const toolbarH = 36;
    const aboveTop = er.top - sr.top - toolbarH - 4;
    const top = aboveTop >= 8 ? aboveTop : (er.bottom - sr.top + 8);
    this.cellElementToolbar.set({
      type,
      top,
      left: er.left - sr.left + er.width / 2,
    });
  }
  /** Per-element drag wiring — tracks which elements have already
   *  been wired so we don't double-bind dragstart listeners every
   *  time the user re-picks the same element. */
  private wiredDragHandlers = new WeakSet<HTMLElement>();
  /** Element currently being dragged via the cell-element drag flow. */
  private draggingCellElement: HTMLElement | null = null;

  /** Wire native HTML5 drag on a picked cell-element so the user can
   *  move it elsewhere in the document. The actual DOM move happens
   *  on the editable's drop handler (see onEditableDragOver / Drop). */
  private attachCellElementDrag(el: HTMLElement): void {
    el.setAttribute('draggable', 'true');
    if (this.wiredDragHandlers.has(el)) return;
    this.wiredDragHandlers.add(el);
    el.addEventListener('dragstart', (ev) => {
      this.draggingCellElement = el;
      el.classList.add('re-cell-elem-dragging');
      // Set a payload so the browser treats it as a real drag — we
      // ignore the value and move the live element on drop.
      ev.dataTransfer?.setData('text/plain', 're-cell-elem');
      if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move';
    });
    el.addEventListener('dragend', () => {
      el.classList.remove('re-cell-elem-dragging');
      this.draggingCellElement = null;
      this.removeDropIndicator();
    });
  }

  /** Drop indicator — a thin teal line that shows between blocks
   *  during a drag, telling the user where the element will land. */
  private dropIndicator: HTMLElement | null = null;
  private ensureDropIndicator(): HTMLElement {
    if (!this.dropIndicator) {
      const el = document.createElement('div');
      el.className = 're-drop-indicator';
      el.style.cssText = 'position:absolute;height:3px;background:var(--ricos-custom-settings-action-color,#32acc1);border-radius:2px;pointer-events:none;z-index:30;transition:opacity .08s ease;';
      const surfaceWrap = this.editable?.nativeElement?.parentElement;
      surfaceWrap?.appendChild(el);
      this.dropIndicator = el;
    }
    return this.dropIndicator;
  }
  private removeDropIndicator(): void {
    if (this.dropIndicator) {
      this.dropIndicator.remove();
      this.dropIndicator = null;
    }
  }

  /** Walk the editable for the nearest block-level child whose top
   *  edge is closest to the drop y. Returns { target, insertBefore }
   *  where insertBefore=true means drop above target. */
  private resolveDropTarget(y: number): { target: HTMLElement; before: boolean } | null {
    const editable = this.editable?.nativeElement;
    if (!editable) return null;
    const blocks = Array.from(editable.querySelectorAll<HTMLElement>(':scope > p, :scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6, :scope > blockquote, :scope > ul, :scope > ol, :scope > section, :scope > figure, :scope > div, :scope > pre, :scope > table'));
    if (blocks.length === 0) return null;
    let best: { target: HTMLElement; before: boolean; dist: number } | null = null;
    for (const b of blocks) {
      const r = b.getBoundingClientRect();
      const midpoint = r.top + r.height / 2;
      const dist = Math.abs(midpoint - y);
      const before = y < midpoint;
      if (!best || dist < best.dist) best = { target: b, before, dist };
    }
    return best ? { target: best.target, before: best.before } : null;
  }

  /** Native-DnD hook kept for other draggables; the expandable list uses
   *  a pointer-based reorder instead (see `startExpandDrag`) because
   *  HTML5 drag of a contenteditable=false handle inside the editable is
   *  unreliable and can corrupt the DOM. */
  onEditableDragStart(_ev: DragEvent): void { /* no-op */ }

  /** Pointer-based reorder of an expandable item by its grip. Avoids
   *  native HTML5 DnD (which crashed inside the contenteditable). */
  private startExpandDrag(ev: MouseEvent, grip: HTMLElement): void {
    const item = grip.closest('.re-expand') as HTMLElement | null;
    const group = item?.closest('.re-expand-group') as HTMLElement | null;
    if (!item || !group) return;
    ev.preventDefault();
    item.classList.add('re-cell-elem-dragging');
    const onMove = (m: MouseEvent) => {
      const siblings = [...group.querySelectorAll<HTMLElement>(':scope > .re-expand')].filter(x => x !== item);
      for (const it of siblings) {
        const r = it.getBoundingClientRect();
        const mid = r.top + r.height / 2;
        if (m.clientY < mid) { group.insertBefore(item, it); return; }
      }
      // Past the last item — drop before the "Add another" button.
      const addBtn = group.querySelector(':scope > .re-expand__add');
      if (addBtn) group.insertBefore(item, addBtn);
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      item.classList.remove('re-cell-elem-dragging');
      this.emit();
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  /** Editable dragover — show the drop indicator + allow drop. */
  onEditableDragOver(ev: DragEvent): void {
    if (!this.draggingCellElement) return;
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
    const hit = this.resolveDropTarget(ev.clientY);
    if (!hit) { this.removeDropIndicator(); return; }
    const indicator = this.ensureDropIndicator();
    const surface = this.editable!.nativeElement;
    const sr = surface.getBoundingClientRect();
    const r = hit.target.getBoundingClientRect();
    const top = (hit.before ? r.top : r.bottom) - sr.top;
    const left = r.left - sr.left;
    indicator.style.top  = `${top - 1}px`;
    indicator.style.left = `${left}px`;
    indicator.style.width = `${r.width}px`;
  }

  /** Editable drop — move the dragged element to the drop position. */
  onEditableDrop(ev: DragEvent): void {
    if (!this.draggingCellElement) return;
    ev.preventDefault();
    const el = this.draggingCellElement;

    // Expandable item — reorder WITHIN its group (never let it escape
    // the group wrapper).
    if (el.classList.contains('re-expand')) {
      const group = el.closest('.re-expand-group') as HTMLElement | null;
      if (group) {
        const items = [...group.querySelectorAll<HTMLElement>(':scope > .re-expand')].filter(x => x !== el);
        let target: HTMLElement | null = null, before = false;
        for (const it of items) {
          const r = it.getBoundingClientRect();
          target = it; before = ev.clientY < r.top + r.height / 2;
          if (before) break;
        }
        if (target) group.insertBefore(el, before ? target : target.nextSibling);
        this.emit();
      }
      this.removeDropIndicator();
      el.classList.remove('re-cell-elem-dragging');
      this.draggingCellElement = null;
      return;
    }

    const hit = this.resolveDropTarget(ev.clientY);
    if (hit && hit.target !== el && !el.contains(hit.target)) {
      // For block-level elements, move the element itself. For
      // inline elements (button/image), move their nearest block
      // ancestor (a <p> wrapping a button moves as one chunk).
      const moveNode = el.matches('a, button, img')
        ? (el.closest('p, h1, h2, h3, h4, h5, h6, blockquote, li, div') as HTMLElement | null) ?? el
        : el;
      const parent = hit.target.parentNode;
      if (parent) {
        if (hit.before) parent.insertBefore(moveNode, hit.target);
        else            parent.insertBefore(moveNode, hit.target.nextSibling);
        this.emit();
      }
    }
    this.removeDropIndicator();
    this.draggingCellElement = null;
    el.classList.remove('re-cell-elem-dragging');
  }

  private clearCellElementToolbar(): void {
    if (this.cellElementRef) {
      this.cellElementRef.classList.remove('re-cell-elem-active');
      this.cellElementRef.removeAttribute('draggable');
    }
    this.cellElementRef = null;
    this.cellElementToolbar.set({ type: null, top: 0, left: 0 });
    // Reset user drag offset so the next picked element starts at the
    // auto-tracked position above it rather than carrying over the
    // previous element's manual nudge.
    this.cellElementToolbarOffset.set({ x: 0, y: 0 });
    // Close any open per-element popover (currently only the button
    // settings panel uses one) so it doesn't linger on an unpicked
    // element.
    this.buttonSettingsOpen.set(false);
    this.btnAlignOpen.set(false);
    this.btnPanelOffset.set({ x: 0, y: 0 });
    this.buttonLinkOpen.set(false);
    this.btnLinkOffset.set({ x: 0, y: 0 });
  }

  /** Action: open the Link panel for the picked button. Seeds the
   *  existing link-state signals (url + new-tab + rel toggles) from
   *  the button's current attributes, then reveals the popover. */
  editCellButtonLink(): void {
    const el = this.cellElementRef as HTMLAnchorElement | HTMLButtonElement | null;
    if (!el) return;
    if (el.tagName === 'A') {
      const a = el as HTMLAnchorElement;
      const href = a.getAttribute('href') ?? '';
      this.linkUrl.set(href);
      this.linkNewTab.set(a.target === '_blank');
      const rel = (a.getAttribute('rel') ?? '').split(/\s+/);
      this.linkNoReferrer.set(rel.includes('noreferrer'));
      this.linkNoFollow.set(rel.includes('nofollow'));
      this.linkSponsored.set(rel.includes('sponsored'));
      // Kind round-trip: prefer the explicit data-link-kind written
      // on save (so Page / Blog / Dynamic survive a reload — those
      // have empty hrefs and would otherwise infer to Web). Fall
      // back to href-shape inference for older buttons that don't
      // carry the attribute yet.
      const savedKind = a.getAttribute('data-link-kind');
      if (savedKind === 'web' || savedKind === 'section' || savedKind === 'page' || savedKind === 'blog' || savedKind === 'dynamic') {
        this.linkKind.set(savedKind);
      } else {
        this.linkKind.set((href.length > 1 && href.startsWith('#')) ? 'section' : 'web');
      }
    } else {
      // <button> — no existing href; start with sensible defaults.
      this.linkUrl.set('');
      this.linkNewTab.set(true);
      this.linkNoReferrer.set(true);
      this.linkNoFollow.set(false);
      this.linkSponsored.set(false);
      this.linkKind.set('web');
    }
    // Always refresh the section list so the picker is populated
    // when/if the user switches to Section.
    this.scanLinkSections();
    // Mutually exclusive — close the Settings panel so the Link
    // panel isn't hidden behind it.
    this.buttonSettingsOpen.set(false);
    this.buttonLinkOpen.set(true);
  }

  /** Cancel the link edit — close the popover without writing. */
  cancelCellButtonLink(): void {
    this.buttonLinkOpen.set(false);
  }

  /** Switch the "Link to" kind from the Link panel dropdown. On
   *  selecting `section`, scan the editor surface for headings so the
   *  Section list has options. Resets the URL when switching kinds
   *  so a stale `#sectionId` doesn't leak into a Web-address pick. */
  pickLinkKind(kind: 'web' | 'section' | 'page' | 'blog' | 'dynamic'): void {
    this.linkKind.set(kind);
    if (kind === 'section') {
      this.scanLinkSections();
      // Clear non-anchor URLs so the user starts fresh.
      if (this.linkUrl() && !this.linkUrl().startsWith('#')) this.linkUrl.set('');
    } else if (kind === 'web') {
      // Drop any `#section` anchor when switching back to web.
      if (this.linkUrl().startsWith('#')) this.linkUrl.set('');
    } else {
      // Page / Blog / Dynamic — host should populate; clear meanwhile.
      this.linkUrl.set('');
    }
  }

  /** Walk the editable surface for headings (h1–h6) and populate
   *  the Section picker list. Gives each heading without an `id` a
   *  stable slug-style id so the picked anchor stays consistent
   *  across reloads. */
  private scanLinkSections(): void {
    const editable = this.editable?.nativeElement;
    if (!editable) { this.linkSections.set([]); return; }
    const heads = Array.from(editable.querySelectorAll('h1, h2, h3, h4, h5, h6')) as HTMLElement[];
    const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'section';
    const used = new Set<string>();
    const list = heads.map((h) => {
      let id = h.id;
      if (!id) {
        let base = slug(h.textContent ?? '');
        let candidate = base;
        let n = 1;
        while (used.has(candidate)) { candidate = `${base}-${++n}`; }
        id = candidate;
        h.id = id;
      }
      used.add(id);
      return {
        id,
        tag: h.tagName,
        label: (h.textContent ?? '').trim() || `(empty ${h.tagName.toLowerCase()})`,
      };
    });
    this.linkSections.set(list);
  }

  /** Save the link panel state to the picked button: write href +
   *  target + composed rel. If the target is a <button>, swap it for
   *  an <a> so the link is followable in the rendered post. */
  saveCellButtonLink(): void {
    let el = this.cellElementRef as HTMLAnchorElement | HTMLButtonElement | null;
    if (!el) return;
    const url = (this.linkUrl() || '').trim() || '#';
    const rel = [
      this.linkNoReferrer() ? 'noreferrer' : '',
      this.linkNoFollow()   ? 'nofollow'   : '',
      this.linkSponsored()  ? 'sponsored'  : '',
      this.linkNewTab()     ? 'noopener'   : '',
    ].filter(Boolean).join(' ');
    if (el.tagName !== 'A') {
      const a = document.createElement('a');
      a.style.cssText = (el as HTMLElement).style.cssText;
      a.className = (el as HTMLElement).className;
      a.innerHTML = (el as HTMLElement).innerHTML;
      el.replaceWith(a);
      el = a;
      this.cellElementRef = a;
    }
    (el as HTMLAnchorElement).setAttribute('href', url);
    if (this.linkNewTab()) (el as HTMLAnchorElement).setAttribute('target', '_blank');
    else (el as HTMLAnchorElement).removeAttribute('target');
    if (rel) (el as HTMLAnchorElement).setAttribute('rel', rel);
    else (el as HTMLAnchorElement).removeAttribute('rel');
    // Persist the user's "Link to" choice so a Page / Blog / Dynamic
    // pick (which doesn't yet write a non-# href) round-trips. Also
    // ensures a Web-with-`#` doesn't get re-interpreted as a Section
    // on reopen.
    (el as HTMLAnchorElement).setAttribute('data-link-kind', this.linkKind());
    this.buttonLinkOpen.set(false);
    this.emit();
  }

  /** Action: ask the host to open its media library to replace the
   *  currently-selected cell image. Reuses the cellImageClick output;
   *  the host calls replaceCellImagePlaceholder on the wrapping
   *  [data-cell-image] container (or the img itself). */
  replaceCellImage(): void {
    const el = this.cellElementRef;
    if (!el) return;
    // Prefer the wrapping [data-cell-image] container — that's what
    // the host expects to swap. Fall back to the img itself.
    const slot = (el.closest('[data-cell-image]') as HTMLElement | null) ?? el;
    this.cellImageClick.emit(slot);
  }

  /** Action: clear inline formatting on the currently-picked text
   *  block. Removes inline `style` and any common formatting wrappers
   *  (font/span with styles) while preserving the text content. */
  clearCellTextFormatting(): void {
    const el = this.cellElementRef;
    if (!el) return;
    el.removeAttribute('style');
    // Unwrap inline formatting tags (span/font/strong/em/u/b/i) so the
    // text reads as plain prose. Preserve anchors so links survive.
    el.querySelectorAll('span, font, strong, em, u, b, i').forEach((node) => {
      const parent = node.parentNode;
      if (!parent) return;
      while (node.firstChild) parent.insertBefore(node.firstChild, node);
      parent.removeChild(node);
    });
    this.emit();
  }

  /** Action: delete the currently-selected cell element. */
  deleteCellElement(): void {
    const el = this.cellElementRef;
    if (!el) return;
    // For images inside a data-cell-image wrapper, remove the wrapper
    // too so we don't leave an empty placeholder div behind.
    const slot = el.closest('[data-cell-image]') as HTMLElement | null;
    (slot ?? el).remove();
    this.clearCellElementToolbar();
    this.emit();
  }

  /** WP-style overflow-menu command for the per-element toolbar.
   *  Operates on the currently-picked cell element (button / image /
   *  text wrapper). */
  cellElementCmd(cmd: 'cut' | 'copy' | 'duplicate' | 'delete'): void {
    this.cellElementMoreOpen.set(false);
    const el = this.cellElementRef;
    if (!el) return;
    const slot = el.closest('[data-cell-image]') as HTMLElement | null;
    const target = slot ?? el;
    switch (cmd) {
      case 'copy': {
        navigator.clipboard?.writeText(target.outerHTML).catch(() => {});
        break;
      }
      case 'cut': {
        navigator.clipboard?.writeText(target.outerHTML).catch(() => {});
        this.deleteCellElement();
        break;
      }
      case 'duplicate': {
        const clone = target.cloneNode(true) as HTMLElement;
        target.parentNode?.insertBefore(clone, target.nextSibling);
        this.emit();
        break;
      }
      case 'delete': this.deleteCellElement(); break;
    }
  }
  // Mirrored signal state so the toolbar's active dot updates without
  // re-querying the DOM on every change-detection pass.
  figureSize  = signal<'compact' | 'standard' | 'extended' | 'original'>('standard');
  figureAlign = signal<'left' | 'center' | 'right'>('center');
  figureWrap  = signal<boolean>(false);

  /** Double-click on an image figure opens the Design tab of the
   *  floating panel, jumping straight to the corner-radius / border
   *  controls — matches the UX where dbl-click on media opens
   *  its "look & feel" editor. */
  onSurfaceDblClick(ev: MouseEvent): void {
    const target = ev.target as HTMLElement | null;
    // Double-click is image-figure-only — sections don't have a design
    // tab with corner-radius / border controls.
    const figure = target?.closest('figure.re-embed-figure') as HTMLElement | null;
    if (!figure) return;
    if (!figure.classList.contains('re-embed-figure--image')) return;
    ev.preventDefault();
    ev.stopPropagation();
    this.selectFigure(figure);
    this.openFigPanel('design');
  }

  /** Right-click on an embed/banner element → select it and open the same
   *  actions menu as the toolbar's 3-dots (Cut / Copy / Duplicate / Add
   *  paragraph / Delete). On plain text it falls through to the native menu. */
  onSurfaceContextMenu(ev: MouseEvent): void {
    const target = ev.target as HTMLElement | null;
    const selectable = this.closestSelectable(target);
    if (!selectable) return;            // plain text / empty → native browser menu
    ev.preventDefault();
    this.selectFigure(selectable);
    this.clearColumnSelection();
    this.figMenu.set(null);
    // Open the actions menu AT the cursor (clamped into the viewport).
    const x = Math.min(ev.clientX, window.innerWidth - 230);
    const y = Math.min(ev.clientY, window.innerHeight - 280);
    this.ctxMenu.set({ x: Math.max(8, x), y: Math.max(8, y) });
  }

  /** Right-click actions menu position (viewport coords), or null when closed. */
  ctxMenu = signal<{ x: number; y: number } | null>(null);
  /** Run a 3-dots action from the right-click menu, then close it. */
  runCtxCmd(cmd: 'cut' | 'copy' | 'duplicate' | 'before' | 'after' | 'delete'): void {
    this.ctxMenu.set(null);
    this.figureCmd(cmd);
  }

  /** Closest selectable banner-like element from `target` — either a
   *  legacy `<figure class="re-embed-figure">` or a new
   *  `<section class="re-banner">`. Returned as `HTMLElement | null`
   *  so callers can branch on type via `isBannerEl` / `isBannerSection`. */
  private closestSelectable(target: HTMLElement | null | undefined): HTMLElement | null {
    return (target?.closest('figure.re-embed-figure, section.re-banner') as HTMLElement | null) ?? null;
  }

  /** Surface click delegate — selects the clicked embed figure or
   *  clears the selection if the click landed elsewhere. Also blocks
   *  any link navigation that would otherwise fire when an image has
   *  been wrapped in <a> via the Link popover — inside the editor a
   *  click means "select", never "follow the link". */
  onSurfaceClick(ev: MouseEvent): void {
    const target = ev.target as HTMLElement | null;
    // Add-image placeholder click — opens a file picker scoped to the
    // clicked cell. Reading the file as a data URL and swapping the
    // placeholder for an <img> tag keeps this self-contained without
    // a server upload step.
    const addImgBtn = target?.closest('[data-add-image]') as HTMLElement | null;
    if (addImgBtn) {
      ev.preventDefault();
      this.pickCellImage(addImgBtn);
      return;
    }
    // ── Expandable list interactions ──
    const expChev = target?.closest('.re-expand__chev') as HTMLElement | null;
    if (expChev) {
      ev.preventDefault();
      const item = expChev.closest('.re-expand') as HTMLElement | null;
      if (item) this.toggleExpandItem(item);
      return;
    }
    const expAdd = target?.closest('.re-expand__add') as HTMLElement | null;
    if (expAdd) {
      ev.preventDefault();
      const group = expAdd.closest('.re-expand-group') as HTMLElement | null;
      if (group) this.addExpandItem(group, expAdd);
      return;
    }
    {
      const expGroup = target?.closest('.re-expand-group') as HTMLElement | null;
      if (expGroup) this.selectExpand(expGroup);
      else if (!target?.closest('.re__expandPanel, .re__expandTb')) this.closeExpand();
    }
    {
      const embed = target?.closest('.re-embed') as HTMLElement | null;
      if (embed) this.selectEmbed(embed);
      else if (!target?.closest('.re__embedTb, .re__embedPanel')) this.closeEmbed();
    }
    {
      const pollAdd = target?.closest('.re-poll__add') as HTMLElement | null;
      const pollRem = target?.closest('.re-poll__ans-remove') as HTMLElement | null;
      const poll = target?.closest('.re-poll') as HTMLElement | null;
      if (pollRem) { ev.preventDefault(); const a = pollRem.closest('.re-poll__ans') as HTMLElement | null; if (a) this.removePollAnswer(a); }
      else if (pollAdd) { ev.preventDefault(); if (poll) this.selectPoll(poll); this.addPollAnswer(); }
      else if (poll) this.selectPoll(poll);
      else if (!target?.closest('.re__pollTb, .re__pollPanel')) this.closePoll();
    }
    {
      // Product card — the "Buy Now" link is a static preview, so block
      // its navigation; clicking anywhere on the card selects it.
      const prodBtn = target?.closest('.re-product__btn') as HTMLElement | null;
      if (prodBtn) ev.preventDefault();
      const product = target?.closest('.re-product') as HTMLElement | null;
      if (product) this.selectProduct(product);
      else if (!target?.closest('.re__prodTb, .re__prodPanel')) this.closeProduct();
    }
    // The thumbnails-gallery arrows + strip are a static preview in the
    // editor — clicking them just selects the gallery figure like any
    // other click. The active-image navigation is wired up later when
    // the gallery is rendered on the live site, not here.
    // Detect per-element clicks. Buttons + images get the contextual
    // toolbar anywhere inside the editable surface (so a button
    // inserted via the side panel into the document body still has
    // its settings UI). Text blocks are restricted to inside cells
    // so the toolbar doesn't pop on every plain-paragraph click.
    const editable = this.editable?.nativeElement;
    const inSurface = !!target && !!editable && editable.contains(target);
    // Editor chrome — floating toolbars / popovers / panels. Clicks on
    // these manage their own state; we MUST NOT clear the contextual
    // selection or the panels they open will immediately close on
    // their own button presses (e.g. the Link icon would open the
    // Link panel which the bubbled click would then dismiss).
    const inChrome = !!target?.closest('.re__cellElemTb, .re__figPanel, .re__colTb, .re__figTb, .re__btnAlignMenu, .re__dividerTb, .re__tableTb, .re__tableAdd, .re__tableHandle');
    // Divider — clicking an <hr> opens its toolbar (and skips the
    // figure/cell selection logic below); clicks elsewhere clear it.
    const dividerEl = target?.closest('hr') as HTMLElement | null;
    if (dividerEl && inSurface) {
      ev.preventDefault();
      this.selectDivider(dividerEl);
      return;
    }
    if (!inChrome) this.clearDividerSelection();
    // Table cell selection is driven by onSurfaceMouseDown; here we only
    // clear it when the click lands outside any table and its toolbar.
    if (!inChrome && !target?.closest('.re-table')) this.clearTableSelection();
    if (!inChrome) {
      if (inSurface) {
        const btn = target?.closest('a, button:not([data-add-image]):not(.re-banner-cell-handle):not(.re-gal-nav)') as HTMLElement | null;
        const img = target?.closest('img') as HTMLElement | null;
        const inCellContent = target?.closest('[data-layout-cell-content], .re-banner-cell-content');
        const textBlock = inCellContent
          ? (target?.closest('h1, h2, h3, h4, h5, h6, p, blockquote, ul, ol') as HTMLElement | null)
          : null;
        // Exclude images that are the picked figure-banner / embed-figure
        // — those have their own dedicated figure toolbar.
        const imgInFigure = !!img?.closest('figure.re-embed-figure');
        if (btn) {
          this.showCellElementToolbar('button', btn);
        } else if (img && !imgInFigure) {
          this.showCellElementToolbar('image', img);
        } else if (textBlock) {
          this.showCellElementToolbar('text', textBlock);
        } else {
          this.clearCellElementToolbar();
        }
      } else {
        this.clearCellElementToolbar();
      }
    }
    // Recognise either selectable shape: image/embed figure or banner
    // section. Both are routed through the same `selectFigure` path —
    // the signal is named for legacy reasons but accepts any
    // HTMLElement (see the doc-block on `selectedFigure`).
    const selectable = this.closestSelectable(target);
    const inAnchor = !!target?.closest('a[href]');
    if (selectable && inAnchor) {
      ev.preventDefault();
      ev.stopPropagation();
    }
    // Clicks on the editable <figcaption> inside a figure stay focused
    // on the caption (user is editing the caption text) — don't show
    // the toolbar in that case. Banner sections have no captions so the
    // guard is figure-only.
    const inCaption = !!target?.closest('.re-embed-caption');
    // Banner column click — select the column and show its toolbar.
    // Columns can live inside either a legacy figure-banner (.re-banner-col)
    // or the new section-banner (.re-banner-cell); the banner-level
    // selection is set either way.
    const column = target?.closest('.re-banner-cell, .re-banner-col') as HTMLElement | null;
    if (selectable && column) {
      this.selectFigure(selectable);
      this.selectColumn(column);
      return;
    }
    if (selectable && !inCaption) {
      this.selectFigure(selectable);
      this.clearColumnSelection();
    } else if (!inChrome && !this.cellElementToolbar().type) {
      // Skip the figure/column deselect when:
      //  - the click landed on editor chrome (its handlers manage state)
      //  - OR the detection block above just picked a cell-element
      //    (button / image / text in or out of a banner). Without the
      //    cellElementToolbar check, picking a standalone button would
      //    set the toolbar and then clearFigureSelection would wipe it
      //    in the same tick.
      this.clearFigureSelection();
      this.clearColumnSelection();
    }
  }

  private selectColumn(col: HTMLElement): void {
    const prev = this.selectedColumn();
    if (prev && prev !== col) {
      prev.classList.remove('is-selected-col');
      this.removeColumnHandles(prev);
    }
    this.selectedColumn.set(col);
    col.classList.add('is-selected-col');
    this.attachColumnHandles(col);
    this.columnMenu.set(null);
    this.syncCellAlignment(col);
    this.refreshColumnToolbar();
  }

  /** Append the transient drag-grip pill(s) to the selected column.
   *  Two shapes are supported:
   *   - New `.re-banner-cell` → one centred `.re-banner-cell-handle`
   *     span carrying a kebab-dots SVG, matching the 5-level scaffold.
   *   - Legacy `.re-banner-col` (figure-banner overlay) → the older
   *     two-pill pattern (`.re-banner-col-handle--top/--bottom`).
   *  Idempotent — checks for existing handles before appending. All
   *  handles are stripped from saved HTML in `emit()` so they stay
   *  out of the persisted shape. */
  private attachColumnHandles(col: HTMLElement): void {
    if (col.classList.contains('re-banner-cell')) {
      // New Ricos-shape cells ship a structural handle button inside
      // .re-banner-cell-handle-wrap — nothing to attach, the CSS
      // shows/hides it via the .is-selected-col / banner hover state.
      if (col.querySelector(':scope > .re-banner-cell-handle-wrap')) return;
      // Legacy cells (pre-step-2) had no structural handle — fall
      // back to attaching the transient span so they still get one.
      if (col.querySelector(':scope > .re-banner-cell-handle')) return;
      const grab = document.createElement('span');
      grab.className = 're-banner-cell-handle';
      grab.setAttribute('contenteditable', 'false');
      grab.setAttribute('aria-hidden', 'true');
      grab.innerHTML = '<svg viewBox="0 0 18 18" width="14" height="14" fill="currentColor"><circle cx="6" cy="9" r="1"/><circle cx="9" cy="9" r="1"/><circle cx="12" cy="9" r="1"/></svg>';
      col.appendChild(grab);
      return;
    }
    if (col.querySelector(':scope > .re-banner-col-handle')) return;
    const top = document.createElement('span');
    top.className = 're-banner-col-handle re-banner-col-handle--top';
    top.setAttribute('contenteditable', 'false');
    const bottom = document.createElement('span');
    bottom.className = 're-banner-col-handle re-banner-col-handle--bottom';
    bottom.setAttribute('contenteditable', 'false');
    col.appendChild(top);
    col.appendChild(bottom);
  }

  private removeColumnHandles(col: HTMLElement): void {
    col.querySelectorAll(':scope > .re-banner-col-handle').forEach((n) => n.remove());
    col.querySelectorAll(':scope > .re-banner-cell-handle').forEach((n) => n.remove());
  }

  private clearColumnSelection(): void {
    const c = this.selectedColumn();
    if (c) {
      c.classList.remove('is-selected-col');
      this.removeColumnHandles(c);
    }
    this.selectedColumn.set(null);
    this.columnMenu.set(null);
    this.columnToolbar.set({ show: false, top: 0, left: 0 });
    this.colDesignOpen.set(false);
    // Reset user drag offset so the next selection starts at the
    // auto-tracked position rather than carrying over the previous
    // column's manual offset.
    this.columnToolbarOffset.set({ x: 0, y: 0 });
  }

  private refreshColumnToolbar(): void {
    const col = this.selectedColumn();
    const editable = this.editable?.nativeElement;
    if (!col || !editable) { this.columnToolbar.set({ show: false, top: 0, left: 0 }); return; }
    const surfaceRect = editable.getBoundingClientRect();
    const r = col.getBoundingClientRect();
    // Park the toolbar just above the cell-handle pill. The pill is
    // 14px tall and sits at top:-8 of the cell (centre on the cell's
    // top edge), so its top is at cell-top - 8. We want the toolbar's
    // bottom ~4px above the pill's top. With a ~36px toolbar height:
    //   toolbar.top = cell-top - 8 - 4 - 36 = cell-top - 48
    const top  = Math.max(8, r.top - surfaceRect.top - 48);
    const left = r.left - surfaceRect.left + r.width / 2;
    this.columnToolbar.set({ show: true, top, left });
  }

  toggleColumnMenu(ev: Event, key: 'add' | 'more'): void {
    ev.preventDefault();
    ev.stopPropagation();
    this.columnMenu.set(this.columnMenu() === key ? null : key);
  }

  /** Insert a new column adjacent to the selected one. */
  addColumnBefore(): void { this.insertColumn('before'); }
  addColumnAfter():  void { this.insertColumn('after'); }

  /** WP-style overflow-menu command for the column toolbar. Operates
   *  on the currently-selected `.re-banner-cell`. */
  columnCmd(cmd: 'cut' | 'copy' | 'duplicate' | 'addBefore' | 'addAfter' | 'clear' | 'delete'): void {
    this.columnMenu.set(null);
    const cell = this.selectedColumn();
    if (!cell) return;
    switch (cmd) {
      case 'copy': {
        navigator.clipboard?.writeText(cell.outerHTML).catch(() => {});
        break;
      }
      case 'cut': {
        navigator.clipboard?.writeText(cell.outerHTML).catch(() => {});
        this.deleteSelectedColumn();
        break;
      }
      case 'duplicate': {
        const clone = cell.cloneNode(true) as HTMLElement;
        cell.parentNode?.insertBefore(clone, cell.nextSibling);
        this.emit();
        break;
      }
      case 'addBefore': this.addColumnBefore(); break;
      case 'addAfter':  this.addColumnAfter();  break;
      case 'clear': {
        // Drop a fresh empty paragraph as the cell's only content.
        const target = (cell.querySelector(':scope > [data-layout-cell-content]') as HTMLElement | null) ?? cell;
        target.innerHTML = '<p><br></p>';
        this.emit();
        break;
      }
      case 'delete': this.deleteSelectedColumn(); break;
    }
  }
  /** Selector that catches both the new `.re-banner-cell` (5-level
   *  section scaffold) and the legacy `.re-banner-col` (figure-banner
   *  overlay) so column iteration / counting / sibling-checks work
   *  uniformly across both shapes. */
  private static readonly COL_SELECTOR = '.re-banner-cell, .re-banner-col';

  /** Build a fresh column matching the shape of `existing` — a
   *  `.re-banner-cell` (with embedded grab-pill) when the surrounding
   *  banner uses the new scaffold, a plain `.re-banner-col` when it
   *  uses the legacy overlay. */
  private cloneColumnShape(existing: HTMLElement): HTMLElement {
    if (existing.classList.contains('re-banner-cell')) {
      return this.buildBannerCell();
    }
    const next = document.createElement('div');
    next.className = 're-banner-col';
    next.innerHTML = '<p>Add your text</p>';
    return next;
  }

  private insertColumn(pos: 'before' | 'after'): void {
    const col = this.selectedColumn();
    const f   = this.selectedFigure();
    if (!col || !f) return;
    const next = this.cloneColumnShape(col);
    if (pos === 'before') col.parentNode!.insertBefore(next, col);
    else                  col.parentNode!.insertBefore(next, col.nextSibling);
    // Auto-grow column-count to fit the new column.
    const total = f.querySelectorAll(RichEditorComponent.COL_SELECTOR).length;
    if (total > this.bannerColumns()) this.setBannerColumns(Math.min(4, total) as 1 | 2 | 3 | 4);
    this.columnMenu.set(null);
    if (RichEditorComponent.isBannerSection(f)) this.ensureColDivider(f);
    this.emit();
    queueMicrotask(() => this.refreshColumnToolbar());
  }

  moveColumnLeft():  void { this.swapColumn(-1); }
  moveColumnRight(): void { this.swapColumn(1); }
  private swapColumn(dir: -1 | 1): void {
    const col = this.selectedColumn(); if (!col) return;
    const sibling = dir === -1
      ? col.previousElementSibling as HTMLElement | null
      : col.nextElementSibling as HTMLElement | null;
    if (!sibling || !(sibling.classList.contains('re-banner-cell') || sibling.classList.contains('re-banner-col'))) return;
    if (dir === -1) col.parentNode!.insertBefore(col, sibling);
    else            col.parentNode!.insertBefore(sibling, col);
    this.emit();
    queueMicrotask(() => this.refreshColumnToolbar());
  }

  // ─── Per-column Design panel ───────────────────────────────────────
  /** Open / close the per-column design popover. On open, seeds the
   *  override signals from the selected column's current inline
   *  styles so the controls reflect what's actually applied. */
  toggleColDesignPanel(): void {
    const next = !this.colDesignOpen();
    if (next) this.seedColOverrides();
    this.colDesignOpen.set(next);
    if (!next) this.colorPanelTarget.set(null);
  }

  /** Pull the selected cell's inline background / border / radius
   *  into the override signals. Falls back to neutral defaults when
   *  the cell has no override yet — same baseline as the banner's
   *  Column background defaults. */
  private seedColOverrides(): void {
    const cell = this.selectedColumn();
    if (!cell) return;
    const bg = parseColor(cell.style.backgroundColor);
    if (bg) {
      this.colOvFillColor.set(bg.hex);
      this.colOvFillOpacity.set(Math.round(bg.alpha * 100));
    } else {
      this.colOvFillColor.set('#ffffff');
      this.colOvFillOpacity.set(0);
    }
    const bc = parseColor(cell.style.borderColor);
    if (bc) {
      this.colOvBorderColor.set(bc.hex);
      this.colOvBorderOpacity.set(Math.round(bc.alpha * 100));
    } else {
      this.colOvBorderColor.set('#000000');
      this.colOvBorderOpacity.set(100);
    }
    const bw = parseInt(cell.style.borderWidth || '0', 10);
    const cr = parseInt(cell.style.borderRadius || '0', 10);
    this.colOvBorderWidth.set(Number.isFinite(bw) ? bw : 0);
    this.colOvCornerRadius.set(Number.isFinite(cr) ? cr : 0);
  }

  setColOvFillColor(hex: string): void { this.colOvFillColor.set(hex || '#ffffff'); this.applyColOvFill(); }
  setColOvFillOpacity(v: number): void { this.colOvFillOpacity.set(Math.max(0, Math.min(100, +v || 0))); this.applyColOvFill(); }
  setColOvBorderColor(hex: string): void { this.colOvBorderColor.set(hex || '#000000'); this.applyColOvBorder(); }
  setColOvBorderOpacity(v: number): void { this.colOvBorderOpacity.set(Math.max(0, Math.min(100, +v || 0))); this.applyColOvBorder(); }
  setColOvBorderWidth(v: number): void {
    this.colOvBorderWidth.set(Math.max(0, +v || 0));
    const cell = this.selectedColumn(); if (!cell) return;
    cell.style.borderWidth = `${this.colOvBorderWidth()}px`;
    cell.style.borderStyle = this.colOvBorderWidth() > 0 ? 'solid' : '';
    this.applyColOvBorder();
    this.emit();
  }
  setColOvCornerRadius(v: number): void {
    this.colOvCornerRadius.set(Math.max(0, +v || 0));
    const cell = this.selectedColumn(); if (!cell) return;
    cell.style.borderRadius = `${this.colOvCornerRadius()}px`;
    this.emit();
  }

  private applyColOvFill(): void {
    const cell = this.selectedColumn(); if (!cell) return;
    cell.style.backgroundColor = this.composeRgba(this.colOvFillColor(), this.colOvFillOpacity());
    this.emit();
  }
  private applyColOvBorder(): void {
    const cell = this.selectedColumn(); if (!cell) return;
    if (this.colOvBorderWidth() <= 0) return;
    cell.style.borderColor = this.composeRgba(this.colOvBorderColor(), this.colOvBorderOpacity());
    this.emit();
  }

  /** Wipe all per-column overrides so the cell falls back to the
   *  banner-wide defaults. */
  resetColOverrides(): void {
    const cell = this.selectedColumn(); if (!cell) return;
    cell.style.removeProperty('background-color');
    cell.style.removeProperty('border-color');
    cell.style.removeProperty('border-width');
    cell.style.removeProperty('border-style');
    cell.style.removeProperty('border-radius');
    this.seedColOverrides();
    this.emit();
  }

  /** WP-style block-level command shared by the figure toolbar's
   *  3-dot overflow menu. Operates on the currently-selected figure
   *  (banner or image) without leaving the editor. */
  figureCmd(cmd: 'cut' | 'copy' | 'duplicate' | 'before' | 'after' | 'delete'): void {
    const f = this.selectedFigure();
    this.figMenu.set(null);
    if (!f) return;
    switch (cmd) {
      case 'copy': {
        navigator.clipboard?.writeText(f.outerHTML).catch(() => {});
        break;
      }
      case 'cut': {
        navigator.clipboard?.writeText(f.outerHTML).catch(() => {});
        this.deleteSelectedFigure();
        break;
      }
      case 'duplicate': {
        const clone = f.cloneNode(true) as HTMLElement;
        f.parentNode?.insertBefore(clone, f.nextSibling);
        this.ensureBannerBookends();
        this.emit();
        break;
      }
      case 'before': {
        const p = document.createElement('p');
        p.appendChild(document.createElement('br'));
        f.parentNode?.insertBefore(p, f);
        this.placeCaretAtStart(p);
        this.emit();
        break;
      }
      case 'after': {
        const p = document.createElement('p');
        p.appendChild(document.createElement('br'));
        f.parentNode?.insertBefore(p, f.nextSibling);
        this.placeCaretAtStart(p);
        this.emit();
        break;
      }
      case 'delete': {
        this.deleteSelectedFigure();
        break;
      }
    }
  }

  deleteSelectedColumn(): void {
    const col = this.selectedColumn(); if (!col) return;
    const parent = col.parentNode as HTMLElement | null;
    const f = this.selectedFigure();
    const isBanner = !!f && RichEditorComponent.isBannerSection(f);
    // Deleting the LAST column removes the whole layout/banner (so its
    // toolbars don't linger over an empty shell). For non-banner column
    // containers, keep the legacy "re-seed a blank column" behaviour.
    const remaining = (parent?.querySelectorAll(RichEditorComponent.COL_SELECTOR).length ?? 1) - 1;
    if (isBanner && remaining <= 0) { this.deleteSelectedFigure(); return; }

    col.remove();
    this.clearColumnSelection();
    if (!isBanner && parent && !parent.querySelector(RichEditorComponent.COL_SELECTOR)) {
      const fresh = parent.classList.contains('re-banner-inner')
        ? this.buildBannerCell()
        : Object.assign(document.createElement('div'), { className: 're-banner-col', innerHTML: '<p>Add your text</p>' });
      parent.appendChild(fresh as HTMLElement);
    }
    // Sync the column count to the remaining cells so the grid template
    // matches (e.g. 3 → 2 collapses to a 2-col split, 4 → 3 to thirds).
    if (f && isBanner) {
      const cellCount = f.querySelectorAll(RichEditorComponent.COL_SELECTOR).length;
      this.bannerColumns.set(Math.max(1, Math.min(4, cellCount)) as 1 | 2 | 3 | 4);
      if (cellCount <= 1) this.bannerColRatio.set(0.5);
      this.applyBannerStyles();
      this.ensureColDivider(f);
    }
    this.emit();
  }

  private selectFigure(figure: HTMLElement): void {
    // Strip is-selected from any previously-selected figure so we
    // never end up with multiple outlines on screen at once.
    const prev = this.selectedFigure();
    if (prev && prev !== figure) {
      prev.classList.remove('is-selected');
      this.removeResizeHandles(prev);
    }
    this.selectedFigure.set(figure);
    figure.classList.add('is-selected');
    // Keep the writable mirrors of type / banner state in sync.
    this.isImageFigure.set(figure.classList.contains('re-embed-figure--image'));
    this.isBannerFigure.set(RichEditorComponent.isBannerEl(figure));
    this.isGalleryFigure.set(figure.classList.contains('re-embed-figure--gallery'));
    this.isHtmlFigure.set(figure.classList.contains('re-embed-figure--html'));
    this.htmlCodeMode.set(false);
    this.clearTableSelection();
    this.attachResizeHandles(figure);
    // Read existing classes to pre-fill toolbar state.
    this.figureSize.set(
      figure.classList.contains('re-size-compact') ? 'compact'
        : figure.classList.contains('re-size-extended') ? 'extended'
        : figure.classList.contains('re-size-original') ? 'original'
        : 'standard',
    );
    this.figureAlign.set(
      figure.classList.contains('re-align-left')  ? 'left'
        : figure.classList.contains('re-align-right') ? 'right'
        : 'center',
    );
    this.figureWrap.set(figure.classList.contains('re-wrap-text'));
    this.figMenu.set(null);
    this.refreshFigureToolbar();

    // If the gallery settings panel is open and the user clicked a DIFFERENT
    // figure, retarget the panel to the newly-selected gallery (re-seed its
    // config + reposition) — or close it when the new selection isn't a
    // gallery. Otherwise the panel keeps editing with the old gallery's data.
    if (prev !== figure && this.galleryPanelOpen()) {
      if (this.isGalleryFigure()) {
        this.seedGalleryState();
        const r = figure.getBoundingClientRect();
        const PANEL_W = 320;
        let left = r.left - PANEL_W - 12;
        if (left < 12) left = Math.min(r.right + 12, window.innerWidth - PANEL_W - 12);
        if (left < 12) left = 12;
        this.galleryPanelPos.set({ top: Math.max(12, Math.min(r.top, window.innerHeight - 360)), left });
        this.galleryPanelOffset.set({ x: 0, y: 0 });
      } else {
        this.galleryPanelOpen.set(false);
      }
    }
  }

  private clearFigureSelection(): void {
    const f = this.selectedFigure();
    // If a Custom-HTML block was in code-edit mode, commit + restore it
    // back to preview before deselecting.
    if (f && this.htmlCodeMode()) this.exitHtmlCodeMode(f);
    if (f) { f.classList.remove('is-selected'); this.removeResizeHandles(f); }
    this.selectedFigure.set(null);
    this.isImageFigure.set(false);
    this.isBannerFigure.set(false);
    this.isGalleryFigure.set(false);
    this.isHtmlFigure.set(false);
    this.htmlCodeMode.set(false);
    this.galleryPanelOpen.set(false);
    this.galleryPanelPos.set(null);
    this.figMenu.set(null);
    this.figureToolbar.set({ show: false, top: 0, left: 0 });
    // Reset the user's manual toolbar offset on deselect so the next
    // figure doesn't inherit the previous figure's drag offset.
    this.figureToolbarOffset.set({ x: 0, y: 0 });
    // Per-element toolbar belongs to the selected banner — clear it
    // when the banner deselects.
    this.clearCellElementToolbar();
    // Floating panels are tied to the selection — close them on
    // deselect so they don't linger on the canvas with no anchor.
    this.figPanel.set(null);
    // Column selection only makes sense inside the active figure.
    this.clearColumnSelection();
  }

  // ─── Resize handles ─────────────────────────────────────────────────────
  /** Drop 8 drag handles around the figure (4 corners + 4 edge
   *  midpoints) + a separate "radius" grip parked inside the
   *  top-left rounded corner for image figures. The handles are
   *  appended as `.re__resizer` children with a `data-dir` attribute;
   *  the radius grip is `.re__radiusGrip`. Saved HTML strips both —
   *  see emit(). */
  /** Per-instance set of `.re-banner-handle` nodes whose mousedown
   *  has already been wired up — prevents double-binding on re-select
   *  without persisting any flag into saved HTML. */
  private wiredBannerHandles = new WeakSet<HTMLElement>();
  private wiredColDividers   = new WeakSet<HTMLElement>();

  /** Ensure / remove the vertical divider between the two cells of a
   *  2-column banner. Idempotent: re-callable on selection or after
   *  switching cols. The divider is transient — stripped from saved
   *  HTML by the emit() regex and re-attached on selection. */
  private ensureColDivider(section: HTMLElement): void {
    const inner = section.querySelector<HTMLElement>(':scope > .re-banner-backdrop > .re-banner-resizer > .re-banner-inner');
    if (!inner) return;
    const existing = inner.querySelector<HTMLElement>(':scope > .re-banner-col-divider');
    // The draggable ratio-divider applies ONLY to a 2-column split. 1-col
    // and 3-col (equal) modes have no resizable divider.
    const isTwoCol = inner.querySelectorAll(':scope > .re-banner-cell, :scope > .re-banner-col').length === 2;
    if (!isTwoCol) { existing?.remove(); return; }
    if (existing) {
      this.positionColDivider(section);
      return;
    }
    const div = document.createElement('span');
    div.className = 're-banner-col-divider';
    div.setAttribute('contenteditable', 'false');
    div.setAttribute('aria-label', 'Resize columns');
    inner.appendChild(div);
    this.positionColDivider(section);
    if (!this.wiredColDividers.has(div)) {
      this.wiredColDividers.add(div);
      div.addEventListener('mousedown', (ev) => this.startColDividerDrag(ev, section));
    }
  }

  /** Sync the divider's CSS-var left% with the current ratio so it
   *  paints on the gap between the two cells before any drag. */
  private positionColDivider(section: HTMLElement): void {
    const inner = section.querySelector<HTMLElement>(':scope > .re-banner-backdrop > .re-banner-resizer > .re-banner-inner');
    const div   = inner?.querySelector<HTMLElement>(':scope > .re-banner-col-divider');
    if (!inner || !div) return;
    const r = clamp(this.bannerColRatio(), 0.15, 0.85);
    div.style.setProperty('--re-banner-col-divider-left', `${(r * 100).toFixed(3)}%`);
  }

  private startColDividerDrag(ev: MouseEvent, section: HTMLElement): void {
    ev.preventDefault();
    ev.stopPropagation();
    const inner = section.querySelector<HTMLElement>(':scope > .re-banner-backdrop > .re-banner-resizer > .re-banner-inner');
    const div   = inner?.querySelector<HTMLElement>(':scope > .re-banner-col-divider');
    if (!inner || !div) return;
    div.classList.add('is-dragging');

    // Smart-guide snap points — common column ratios. When the
    // cursor is within `SNAP_THRESHOLD` of any of these, the drag
    // snaps to the value and the divider gets `.is-snapped` so the
    // CSS can flash a stronger highlight.
    const SNAP_POINTS = [0.25, 1 / 3, 0.5, 2 / 3, 0.75];
    const SNAP_THRESHOLD = 0.025; // 2.5 % of inner width

    // Transient ratio-label chip — shows the live percentages while
    // dragging (e.g. "50% / 50%"). Lives inside the divider so it
    // tracks the divider's position automatically.
    const label = document.createElement('span');
    label.className = 're-banner-col-divider-label';
    label.setAttribute('contenteditable', 'false');
    div.appendChild(label);

    const applyRatio = (ratio: number) => {
      div.style.setProperty('--re-banner-col-divider-left', `${(ratio * 100).toFixed(3)}%`);
      inner.style.setProperty(
        '--ricos-internal-layout-column-template',
        `minmax(0, ${ratio.toFixed(3)}fr) minmax(0, ${(1 - ratio).toFixed(3)}fr)`,
      );
      label.textContent = `${Math.round(ratio * 100)}% / ${Math.round((1 - ratio) * 100)}%`;
    };

    const onMove = (m: MouseEvent) => {
      const rect = inner.getBoundingClientRect();
      if (rect.width <= 0) return;
      const raw   = (m.clientX - rect.left) / rect.width;
      let ratio   = clamp(raw, 0.15, 0.85);
      // Snap to the nearest snap-point if within threshold.
      let snapped = false;
      for (const snap of SNAP_POINTS) {
        if (Math.abs(ratio - snap) < SNAP_THRESHOLD) {
          ratio = snap;
          snapped = true;
          break;
        }
      }
      div.classList.toggle('is-snapped', snapped);
      applyRatio(ratio);
    };
    const onUp = (m: MouseEvent) => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      div.classList.remove('is-dragging');
      div.classList.remove('is-snapped');
      label.remove();
      const rect = inner.getBoundingClientRect();
      if (rect.width > 0) {
        const raw = (m.clientX - rect.left) / rect.width;
        let ratio = clamp(raw, 0.15, 0.85);
        for (const snap of SNAP_POINTS) {
          if (Math.abs(ratio - snap) < SNAP_THRESHOLD) { ratio = snap; break; }
        }
        this.bannerColRatio.set(ratio);
      }
      this.applyBannerStyles();
      this.emit();
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  /** Re-create the bottom resize handle on a banner section that was
   *  loaded from saved HTML (transient handle markup is stripped by
   *  emit()'s regex). layout model: banners resize vertically only via
   *  a single bottom pill. Older scaffolds that shipped left/right/top
   *  handles get cleaned up here too. */
  private ensureBannerHandles(section: HTMLElement): void {
    // Sweep any legacy left/right/top handles wherever they live —
    // they're no longer part of the model.
    section.querySelectorAll('.re-banner-handle--left, .re-banner-handle--right, .re-banner-handle--top').forEach(n => n.remove());

    if (!section.querySelector(':scope > .re-banner-handle--bottom')) {
      const h = document.createElement('span');
      h.className = 're-banner-handle re-banner-handle--bottom';
      h.setAttribute('contenteditable', 'false');
      h.setAttribute('data-dir', 'bottom');
      h.setAttribute('data-resize-handle', 'bottom');
      h.setAttribute('aria-label', 'Resize banner height');
      section.appendChild(h);
    }
    // Sweep any legacy markers that lived as direct section children
    // (older scaffold versions). The new markers sit inside the inner
    // grid so they anchor to the column's edges, not the section's.
    section.querySelectorAll(':scope > .re-banner-marker').forEach(n => n.remove());
    // Left + right column resize handles — children of the inner
    // grid so they anchor to the column's left/right edges. Dragging
    // resizes the column width.
    const inner = section.querySelector<HTMLElement>(':scope > .re-banner-backdrop > .re-banner-resizer > .re-banner-inner');
    if (inner) {
      (['left', 'right'] as const).forEach((dir) => {
        if (inner.querySelector(`:scope > .re-banner-marker--${dir}`)) return;
        const m = document.createElement('span');
        m.className = `re-banner-marker re-banner-marker--${dir}`;
        m.setAttribute('contenteditable', 'false');
        m.setAttribute('aria-hidden', 'true');
        m.setAttribute('data-dir', dir);
        m.setAttribute('data-resize-handle', dir);
        inner.appendChild(m);
      });
    }
  }

  private attachResizeHandles(figure: HTMLElement): void {
    if (figure.querySelector('.re__resizer')) return;
    // Section-banners ship their own .re-banner-handle--* children
    // as siblings of .re-banner-inner — those are positioned by CSS
    // (no JS coordinates needed). Wire the mousedown listeners on
    // those existing nodes so the same `startResize` flow drives
    // them, then bail out before the legacy `.re__resizer` dots
    // would otherwise be appended.
    if (RichEditorComponent.isBannerSection(figure)) {
      // Saved HTML strips the transient handle markup, so on first
      // selection of a reloaded section we may need to (re-)add it.
      this.ensureBannerHandles(figure);
      // Two-cell banners also get a vertical divider between cells.
      this.ensureColDivider(figure);
      // Bottom resize handle — vertical resize of the backdrop height.
      figure.querySelectorAll<HTMLElement>(':scope > .re-banner-handle--bottom').forEach((h) => {
        if (this.wiredBannerHandles.has(h)) return;
        this.wiredBannerHandles.add(h);
        h.addEventListener('mousedown', (ev) => this.startResize(ev, 's'));
      });
      // Left + right column markers — wire as HORIZONTAL column
      // resize handles. They live inside the inner-grid and drive
      // --ricos-internal-layout-width on the resize-container. The
      // section's own width stays at 100% so the banner is fixed-width;
      // only the column narrows / widens.
      figure.querySelectorAll<HTMLElement>('.re-banner-marker').forEach((h) => {
        if (this.wiredBannerHandles.has(h)) return;
        this.wiredBannerHandles.add(h);
        const dir = h.dataset['dir'] === 'left' ? 'w' : 'e';
        h.addEventListener('mousedown', (ev) => this.startColWidthDrag(ev, dir));
      });
      // Cell drag-handle (⋯) — wire each as a drag-to-swap handle so
      // the user can grab a column and drop it on another to reorder.
      figure.querySelectorAll<HTMLElement>('.re-banner-cell-handle').forEach((btn) => {
        if (this.wiredCellHandles.has(btn)) return;
        this.wiredCellHandles.add(btn);
        const cell = btn.closest('.re-banner-cell') as HTMLElement | null;
        if (cell) btn.addEventListener('mousedown', (ev) => this.startColumnDrag(ev, cell));
      });
      return;
    }
    // Force `position: relative` so the absolutely-positioned handle
    // children anchor to the figure (not the editor surface above
    // it). `||=` could miss when a computed style sneaks in static.
    figure.style.position = 'relative';
    // Legacy figure-banners resize horizontally only — width controls
    // how far the banner stretches across the canvas. Vertical
    // handles would let the user squash the banner into nothing
    // without a useful outcome.
    const isBanner = RichEditorComponent.isBannerEl(figure);
    const dirs: ResizeDir[] = isBanner ? ['e', 'w'] : ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
    for (const d of dirs) {
      const h = document.createElement('div');
      h.className = `re__resizer re__resizer--${d}`;
      h.setAttribute('contenteditable', 'false');
      h.setAttribute('data-dir', d);
      h.addEventListener('mousedown', (ev) => this.startResize(ev, d));
      figure.appendChild(h);
    }
    this.positionResizeHandles(figure);
    // Also reposition on image-load so newly-attached handles snap
    // to the right place once the image's natural dimensions arrive.
    const inner = this.resizeAnchor(figure);
    if (inner instanceof HTMLImageElement && !inner.complete) {
      inner.addEventListener('load', () => this.positionResizeHandles(figure), { once: true });
    }
    // Add a radius grip ONLY on image figures — videos/galleries
    // don't currently expose a single child element with a radius
    // we can drive.
    if (figure.classList.contains('re-embed-figure--image')) {
      const grip = document.createElement('div');
      grip.className = 're__radiusGrip';
      grip.setAttribute('contenteditable', 'false');
      grip.title = 'Drag to set corner radius';
      grip.addEventListener('mousedown', (ev) => this.startRadiusDrag(ev));
      figure.appendChild(grip);
      this.positionRadiusGrip(figure);
    }
  }

  private removeResizeHandles(figure: HTMLElement): void {
    figure.querySelectorAll('.re__resizer').forEach(n => n.remove());
    figure.querySelectorAll('.re__radiusGrip').forEach(n => n.remove());
    // For section-banners the .re-banner-handle--* elements live in
    // the scaffold and stay around between selections — only the
    // wiring is tracked in `wiredBannerHandles`. The WeakSet entries
    // are garbage-collected automatically when the nodes detach
    // (e.g. via deleteSelectedFigure), so no explicit cleanup here.
  }

  /** The element the resize handles should hug — the inner media
   *  (img / iframe / video), NOT the figure (which also contains the
   *  caption). Banners are a special case: their inner img is hidden
   *  via `display: none` (the section background is the canonical
   *  image source), which collapses offsetWidth/Height to 0 and
   *  parks every handle at the figure's top-left corner. For banners
   *  we always use the figure itself so e/w handles land on the
   *  banner's actual edges. */
  private resizeAnchor(figure: HTMLElement): HTMLElement {
    if (RichEditorComponent.isBannerEl(figure)) return figure;
    // Galleries hold many inner <img>s of differing sizes (a single
    // column, a thumb, a collage tile…). Hugging the first one would
    // size the handle ring to that one tile instead of the gallery. Use
    // the gallery container box so the handles wrap the whole gallery.
    if (figure.classList.contains('re-embed-figure--gallery')) {
      return (figure.querySelector('.re-gallery') as HTMLElement | null) ?? figure;
    }
    return (figure.querySelector('img, iframe, video') as HTMLElement | null) ?? figure;
  }

  /** Recompute every handle's `top`/`left` so the 8-dot ring wraps
   *  the inner media tightly. Called after attaching, after every
   *  resize move, and when the figure toolbar refreshes. */
  private positionResizeHandles(figure: HTMLElement): void {
    const anchor = this.resizeAnchor(figure);
    const x = anchor.offsetLeft;
    const y = anchor.offsetTop;
    const w = anchor.offsetWidth;
    const h = anchor.offsetHeight;
    const place = (dir: ResizeDir, top: number, left: number) => {
      const el = figure.querySelector(`.re__resizer--${dir}`) as HTMLElement | null;
      if (!el) return;
      el.style.top  = `${top}px`;
      el.style.left = `${left}px`;
    };
    place('nw', y,         x);
    place('n',  y,         x + w / 2);
    place('ne', y,         x + w);
    place('e',  y + h / 2, x + w);
    place('se', y + h,     x + w);
    place('s',  y + h,     x + w / 2);
    place('sw', y + h,     x);
    place('w',  y + h / 2, x);
  }

  /** Place the radius grip at `(r, r)` from the top-left of the
   *  inner image — that's where the rounded curve "starts", so the
   *  grip visually sits on the curve itself. */
  private positionRadiusGrip(figure: HTMLElement): void {
    const grip = figure.querySelector('.re__radiusGrip') as HTMLElement | null;
    const img  = figure.querySelector('img') as HTMLElement | null;
    if (!grip || !img) return;
    const r = parseFloat(img.style.borderRadius || '0') || 0;
    // Position relative to the figure (which contains the img). Use
    // the image's offset within the figure so the grip lands on the
    // image edge regardless of figure padding.
    const left = img.offsetLeft + Math.max(8, r);
    const top  = img.offsetTop  + Math.max(8, r);
    grip.style.left = `${left}px`;
    grip.style.top  = `${top}px`;
  }

  /** Drag the radius grip diagonally — distance from the image's
   *  top-left corner becomes the new corner-radius value. */
  private startRadiusDrag(ev: MouseEvent): void {
    const figure = this.selectedFigure(); if (!figure) return;
    const img = figure.querySelector('img') as HTMLImageElement | null;
    if (!img) return;
    ev.preventDefault();
    ev.stopPropagation();
    const figureRect = figure.getBoundingClientRect();
    const cornerX = figureRect.left + img.offsetLeft;
    const cornerY = figureRect.top  + img.offsetTop;
    const max = Math.min(img.offsetWidth, img.offsetHeight) / 2;

    const onMove = (m: MouseEvent) => {
      const dx = Math.max(0, m.clientX - cornerX);
      const dy = Math.max(0, m.clientY - cornerY);
      const r  = Math.round(Math.max(0, Math.min(max, Math.min(dx, dy))));
      this.designCornerRadius.set(r);
      // Radius lives on the img only — keep the figure rectangular.
      img.style.borderRadius = `${r}px`;
      figure.style.removeProperty('border-radius');
      figure.classList.toggle('re-has-radius', r > 0);
      this.showRadiusChip(r);
      this.positionRadiusGrip(figure);
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      this.emit();
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  /** Mouse-down on a handle starts a drag. Bound listeners run on the
   *  document so the user can keep dragging past the figure's edges
   *  without losing the resize. */
  private wiredCellHandles = new WeakSet<HTMLElement>();

  /** Drag-to-swap handler for the cell drag-handle (⋯) button. The
   *  user grabs a column's handle and drops it over another column's
   *  area — the two columns swap places (or the dragged one slots
   *  in at the drop target's position). Works for 2+ columns; bails
   *  out silently in 1-column banners. */
  private startColumnDrag(ev: MouseEvent, cell: HTMLElement): void {
    ev.preventDefault();
    ev.stopPropagation();
    const inner = cell.closest('.re-banner-inner') as HTMLElement | null;
    if (!inner) return;
    const allCells = Array.from(inner.querySelectorAll<HTMLElement>(':scope > .re-banner-cell'));
    if (allCells.length < 2) return;

    cell.classList.add('is-dragging-cell');
    document.body.style.cursor = 'grabbing';

    const findTarget = (m: MouseEvent): HTMLElement | null => {
      const el = document.elementFromPoint(m.clientX, m.clientY) as HTMLElement | null;
      const t  = el?.closest('.re-banner-cell') as HTMLElement | null;
      return t && t !== cell && allCells.includes(t) ? t : null;
    };

    const onMove = (m: MouseEvent) => {
      const target = findTarget(m);
      allCells.forEach((c) => c.classList.toggle('is-drop-target', c === target));
    };
    const onUp = (m: MouseEvent) => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      cell.classList.remove('is-dragging-cell');
      allCells.forEach((c) => c.classList.remove('is-drop-target'));
      document.body.style.cursor = '';

      const target = findTarget(m);
      if (target) {
        const cellIndex   = allCells.indexOf(cell);
        const targetIndex = allCells.indexOf(target);
        if (cellIndex < targetIndex) {
          inner.insertBefore(cell, target.nextSibling);
        } else {
          inner.insertBefore(cell, target);
        }
        this.emit();
      }
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  /** Drag handler for the column-edge markers on a section banner.
   *  Writes --ricos-internal-layout-width to the [data-resize-container]
   *  so the column narrows / widens. The wrapping section keeps its
   *  width:100% — only the inner column is affected. The column is
   *  centred via margin-inline:auto, so dragging either side toward the
   *  centre shrinks the column symmetrically by 2 * dx. */
  private startColWidthDrag(ev: MouseEvent, dir: 'w' | 'e'): void {
    const f = this.selectedFigure(); if (!f) return;
    if (!RichEditorComponent.isBannerSection(f)) return;
    const resizer = f.querySelector(':scope > .re-banner-backdrop > [data-resize-container]') as HTMLElement | null;
    if (!resizer) return;
    ev.preventDefault();
    ev.stopPropagation();
    f.classList.add('is-resizing');
    const startX = ev.clientX;
    const startW = resizer.getBoundingClientRect().width;
    const onMove = (m: MouseEvent) => {
      const dx = m.clientX - startX;
      // Symmetric shrink/grow: both edges move equally so the
      // centered column tracks the cursor. West drag right ⇒ narrower.
      const delta = dir === 'e' ? dx * 2 : -dx * 2;
      const w = Math.max(120, startW + delta);
      resizer.style.setProperty('--ricos-internal-layout-width', `${Math.round(w)}px`);
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      f.classList.remove('is-resizing');
      this.emit();
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  private startResize(ev: MouseEvent, dir: ResizeDir): void {
    const f = this.selectedFigure(); if (!f) return;
    ev.preventDefault();
    ev.stopPropagation();
    // Mark the figure as "actively dragging" — the .is-resizing class
    // is the hook for the heavier brand outline + ring shadow that
    // distinguishes live-drag from static-selected.
    f.classList.add('is-resizing');
    const startX = ev.clientX;
    const startY = ev.clientY;
    const rect   = f.getBoundingClientRect();
    const startW = rect.width;
    const startH = rect.height;
    const aspect = startW / Math.max(1, startH);
    // Corner drags maintain aspect ratio; edge drags free one axis.
    const isCorner = dir.length === 2;

    // Drop any preset size (Compact/Standard/Extended/Original) the
    // moment the user starts dragging — manual resize implies the
    // figure should follow the cursor, not snap back to a preset.
    f.classList.remove('re-size-compact', 're-size-standard', 're-size-extended', 're-size-original');

    // Section-banner resize semantics (layout model — vertical only):
    //   - Bottom drag (s) → writes height to the .re-banner-backdrop
    //     (the colored layer). The section auto-sizes around it so
    //     the handle always sits on the backdrop's actual bottom edge.
    //   - No left/right/top handles on banners.
    // Legacy figures keep the original full-direction resize.
    const isSectionBanner = RichEditorComponent.isBannerSection(f);
    const heightTarget: HTMLElement = isSectionBanner
      ? (f.querySelector(':scope > .re-banner-backdrop') as HTMLElement | null) ?? f
      : f;
    const startTargetH = isSectionBanner
      ? heightTarget.getBoundingClientRect().height
      : startH;

    // Lock the image to fill the figure with object-fit:cover. The
    // image's intrinsic `height: auto` would otherwise ignore any
    // vertical drag, leaving the figure box short while the image
    // kept its natural height (or vice-versa). With `cover` the
    // image always matches the figure's current size — vertical
    // edge drags actually trim / extend the visible area.
    const innerImg = f.querySelector('img') as HTMLImageElement | null;
    if (innerImg) {
      innerImg.style.width = '100%';
      innerImg.style.height = '100%';
      innerImg.style.objectFit = 'cover';
      innerImg.style.display = 'block';
    }

    const onMove = (m: MouseEvent) => {
      const dx = m.clientX - startX;
      const dy = m.clientY - startY;

      if (isSectionBanner) {
        // layout model — vertical-only resize. Bottom drag adjusts the
        // colored backdrop's height; everything else is ignored.
        // Minimum is the tallest column's natural content height plus
        // the backdrop's top/bottom padding wells, so dragging shorter
        // never clips a column — the banner can never be smaller than
        // its tallest column needs.
        if (dir === 's') {
          const minH = this.minBannerBackdropHeight(f, heightTarget);
          const targetH = Math.max(minH, startTargetH + dy);
          heightTarget.style.setProperty('height', `${Math.round(targetH)}px`, 'important');
        }
        this.refreshFigureToolbar();
        return;
      }

      // ── Legacy / image-figure resize (unchanged) ──────────────────
      let w = startW;
      let h = startH;
      if (dir.includes('e')) w = startW + dx;
      if (dir.includes('w')) w = startW - dx;
      if (dir.includes('s')) h = startH + dy;
      if (dir.includes('n')) h = startH - dy;
      if (isCorner) {
        h = Math.max(40, w / aspect);
      }
      w = Math.max(60, w);
      h = Math.max(40, h);
      f.style.setProperty('width', `${Math.round(w)}px`, 'important');
      f.style.setProperty('max-width', 'none', 'important');
      if (isCorner) {
        f.style.removeProperty('height');
      } else if (dir === 'n' || dir === 's') {
        f.style.setProperty('height', `${Math.round(h)}px`, 'important');
      }
      this.positionResizeHandles(f);
      this.refreshFigureToolbar();
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      // Drop the live-drag class so the figure reverts to the static
      // "selected" outline once the user releases the mouse.
      f.classList.remove('is-resizing');
      // Gallery width changed → re-pack any width-dependent layout.
      if (f.classList.contains('re-embed-figure--gallery')) {
        const g = f.querySelector('.re-gallery') as HTMLElement | null;
        this.layoutGalleryMasonry(g);
        this.layoutGalleryCollage(g);
      }
      this.emit();
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  /** Recompute the toolbar's position relative to the surface. */
  private refreshFigureToolbar(): void {
    const figure = this.selectedFigure();
    const editable = this.editable?.nativeElement;
    if (!figure || !editable) { this.figureToolbar.set({ show: false, top: 0, left: 0 }); return; }
    const surfaceRect = editable.getBoundingClientRect();
    const fRect = figure.getBoundingClientRect();
    const TB_H = 46;
    // Preferred spot: a few px below the figure. But CLAMP to the viewport so
    // the toolbar stays reachable even when the figure is taller than the
    // screen — pin it to the viewport bottom (or top if the figure is
    // scrolled above). Recomputed on scroll (onWindowScrollForToolbar).
    let vpTop = fRect.bottom + 8;
    const maxVp = window.innerHeight - TB_H - 12;
    if (vpTop > maxVp) vpTop = maxVp;
    if (vpTop < 12)    vpTop = 12;
    const top  = vpTop - surfaceRect.top;
    const left = fRect.left - surfaceRect.left + (fRect.width / 2);
    this.figureToolbar.set({ show: true, top, left });
  }

  /** Re-clamp the figure toolbar to the viewport as the page scrolls (rAF
   *  throttled). Only active while a figure is selected. */
  private toolbarScrollRaf = 0;
  private onWindowScrollForToolbar = (): void => {
    if (!this.selectedFigure() || this.toolbarScrollRaf) return;
    this.toolbarScrollRaf = requestAnimationFrame(() => { this.toolbarScrollRaf = 0; this.refreshFigureToolbar(); });
  };

  /** True when the selected figure renders a single <img> (vs gallery
   *  / video). Writable signal for the same reason as isBannerFigure
   *  — classList mutations would otherwise be invisible to Angular. */
  isImageFigure = signal<boolean>(false);
  isGalleryFigure = signal<boolean>(false);

  // ─── Custom HTML block ──────────────────────────────────────────────
  /** True when the selected figure is a Custom HTML block (renders raw
   *  HTML the user can edit). */
  isHtmlFigure = signal<boolean>(false);
  /** True while the selected HTML block shows its code editor (textarea)
   *  instead of the rendered preview — WordPress-style HTML/Preview toggle. */
  htmlCodeMode = signal<boolean>(false);

  /** Toggle a Custom HTML block between Preview (rendered) and HTML
   *  (an editable <textarea> of the raw markup). */
  toggleHtmlMode(): void {
    const f = this.selectedFigure();
    if (!f || !this.isHtmlFigure()) return;
    if (this.htmlCodeMode()) { this.exitHtmlCodeMode(f); return; }
    const render = f.querySelector('.re-html-render') as HTMLElement | null;
    if (!render) return;
    // Swap in a transient code textarea pre-filled with the current markup.
    const ta = document.createElement('textarea');
    ta.className = 're-html-code';
    ta.setAttribute('spellcheck', 'false');
    ta.value = render.innerHTML.trim();
    f.insertBefore(ta, render);
    f.classList.add('is-html-editing');
    this.htmlCodeMode.set(true);
    queueMicrotask(() => { ta.focus(); this.positionResizeHandles(f); });
  }

  /** Commit the code textarea back into the rendered preview and drop it. */
  private exitHtmlCodeMode(f: HTMLElement): void {
    const ta = f.querySelector('textarea.re-html-code') as HTMLTextAreaElement | null;
    const render = f.querySelector('.re-html-render') as HTMLElement | null;
    if (ta && render) render.innerHTML = ta.value;
    ta?.remove();
    f.classList.remove('is-html-editing');
    this.htmlCodeMode.set(false);
    this.emit();
    queueMicrotask(() => this.positionResizeHandles(f));
  }

  // ─── Gallery panel state (shared <app-re-gallery-panel>) ───────────
  galleryPanelOpen = signal<boolean>(false);
  galleryConfig    = signal<GalleryConfig>({ ...DEFAULT_GALLERY_CONFIG });
  galleryImages    = signal<GalleryImage[]>([]);
  galleryPanelOffset = signal<{ x: number; y: number }>({ x: 0, y: 0 });
  /** Fixed (viewport) position captured once when the gallery panel
   *  opens. Stays put while the gallery resizes — the panel is NOT
   *  re-anchored to the toolbar (which moves as the figure grows). */
  galleryPanelPos = signal<{ top: number; left: number } | null>(null);
  /** Host hook: open the media library to append images to the
   *  selected gallery. The host calls appendGalleryImages() with the
   *  picked URLs. Emits the gallery figure so the host has context. */
  galleryAddImages = output<HTMLElement>();

  toggleFigMenu(ev: Event, key: 'size' | 'align' | 'link' | 'settings' | 'design' | 'valign' | 'more'): void {
    ev.preventDefault();
    ev.stopPropagation();
    const next = this.figMenu() === key ? null : key;
    // Seed popover state from the selected figure when opening so the
    // controls show the figure's current values, not stale defaults.
    if (next === 'link')     this.seedLinkState();
    if (next === 'settings') this.seedSettingsState();
    if (next === 'design')   this.seedDesignState();
    this.figMenu.set(next);
  }

  private getFigureImg(): HTMLImageElement | null {
    return (this.selectedFigure()?.querySelector('img') as HTMLImageElement | null) ?? null;
  }

  /** Minimum allowed height for a banner backdrop during south-handle
   *  drag — the tallest column's natural (scroll) height plus the
   *  backdrop's own top + bottom padding. Returned in CSS pixels so
   *  the caller can clamp the dragged height directly. */
  private minBannerBackdropHeight(section: HTMLElement, backdrop: HTMLElement): number {
    // Backdrop padding pulled live from computed style — banners can
    // be configured with arbitrary vertical wells.
    const cs = getComputedStyle(backdrop);
    const padTop = parseFloat(cs.paddingTop) || 0;
    const padBottom = parseFloat(cs.paddingBottom) || 0;
    const cells = section.querySelectorAll<HTMLElement>(
      ':scope > .re-banner-backdrop > .re-banner-resizer > .re-banner-inner > .re-banner-cell',
    );
    let tallest = 40; // floor matches the prior hard-coded minimum
    cells.forEach((c) => { tallest = Math.max(tallest, c.scrollHeight); });
    return tallest + padTop + padBottom;
  }

  private seedLinkState(): void {
    const f = this.selectedFigure(); if (!f) return;
    // The Section picker needs the current heading list regardless of
    // which kind ends up selected.
    this.scanLinkSections();
    const a = f.querySelector('a[href]') as HTMLAnchorElement | null;
    if (a) {
      const href = a.getAttribute('href') ?? '';
      this.linkUrl.set(href);
      this.linkNewTab.set(a.target === '_blank');
      const rel = (a.getAttribute('rel') ?? '').split(/\s+/);
      this.linkNoReferrer.set(rel.includes('noreferrer'));
      this.linkNoFollow.set(rel.includes('nofollow'));
      // Prefer an explicit persisted kind; else infer from the href
      // (a real `#anchor` ⇒ section, anything else ⇒ web).
      const savedKind = a.dataset['linkKind'] as
        'web' | 'section' | 'page' | 'blog' | 'dynamic' | undefined;
      this.linkKind.set(
        savedKind ?? ((href.length > 1 && href.startsWith('#')) ? 'section' : 'web'),
      );
    } else {
      this.linkUrl.set('');
      this.linkNewTab.set(true);
      this.linkNoReferrer.set(true);
      this.linkNoFollow.set(false);
      this.linkKind.set('web');
    }
  }

  private seedSettingsState(): void {
    const img = this.getFigureImg();
    if (!img) return;
    this.imageAlt.set(img.getAttribute('alt') ?? '');
    this.imageDecorative.set(img.getAttribute('role') === 'presentation');
    const f = this.selectedFigure();
    this.imageClickExpand.set(f?.dataset['clickExpand'] === 'true');
    this.imageAllowDownload.set(f?.dataset['allowDownload'] === 'true');
  }

  private seedDesignState(): void {
    const img = this.getFigureImg();
    if (!img) return;
    const bw = parseInt(img.style.borderWidth || '0', 10);
    const cr = parseInt(img.style.borderRadius || '0', 10);
    this.designBorderWidth.set(Number.isFinite(bw) ? bw : 0);
    this.designCornerRadius.set(Number.isFinite(cr) ? cr : 0);
    // Read back the existing border color so the picker shows what's
    // currently applied instead of a stale default each open.
    const parsed = parseColor(img.style.borderColor);
    if (parsed) {
      this.designBorderColor.set(parsed.hex);
      this.designBorderOpacity.set(Math.round(parsed.alpha * 100));
    } else {
      this.designBorderColor.set('#000000');
      this.designBorderOpacity.set(100);
    }
  }

  /** Recompose `rgba(...)` border-color from the current colour + opacity
   *  and push it onto the img. Called whenever either input changes. */
  private applyBorderColor(): void {
    const img = this.getFigureImg(); if (!img) return;
    const w = this.designBorderWidth();
    if (w <= 0) return; // No visible border yet — colour will pick up when width > 0.
    const { r, g, b } = hexToRgb(this.designBorderColor());
    const a = Math.max(0, Math.min(1, this.designBorderOpacity() / 100));
    img.style.borderColor = `rgba(${r},${g},${b},${a})`;
    this.emit();
  }

  onDesignBorderColor(hex: string): void {
    this.designBorderColor.set(hex || '#000000');
    this.applyBorderColor();
  }
  onDesignBorderOpacity(v: number): void {
    const op = Math.max(0, Math.min(100, Number(v) || 0));
    this.designBorderOpacity.set(op);
    this.applyBorderColor();
  }

  /** Wrap (or unwrap) the figure's <img> in an <a href>. Empty URL
   *  removes any existing link. */
  applyLink(): void {
    const f = this.selectedFigure(); if (!f) return;
    const img = f.querySelector('img'); if (!img) return;
    const url = this.linkUrl().trim();
    const existing = img.closest('a[href]') as HTMLAnchorElement | null;

    if (!url) {
      // Unwrap any existing <a> wrapping the image.
      if (existing) {
        const parent = existing.parentNode!;
        parent.insertBefore(img, existing);
        parent.removeChild(existing);
      }
      this.figMenu.set(null);
      this.emit();
      return;
    }

    const rel = [
      this.linkNoReferrer() ? 'noreferrer' : '',
      this.linkNoFollow()   ? 'nofollow'   : '',
      this.linkSponsored()  ? 'sponsored'  : '',
      this.linkNewTab()     ? 'noopener'   : '',
    ].filter(Boolean).join(' ');

    if (existing) {
      existing.setAttribute('href', url);
      existing.dataset['linkKind'] = this.linkKind();
      if (this.linkNewTab()) existing.setAttribute('target', '_blank'); else existing.removeAttribute('target');
      if (rel) existing.setAttribute('rel', rel); else existing.removeAttribute('rel');
    } else {
      const a = document.createElement('a');
      a.setAttribute('href', url);
      a.dataset['linkKind'] = this.linkKind();
      if (this.linkNewTab()) a.setAttribute('target', '_blank');
      if (rel) a.setAttribute('rel', rel);
      img.parentNode!.insertBefore(a, img);
      a.appendChild(img);
    }
    this.figMenu.set(null);
    this.emit();
  }

  /** Live-update the image's border width as the user drags / types. */
  onDesignBorderWidth(v: number): void {
    const width = Math.max(0, Math.min(32, Number(v) || 0));
    this.designBorderWidth.set(width);
    const img = this.getFigureImg(); if (!img) return;
    img.style.borderWidth = `${width}px`;
    img.style.borderStyle = width > 0 ? 'solid' : '';
    img.style.borderColor = width > 0 ? '#0f172a' : '';
    this.emit();
  }

  /** Live-update the image's corner radius. Sets the value on BOTH
   *  the img AND the figure (with overflow:hidden via the
   *  re-has-radius class) so the rounding is actually visible —
   *  setting it on the img alone gets clobbered when the figure
   *  doesn't clip its overflow. The chip + grip update in sync. */
  private radiusChipTimer: any = null;
  onDesignCornerRadius(v: number): void {
    const radius = Math.max(0, Math.min(999, Number(v) || 0));
    this.designCornerRadius.set(radius);
    const f = this.selectedFigure();
    const img = this.getFigureImg();
    // Radius is an IMAGE property — the figure boundary stays
    // rectangular so the caption underneath sits cleanly below the
    // rounded image, not inside an oddly-curved container.
    if (img) img.style.borderRadius = `${radius}px`;
    if (f) {
      f.style.removeProperty('border-radius');
      f.classList.toggle('re-has-radius', radius > 0);
      this.positionRadiusGrip(f);
    }
    this.showRadiusChip(radius);
    this.emit();
  }

  private showRadiusChip(value: number): void {
    const f = this.selectedFigure(); if (!f) return;
    let chip = f.querySelector('.re__radiusChip') as HTMLElement | null;
    if (!chip) {
      chip = document.createElement('div');
      chip.className = 're__radiusChip';
      chip.setAttribute('contenteditable', 'false');
      f.appendChild(chip);
    }
    chip.textContent = `Radius ${value}`;
    chip.classList.add('is-visible');
    if (this.radiusChipTimer) clearTimeout(this.radiusChipTimer);
    this.radiusChipTimer = setTimeout(() => {
      const c = this.selectedFigure()?.querySelector('.re__radiusChip');
      if (c) c.remove();
    }, 900);
  }

  // ─── Banner mode ───
  /** True when the selected figure has the re-banner class. Held as
   *  a writable signal (not a computed off classList) because
   *  classList mutations don't trigger Angular's change detection —
   *  the computed would only re-run when selectedFigure() itself
   *  swaps. We update this manually in selectFigure / toggleBanner /
   *  clearFigureSelection so the toolbar variant flips instantly. */
  isBannerFigure = signal<boolean>(false);

  toggleBanner(): void {
    const f = this.selectedFigure(); if (!f) return;

    // Three branches:
    //   1. New section-banner → convert back to image-figure (extract bgImage).
    //   2. Legacy figure-banner → revert in-place (existing class-flip path).
    //   3. Plain image figure → convert to a new section-banner.
    if (RichEditorComponent.isBannerSection(f)) {
      this.sectionBannerToImageFigure(f);
    } else if (RichEditorComponent.isBannerEl(f) && f.tagName === 'FIGURE') {
      this.revertLegacyFigureBanner(f);
    } else if (this.isImageFigure()) {
      this.imageFigureToSectionBanner(f);
    } else {
      return;
    }

    this.emit();
    // After conversion, `selectedFigure()` points at whichever element
    // is now selected (could be a brand-new section). Re-read it before
    // touching resize handles and panel state.
    const after = this.selectedFigure();
    if (after) {
      this.removeResizeHandles(after);
      this.attachResizeHandles(after);
    }
    // Flip the open panel to the matching kind so the user doesn't
    // have to deselect + reselect to see the right tab.
    const open = this.figPanel();
    if (open && after) {
      const isBanner = RichEditorComponent.isBannerEl(after);
      if (isBanner && (open === 'settings' || open === 'design')) {
        this.openFigPanel('banner-design');
      } else if (!isBanner && (open === 'banner-design' || open === 'banner-layout')) {
        this.openFigPanel('settings');
      }
    }
    queueMicrotask(() => this.refreshFigureToolbar());
  }

  /** Revert a legacy figure-banner back to an image-figure in place.
   *  Pulls off the banner classes + overlay; leaves the original <img>
   *  intact. */
  private revertLegacyFigureBanner(f: HTMLElement): void {
    f.classList.remove('re-banner', 're-banner-vtop', 're-banner-vmid', 're-banner-vbot');
    f.querySelectorAll('.re-banner-overlay').forEach(o => o.remove());
    f.style.removeProperty('width');
    f.style.removeProperty('max-width');
    f.style.removeProperty('height');
    this.isBannerFigure.set(false);
  }

  /** Convert a plain image-figure into the new `<section class="re-banner">`
   *  shape. The figure is replaced wholesale; the original image's `src`
   *  carries forward as the banner's `bgImage`. */
  private imageFigureToSectionBanner(f: HTMLElement): void {
    const img = f.querySelector('img') as HTMLImageElement | null;
    const src = img?.getAttribute('src') ?? '';

    const section = this.buildBannerScaffold();
    f.replaceWith(section);

    // Seed banner state for the new section + persist via dataset.
    this.bannerVAlign.set('top');
    this.bannerBgKind.set('image');
    this.bannerBgShow.set(true);
    if (src && !this.bannerBgImage()) this.bannerBgImage.set(src);

    // Promote the new section to the active selection so subsequent
    // calls (applyBannerStyles, toolbar refresh) target it.
    this.selectedFigure.set(section);
    this.isImageFigure.set(false);
    this.isBannerFigure.set(true);
    section.classList.add('is-selected');

    this.applyBannerStyles();
  }

  /** Monotonic counter for unique cell ids. Each cell gets a stable
   *  `data-layout-cell="cell-<n>"` so the structural drag-handle's
   *  `data-layout-cell-handle` can reference it by id (matches the
   *  Ricos contract). The counter is process-local — saved markup
   *  retains its ids; new cells get fresh ones from this counter. */
  private cellIdCounter = 0;
  private genCellId(): string { return `cell-${Date.now().toString(36)}-${++this.cellIdCounter}`; }

  /** Scope id for a banner's @container rule. Stored on the wrapper
   *  as `data-layout-scope="banner-<id>-<bp>-STACK"` — the trailing
   *  breakpoint lets the inline <style> address its own scope without
   *  cross-banner leakage. */
  private bannerScopeCounter = 0;
  private genBannerScopeBase(): string { return `banner-${Date.now().toString(36)}-${++this.bannerScopeCounter}`; }
  /** Compose the scope value from a stable base id and the current
   *  breakpoint. Both the data-attribute and the inline <style>'s
   *  selector use this exact string. */
  private bannerScopeValue(base: string, bp: number): string { return `${base}-${bp}-STACK`; }

  /** Render the @container rule that applies below the breakpoint.
   *  Two modes (driven by `bannerBehavior`):
   *    - stacked    → collapse to one column (minmax(0,1fr)), hide
   *                   the cell drag-handles. Standard "Stack".
   *    - horizontal → keep columns side-by-side but use
   *                   repeat(auto-fit, minmax(120px, 1fr)) so they
   *                   shrink and wrap onto multiple rows as needed
   *                   ("Wrap"). */
  private bannerStackRule(scope: string, bp: number, behavior: 'stacked' | 'horizontal' = 'stacked'): string {
    if (behavior === 'horizontal') {
      return (
        `@container (width < ${bp}px) {`
        + ` [data-layout-scope="${scope}"] [data-layout-container] {`
        +   ' --ricos-internal-layout-column-template: repeat(auto-fit, minmax(120px, 1fr)) !important;'
        +   ' --ricos-internal-layout-gap: 8px !important;'
        + ' }'
        + ' }'
      );
    }
    return (
      `@container (width < ${bp}px) {`
      + ` [data-layout-scope="${scope}"] [data-layout-container] {`
      +   ' --ricos-internal-layout-column-template: minmax(0, 1fr) !important;'
      +   ' --ricos-internal-layout-gap: 8px !important;'
      + ' }'
      + ` [data-layout-scope="${scope}"] .re-banner-cell-handle-wrap { display: none !important; }`
      + ' }'
    );
  }

  /** Build a single `.re-banner-cell` matching the Ricos data-layout
   *  shape: outer `[data-layout-cell]`, structural handle button in a
   *  contenteditable=false wrapper, and an editable
   *  `[data-layout-cell-content]` wrapper that holds the user's text.
   *  The `.re-banner-cell-handle` class is preserved so existing
   *  selection / hover CSS still targets the handle. */
  private buildBannerCell(id?: string): HTMLElement {
    const cellId = id ?? this.genCellId();
    const cell = document.createElement('div');
    cell.className = 're-banner-cell';
    cell.setAttribute('data-layout-cell', cellId);

    // Structural handle — wrapped in a contenteditable=false div so
    // the button never participates in the inner container's editable
    // tree. The kebab-dots SVG matches the prior transient handle so
    // the visual stays identical.
    const handleWrap = document.createElement('div');
    handleWrap.className = 're-banner-cell-handle-wrap';
    handleWrap.setAttribute('contenteditable', 'false');
    const handleBtn = document.createElement('button');
    handleBtn.type = 'button';
    handleBtn.className = 're-banner-cell-handle';
    handleBtn.setAttribute('data-layout-cell-handle', cellId);
    handleBtn.setAttribute('aria-label', 'Drag column');
    handleBtn.innerHTML =
      '<svg viewBox="0 0 18 18" width="14" height="14" fill="currentColor" aria-hidden="true">' +
      '<circle cx="6" cy="9" r="1"/><circle cx="9" cy="9" r="1"/><circle cx="12" cy="9" r="1"/>' +
      '</svg>';
    handleWrap.appendChild(handleBtn);

    const content = document.createElement('div');
    content.className = 're-banner-cell-content';
    content.setAttribute('data-layout-cell-content', '');
    const p = document.createElement('p');
    p.textContent = 'Add your text';
    content.appendChild(p);

    cell.appendChild(handleWrap);
    cell.appendChild(content);
    return cell;
  }

  /** Build an empty 5-level banner scaffold (wrapper → backdrop →
   *  resizer → inner → cell, plus the 4 sibling resize handles).
   *  Used by both `insertBanner()` and `imageFigureToSectionBanner()`
   *  so the two creation paths produce identical markup. */
  private buildBannerScaffold(): HTMLElement {
    // Outer layout wrapper — Ricos's `data-layout-wrapper` is the
    // anchor for the backdrop/cell-padding CSS variables. The
    // `.re-banner` class is kept so selection / hover / handle CSS
    // still targets it.
    const section = document.createElement('section');
    section.className = 're-banner re-banner-vmid';
    section.setAttribute('contenteditable', 'false');
    section.setAttribute('data-layout-wrapper', '');
    section.setAttribute('data-layout-banner', 'true');
    section.setAttribute('data-breakout', 'fullWidth');

    // Per-banner @container scope — a stable base id is generated
    // once at scaffold time and combined with the active breakpoint
    // on every applyBannerStyles() so the inline <style> rule can
    // address only this banner without touching siblings on the page.
    const scopeBase = this.genBannerScopeBase();
    section.dataset['scopeBase'] = scopeBase;
    const bp = this.bannerBreakpoint();
    section.setAttribute('data-layout-scope', this.bannerScopeValue(scopeBase, bp));

    // Inline <style> with the @container rule — saved to HTML so the
    // responsive collapse persists when the banner is reloaded.
    const styleEl = document.createElement('style');
    styleEl.setAttribute('data-banner-stack', '');
    styleEl.textContent = this.bannerStackRule(section.getAttribute('data-layout-scope')!, bp, this.bannerBehavior());
    section.appendChild(styleEl);

    // Level 2 — backdrop (carries the section background + the
    // top/bottom padding wells). `data-breakout="normal"` constrains
    // the inner content to the editor's reading column even though
    // the wrapper is full-width.
    const backdrop = document.createElement('div');
    backdrop.className = 're-banner-backdrop';
    backdrop.setAttribute('contenteditable', 'false');
    backdrop.setAttribute('data-breakout', 'normal');

    // Level 3 — resize container. The Ricos --ricos-internal-layout-width
    // var drives its max-width; we default to 100% so the banner spans
    // the column. The left/right resize handles live INSIDE this
    // container (sibling of the inner grid), matching the contract.
    const resizer = document.createElement('div');
    resizer.className = 're-banner-resizer';
    resizer.setAttribute('contenteditable', 'false');
    resizer.setAttribute('data-resize-container', '');
    resizer.style.setProperty('--ricos-internal-layout-width', '100%');

    // Level 4 — the grid container ([data-layout-container]). This is
    // where the column-template / gap / background image vars live.
    const inner = document.createElement('div');
    inner.className = 're-banner-inner';
    inner.setAttribute('contenteditable', 'true');
    inner.setAttribute('data-layout-container', '');

    // Level 5 — at least one cell. Subsequent cells get added by
    // setBannerColumns(2) / insertColumn().
    const cell = this.buildBannerCell();
    inner.appendChild(cell);
    resizer.appendChild(inner);
    backdrop.appendChild(resizer);
    section.appendChild(backdrop);

    // Bottom handle — the ONLY resize affordance on a banner (
    // model: banners are resizable vertically only, via this pill).
    // Dragging it changes the backdrop's height so the colored area
    // shrinks / grows with the cursor.
    const bottomHandle = document.createElement('span');
    bottomHandle.className = 're-banner-handle re-banner-handle--bottom';
    bottomHandle.setAttribute('contenteditable', 'false');
    bottomHandle.setAttribute('data-dir', 'bottom');
    bottomHandle.setAttribute('data-resize-handle', 'bottom');
    bottomHandle.setAttribute('aria-label', 'Resize banner height');
    section.appendChild(bottomHandle);

    // Left + right column resize handles — circles at vertical centre
    // with thin guide lines spanning the column's height. Placed as
    // children of the inner-grid so they anchor to the column's
    // left/right edges. Dragging adjusts the column width via
    // --ricos-internal-layout-width on the resize-container (the
    // CSS already consumes this var for max-width).
    (['left', 'right'] as const).forEach((dir) => {
      const m = document.createElement('span');
      m.className = `re-banner-marker re-banner-marker--${dir}`;
      m.setAttribute('contenteditable', 'false');
      m.setAttribute('aria-hidden', 'true');
      m.setAttribute('data-dir', dir);
      m.setAttribute('data-resize-handle', dir);
      inner.appendChild(m);
    });
    return section;
  }

  /** Convert a section-banner back to a plain image-figure. Recovers
   *  the image URL from three places, in order:
   *    1. `data-bg-image` on the section (canonical persisted source)
   *    2. The live `bannerBgImage()` signal (in-memory state)
   *    3. The computed `--re-banner-backdrop-image` CSS var (fallback
   *       when the dataset got out of sync — strips the surrounding
   *       `url("...")` wrapper). */
  private sectionBannerToImageFigure(section: HTMLElement): void {
    let src = section.dataset['bgImage'] || this.bannerBgImage() || '';
    if (!src) {
      try {
        const cssUrl = getComputedStyle(section).getPropertyValue('--re-banner-backdrop-image').trim();
        const m = /^url\(\s*"?([^"\)]*?)"?\s*\)$/.exec(cssUrl);
        if (m && m[1]) src = m[1];
      } catch { /* getComputedStyle may throw in detached subtrees */ }
    }

    const figure = document.createElement('figure');
    figure.className = 're-embed-figure re-embed-figure--image re-size-standard re-align-center';
    figure.setAttribute('contenteditable', 'false');

    if (src) {
      const img = document.createElement('img');
      img.setAttribute('src', src);
      img.setAttribute('alt', '');
      img.style.display = 'block';
      img.style.width = '100%';
      img.style.height = 'auto';
      figure.appendChild(img);
    }

    section.replaceWith(figure);

    this.selectedFigure.set(figure);
    this.isImageFigure.set(true);
    this.isBannerFigure.set(false);
    figure.classList.add('is-selected');
  }

  setBannerVAlign(pos: 'top' | 'middle' | 'bottom'): void {
    const f = this.selectedFigure(); if (!f) return;
    f.classList.remove('re-banner-vtop', 're-banner-vmid', 're-banner-vbot');
    const cls = pos === 'middle' ? 're-banner-vmid' : pos === 'bottom' ? 're-banner-vbot' : 're-banner-vtop';
    f.classList.add(cls);
    this.bannerVAlign.set(pos);
    this.figMenu.set(null);
    this.emit();
  }

  addBannerColumn(): void {
    const f = this.selectedFigure(); if (!f) return;
    // Prefer the new `.re-banner-inner` container (5-level scaffold);
    // fall back to the legacy `.re-banner-overlay` (figure-banner) for
    // older saved content.
    const inner = f.querySelector('.re-banner-inner') as HTMLElement | null;
    const overlay = inner ?? (f.querySelector('.re-banner-overlay') as HTMLElement | null);
    if (!overlay) return;
    const col = inner ? this.buildBannerCell() : Object.assign(
      document.createElement('div'),
      { className: 're-banner-col', innerHTML: '<p>Add your text</p>' },
    );
    overlay.appendChild(col as HTMLElement);
    // Auto-switch to 2-column layout so the new column actually
    // renders side-by-side instead of stacking under the first.
    if (this.bannerColumns() === 1) this.setBannerColumns(2);
    this.emit();
  }

  /** Read the figure's current banner-layout state into the signal
   *  mirror so the panel shows what's actually applied. */
  private seedBannerState(): void {
    const f = this.selectedFigure(); if (!f) return;
    const ds = f.dataset;
    const bgKind = (ds['bgKind'] as 'color' | 'gradient' | 'image' | undefined) ?? 'color';
    this.bannerBgShow.set(ds['bgShow'] !== 'false');
    this.bannerBgKind.set(bgKind);
    this.bannerBgColor.set(ds['bgColor']   || '#ffffff');
    this.bannerBgOpacity.set(num(ds['bgOpacity'], 100));
    this.bannerBgGradient.set(ds['bgGradient'] || 'linear-gradient(180deg, #32acc1 0%, #ffffff 100%)');
    this.bannerBgImage.set(ds['bgImage']   || '');
    this.bannerColumns.set((c => (c === 4 ? 4 : c === 3 ? 3 : c === 2 ? 2 : 1))(num(ds['cols'], 1)));
    const savedRatio = parseFloat(ds['colRatio'] ?? '');
    this.bannerColRatio.set(Number.isFinite(savedRatio) ? clamp(savedRatio, 0.15, 0.85) : 0.5);
    this.bannerColGap.set(num(ds['gap'], 20));
    this.bannerColPadX.set(num(ds['padX'], 0));
    this.bannerColPadY.set(num(ds['padY'], 18));
    // 4-edge values — prefer explicit padTop/Right/Bottom/Left; fall
    // back to seeding from the legacy padX (horizontal) / padY
    // (vertical) so older saved banners still look right.
    this.bannerColPadTop.set(num(ds['padTop'],    this.bannerColPadY()));
    this.bannerColPadRight.set(num(ds['padRight'],  this.bannerColPadX()));
    this.bannerColPadBottom.set(num(ds['padBottom'], this.bannerColPadY()));
    this.bannerColPadLeft.set(num(ds['padLeft'],   this.bannerColPadX()));
    this.bannerVMargin.set(num(ds['vMargin'], 50));
    this.bannerBreakpoint.set(num(ds['breakpoint'], 440));
    // Responsive behaviour — written by setBannerBehavior; seeded
    // here so the Layout tab's segmented toggle reflects what's
    // actually on the figure when it gets selected.
    const behavior = ds['behavior'] as 'stacked' | 'horizontal' | undefined;
    this.bannerBehavior.set(behavior === 'horizontal' ? 'horizontal' : 'stacked');
    // Column background
    this.colBgKind.set((ds['colBgKind'] as 'color' | 'image' | undefined) ?? 'color');
    this.colBgImage.set(ds['colBgImage'] || '');
    this.colImageOpacity.set(num(ds['colImgOpacity'], 100));
    this.colOverlayColor.set(ds['colOverlayColor'] || '#000000');
    this.colOverlayOpacity.set(num(ds['colOverlayOpacity'], 0));
    const colScaling = (ds['colImgScaling'] as 'cover' | 'contain' | 'fill' | 'tile' | undefined) || 'cover';
    this.colImageScaling.set(['cover','contain','fill','tile'].includes(colScaling) ? colScaling : 'cover');
    this.colImagePosition.set(ds['colImgPos'] || '5');
    this.colFillColor.set(ds['colFillColor']     || '#ffffff');
    this.colFillOpacity.set(num(ds['colFillOpacity'], 0));
    this.colBorderColor.set(ds['colBorderColor'] || '#000000');
    this.colBorderOpacity.set(num(ds['colBorderOpacity'], 0));
    this.colBorderWidth.set(num(ds['colBorderWidth'], 0));
    this.colCornerRadius.set(num(ds['colCornerRadius'], 0));
    const fullH = ds['colFullHeight'] === 'true' || f.classList.contains('is-full-height');
    this.colFullHeight.set(fullH);
    // Section image extras
    this.sectionImageOpacity.set(num(ds['imgOpacity'], 100));
    this.sectionOverlayColor.set(ds['overlayColor'] || '#000000');
    this.sectionOverlayOpacity.set(num(ds['overlayOpacity'], 0));
    const scaling = (ds['imgScaling'] as any) || 'cover';
    this.sectionImageScaling.set(['cover','contain','fill','tile'].includes(scaling) ? scaling : 'cover');
    this.sectionImagePosition.set(ds['imgPos'] || '5');
    this.applyBannerStyles();
  }

  /** Push the current banner-layout state to the figure as CSS vars
   *  + data-attrs. Every var is written to the root `section.re-banner`
   *  — CSS variable inheritance carries them down to `.re-banner-backdrop`
   *  (::before), `.re-banner-inner` (::before), and every `.re-banner-cell`
   *  child without any per-descendant queries. Dataset writes are
   *  unchanged — they round-trip through saved HTML and feed
   *  `seedBannerState()` on reload.
   *
   *  Legacy CSS-var names (`--re-banner-bg*`, `--re-col-*`, `--re-banner-cols`,
   *  `--re-banner-gap`, `--re-banner-pad-*`) are intentionally NOT written
   *  here — the new 5-level CSS targets the new var names only. The
   *  compat shim retained in the stylesheet keeps existing legacy
   *  figure-banners visible until they're re-saved into the new
   *  scaffold (at which point this function takes over for them too). */
  private applyBannerStyles(): void {
    const f = this.selectedFigure(); if (!f) return;

    // Shared maps reused by section + inner image controls.
    const sizeMap:  Record<string, string> = { cover: 'cover', contain: 'contain', fill: '100% 100%', tile: 'auto' };
    const posMap:   Record<string, string> = {
      '1': 'left top',   '2': 'center top',   '3': 'right top',
      '4': 'left center','5': 'center center','6': 'right center',
      '7': 'left bottom','8': 'center bottom','9': 'right bottom',
    };

    // Resolve the layout container (the `data-layout-container` div,
    // matching the editor's element model). When the markup is the new
    // 5-level scaffold we always have one; fall back to the section
    // itself for legacy figure-banners so the writes never blackhole.
    const inner = (f.querySelector('[data-layout-container]') as HTMLElement | null)
      ?? (f.querySelector('.re-banner-inner') as HTMLElement | null);

    // Each Ricos variable is written once on the element the Ricos
    // contract owns (backdrop / cell-padding → wrapper; column-template
    // / background / gap → container). The legacy `--re-banner-*` aliases
    // are mapped in CSS so old rules still work for one release.

    // ─── Backdrop layer (section background) ──────────────────────
    if (this.bannerBgShow()) {
      const kind = this.bannerBgKind();
      if (kind === 'color') {
        const { r, g, b } = hexToRgb(this.bannerBgColor());
        const a = Math.max(0, Math.min(1, this.bannerBgOpacity() / 100));
        f.style.setProperty('--ricos-internal-layout-backdrop-color', `rgba(${r},${g},${b},${a})`);
        f.style.setProperty('--ricos-internal-layout-backdrop-image-src', 'none');
      } else if (kind === 'gradient') {
        f.style.setProperty('--ricos-internal-layout-backdrop-color', 'transparent');
        f.style.setProperty('--ricos-internal-layout-backdrop-image-src', this.bannerBgGradient() || 'none');
      } else {
        f.style.setProperty('--ricos-internal-layout-backdrop-color', 'transparent');
        const bgUrl = this.bannerBgImage();
        f.style.setProperty('--ricos-internal-layout-backdrop-image-src', bgUrl ? `url("${bgUrl}")` : 'none');
      }
      f.dataset['bgShow'] = 'true';
    } else {
      f.style.setProperty('--ricos-internal-layout-backdrop-color', 'transparent');
      f.style.setProperty('--ricos-internal-layout-backdrop-image-src', 'none');
      f.dataset['bgShow'] = 'false';
    }
    f.style.setProperty('--ricos-internal-layout-backdrop-image-opacity',  String(this.sectionImageOpacity() / 100));
    f.style.setProperty('--ricos-internal-layout-backdrop-image-scaling',  sizeMap[this.sectionImageScaling()] ?? 'cover');
    f.style.setProperty('--ricos-internal-layout-backdrop-image-position', posMap[this.sectionImagePosition()] ?? 'center');
    // Backdrop top/bottom padding wells — calls this "Vertical
    // margins" in the panel. It adjusts the inset of the column inside
    // the banner (NOT the banner's outer margin). bannerVMargin is the
    // single source of truth; section margin-block is set to 0 below.
    const vmar = this.bannerVMargin();
    f.style.setProperty('--ricos-internal-layout-backdrop-padding-top',    `${vmar}px`);
    f.style.setProperty('--ricos-internal-layout-backdrop-padding-bottom', `${vmar}px`);

    // Dataset round-trip for the backdrop / section settings.
    f.dataset['bgKind']         = this.bannerBgKind();
    f.dataset['bgColor']        = this.bannerBgColor();
    f.dataset['bgOpacity']      = String(this.bannerBgOpacity());
    f.dataset['bgGradient']     = this.bannerBgGradient();
    f.dataset['bgImage']        = this.bannerBgImage();
    f.dataset['imgOpacity']     = String(this.sectionImageOpacity());
    f.dataset['overlayColor']   = this.sectionOverlayColor();
    f.dataset['overlayOpacity'] = String(this.sectionOverlayOpacity());
    f.dataset['imgScaling']     = this.sectionImageScaling();
    f.dataset['imgPos']         = this.sectionImagePosition();

    // ─── Inner layer (the `[data-layout-container]` grid) ─────────
    // The "Column background" panel paints the FILL on each cell
    // (so the cell's border-radius clips it). The Ricos contract var
    // --ricos-internal-layout-background-color is left transparent on
    // the inner grid; the actual fill goes to --re-cell-bg-color
    // which .re-banner-cell consumes for background-color/-image.
    const target = inner ?? f;
    target.style.setProperty('--ricos-internal-layout-background-color', 'transparent');
    target.style.setProperty('--ricos-internal-layout-background-image-src', 'none');
    if (this.colBgKind() === 'color') {
      const { r, g, b } = hexToRgb(this.colFillColor());
      const a = Math.max(0, Math.min(1, this.colFillOpacity() / 100));
      f.style.setProperty('--re-cell-bg-color', `rgba(${r},${g},${b},${a})`);
      f.style.setProperty('--re-cell-bg-image', 'none');
    } else {
      f.style.setProperty('--re-cell-bg-color', 'transparent');
      const colUrl = this.colBgImage();
      f.style.setProperty('--re-cell-bg-image', colUrl ? `url("${colUrl}")` : 'none');
    }
    f.style.setProperty('--re-cell-bg-image-opacity',  String(this.colImageOpacity() / 100));
    f.style.setProperty('--re-cell-bg-image-scaling',  sizeMap[this.colImageScaling()] ?? 'cover');
    f.style.setProperty('--re-cell-bg-image-position', posMap[this.colImagePosition()] ?? 'center');

    // Columns + gap — Ricos emits the full grid-template-columns
    // expression in `--ricos-internal-layout-column-template`.
    const cols = this.bannerColumns();
    const ratio = clamp(this.bannerColRatio(), 0.15, 0.85);
    const colsTrack = cols === 1
      ? 'minmax(0, 1fr)'
      : cols >= 3
        ? `repeat(${cols}, minmax(0, 1fr))`                 // 3/4 = equal tracks (no custom ratio)
        : `minmax(0, ${ratio.toFixed(3)}fr) minmax(0, ${(1 - ratio).toFixed(3)}fr)`;
    target.style.setProperty('--ricos-internal-layout-column-template', colsTrack);
    target.style.setProperty('--ricos-internal-layout-gap', `${this.bannerColGap()}px`);
    f.dataset['cols']     = String(cols);
    f.dataset['colRatio'] = ratio.toFixed(3);
    f.dataset['gap']      = String(this.bannerColGap());

    // Dataset round-trip for the inner / column settings.
    f.dataset['colBgKind']         = this.colBgKind();
    f.dataset['colBgImage']        = this.colBgImage();
    f.dataset['colImgOpacity']     = String(this.colImageOpacity());
    f.dataset['colOverlayColor']   = this.colOverlayColor();
    f.dataset['colOverlayOpacity'] = String(this.colOverlayOpacity());
    f.dataset['colImgScaling']     = this.colImageScaling();
    f.dataset['colImgPos']         = this.colImagePosition();
    f.dataset['colFillColor']      = this.colFillColor();
    f.dataset['colFillOpacity']    = String(this.colFillOpacity());
    f.dataset['colBorderColor']    = this.colBorderColor();
    f.dataset['colBorderOpacity']  = String(this.colBorderOpacity());
    f.dataset['colBorderWidth']    = String(this.colBorderWidth());
    f.dataset['colCornerRadius']   = String(this.colCornerRadius());

    // Column border / radius — written as CSS vars so .re-banner-cell
    // can pick them up. Previously the panel updated only the dataset
    // (no visual effect on new cells); now the vars actually drive
    // the cell's border + radius.
    const bWidth = clamp(this.colBorderWidth(), 0, 32);
    const bColorHex = this.colBorderColor();
    const bAlpha = clamp(this.colBorderOpacity(), 0, 100) / 100;
    if (bWidth > 0 && bColorHex && bAlpha > 0) {
      const { r, g, b } = hexToRgb(bColorHex);
      f.style.setProperty('--re-cell-border-color', `rgba(${r},${g},${b},${bAlpha})`);
      f.style.setProperty('--re-cell-border-width', `${bWidth}px`);
    } else {
      f.style.setProperty('--re-cell-border-color', 'transparent');
      f.style.setProperty('--re-cell-border-width', '0px');
    }
    f.style.setProperty('--re-cell-radius', `${clamp(this.colCornerRadius(), 0, 200)}px`);

    // ─── Cell layer (padding inside each `[data-layout-cell]`) ────
    f.style.setProperty('--ricos-internal-layout-cell-padding-top',    `${this.bannerColPadTop()}px`);
    f.style.setProperty('--ricos-internal-layout-cell-padding-right',  `${this.bannerColPadRight()}px`);
    f.style.setProperty('--ricos-internal-layout-cell-padding-bottom', `${this.bannerColPadBottom()}px`);
    f.style.setProperty('--ricos-internal-layout-cell-padding-left',   `${this.bannerColPadLeft()}px`);
    f.dataset['padX']      = String(this.bannerColPadX());
    f.dataset['padY']      = String(this.bannerColPadY());
    f.dataset['padTop']    = String(this.bannerColPadTop());
    f.dataset['padRight']  = String(this.bannerColPadRight());
    f.dataset['padBottom'] = String(this.bannerColPadBottom());
    f.dataset['padLeft']   = String(this.bannerColPadLeft());

    // ─── Section outer margin ─────────────────────────────────────
    // bannerVMargin is now routed to the BACKDROP padding (above),
    // not the section's outer margin. The section keeps a minimal
    // default block-margin so consecutive banners don't visually
    // collide. dataset still persists vMargin for round-trip.
    f.style.setProperty('--re-banner-margin', '0px');
    f.dataset['vMargin']    = String(this.bannerVMargin());
    f.dataset['breakpoint'] = String(this.bannerBreakpoint());

    // ─── Responsive @container rule — refresh scope + inline style
    // Each banner carries a stable `scopeBase` (generated by the
    // scaffold builder). Reloaded banners that pre-date step 3 won't
    // have one, so we mint one lazily here. The active breakpoint is
    // appended to make the scope value so the rule re-emits whenever
    // the breakpoint setter fires.
    if (RichEditorComponent.isBannerSection(f)) {
      let scopeBase = f.dataset['scopeBase'];
      if (!scopeBase) {
        scopeBase = this.genBannerScopeBase();
        f.dataset['scopeBase'] = scopeBase;
      }
      const bp = this.bannerBreakpoint();
      const scope = this.bannerScopeValue(scopeBase, bp);
      f.setAttribute('data-layout-scope', scope);
      let styleEl = f.querySelector<HTMLStyleElement>(':scope > style[data-banner-stack]');
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.setAttribute('data-banner-stack', '');
        f.appendChild(styleEl);
      }
      const nextRule = this.bannerStackRule(scope, bp, this.bannerBehavior());
      if (styleEl.textContent !== nextRule) styleEl.textContent = nextRule;
    }

    // Overlay layer — compose rgba from sectionOverlayColor +
    // sectionOverlayOpacity and write to --re-banner-overlay-color.
    // The CSS .re-banner-backdrop::after pseudo paints it above the
    // background image but below the cell content (z-index 1).
    const overlayHex = this.sectionOverlayColor();
    const overlayAlpha = clamp(this.sectionOverlayOpacity(), 0, 100) / 100;
    if (overlayHex && overlayAlpha > 0) {
      const { r, g, b } = hexToRgb(overlayHex);
      f.style.setProperty('--re-banner-overlay-color', `rgba(${r},${g},${b},${overlayAlpha})`);
    } else {
      f.style.setProperty('--re-banner-overlay-color', 'transparent');
    }
  }

  // Banner panel setters — each updates the mirror signal then
  // re-applies styles. Kept as one-liners so the template stays
  // readable and the side-effect is localised.
  setBannerBgShow(v: boolean): void { this.bannerBgShow.set(v); this.applyBannerStyles(); this.emit(); }
  setBannerBgKind(v: 'color' | 'gradient' | 'image'): void { this.bannerBgKind.set(v); this.applyBannerStyles(); this.emit(); }
  setBannerBgGradient(v: string): void { this.bannerBgGradient.set(v || ''); this.applyBannerStyles(); this.emit(); }
  setBannerBgColor(v: string): void {
    // Picker's "Clear all" emits an empty string — clear BOTH the
    // colour signal AND the opacity so the picker's [ngModel]
    // round-trip doesn't shove the old colour back in. Restore
    // opacity to 100 when the user picks a real colour next.
    if (v) {
      this.bannerBgColor.set(v);
      if (this.bannerBgOpacity() === 0) this.bannerBgOpacity.set(100);
    } else {
      this.bannerBgColor.set('');
      this.bannerBgOpacity.set(0);
    }
    this.applyBannerStyles();
    this.emit();
  }
  setBannerBgOpacity(v: number): void { this.bannerBgOpacity.set(clamp(v, 0, 100)); this.applyBannerStyles(); this.emit(); }

  /** ColorsPanel emitted a new value — route into colour or gradient
   *  storage based on the string shape. Switches `bannerBgKind` away
   *  from `image` only when no image is set, so an uploaded image keeps
   *  winning until the user explicitly removes it. */
  onColorsPanelChange(v: string): void {
    if (!v) return;
    const isGradient = v.startsWith('linear-gradient') || v.startsWith('radial-gradient');
    if (isGradient) {
      this.bannerBgGradient.set(v);
      this.bgPanelMode.set('gradient');
    } else {
      this.bannerBgColor.set(v);
      if (this.bannerBgOpacity() === 0) this.bannerBgOpacity.set(100);
      this.bgPanelMode.set('color');
    }
    if (this.bannerBgKind() !== 'image') {
      this.bannerBgKind.set(isGradient ? 'gradient' : 'color');
    }
    this.applyBannerStyles();
    this.emit();
  }

  /** Panel tab switched — mirror the mode so the trigger preview tracks
   *  the new tab even before the user edits a value. */
  onColorsPanelMode(m: 'color' | 'gradient'): void {
    this.bgPanelMode.set(m);
    if (this.bannerBgKind() !== 'image') {
      this.bannerBgKind.set(m);
      this.applyBannerStyles();
      this.emit();
    }
  }

  /** Color / Image segmented switch. Picking 'color' reverts to the
   *  last panel-mode kind (color or gradient); picking 'image' promotes
   *  to image (the image picker handles the upload). */
  switchBgMode(mode: 'color' | 'image'): void {
    if (mode === 'image') {
      this.bannerBgKind.set('image');
    } else {
      this.bannerBgKind.set(this.bgPanelMode());
    }
    this.applyBannerStyles();
    this.emit();
  }

  /** Remove the uploaded background image and fall back to the last
   *  colour/gradient choice. The image URL is wiped so the empty-tile
   *  placeholder shows up again. */
  clearBannerBgImage(): void {
    this.bannerBgImage.set('');
    this.bannerBgKind.set(this.bgPanelMode());
    this.applyBannerStyles();
    this.emit();
  }
  setBannerColumns(v: 1 | 2 | 3 | 4): void {
    this.bannerColumns.set(v);
    const f = this.selectedFigure();
    // Add cells when increasing the column count (the merge branch below
    // handles decreasing). The grid template in applyBannerStyles drives
    // the visible layout; here we just keep the cell count in sync.
    const inner = f?.querySelector('[data-layout-container], .re-banner-inner') as HTMLElement | null;
    let existing = f?.querySelectorAll<HTMLElement>(RichEditorComponent.COL_SELECTOR);
    if (inner && existing && existing.length < v) {
      for (let i = existing.length; i < v; i++) inner.appendChild(this.buildBannerCell());
    }
    const cols = f?.querySelectorAll<HTMLElement>(RichEditorComponent.COL_SELECTOR);
    // Going from 2 → 1: MERGE the extra column(s) into the first one
    // instead of deleting them. Move each extra cell's content
    // children into the first cell so the user's text isn't lost.
    // (Matches the "Merged" semantics — the merge button combines
    // columns, it doesn't drop their content.)
    if (cols && cols.length > v) {
      const keep = cols[0];
      const keepContent = (keep.querySelector(':scope > [data-layout-cell-content]') as HTMLElement | null) ?? keep;
      for (let i = v; i < cols.length; i++) {
        const extra = cols[i];
        const extraContent = (extra.querySelector(':scope > [data-layout-cell-content]') as HTMLElement | null) ?? extra;
        // Move every child of the extra cell's content into the
        // surviving cell's content. Iterates with a static snapshot
        // because the live NodeList shifts as we append.
        Array.from(extraContent.childNodes).forEach((node) => {
          // Skip empty text nodes — they're just whitespace artifacts.
          if (node.nodeType === Node.TEXT_NODE && !(node.textContent ?? '').trim()) return;
          keepContent.appendChild(node);
        });
        extra.remove();
      }
    }
    // Reset ratio when going to 1-col so a future switch back to 2-col
    // doesn't surprise the user with a remembered uneven split.
    if (v === 1) this.bannerColRatio.set(0.5);
    this.applyBannerStyles();
    // The draggable divider + ratio resize only applies to the 2-col
    // split. 1-col and 3-col (equal) modes carry no divider.
    if (f) {
      if (v === 2) this.ensureColDivider(f);
      else f.querySelectorAll('.re-banner-col-divider').forEach(d => d.remove());
    }
    this.emit();
  }
  setBannerGap(v: number): void { this.bannerColGap.set(clamp(v, 0, 200)); this.applyBannerStyles(); this.emit(); }
  setBannerPadX(v: number): void { this.bannerColPadX.set(clamp(v, 0, 200)); this.applyBannerStyles(); this.emit(); }
  setBannerPadY(v: number): void { this.bannerColPadY.set(clamp(v, 0, 200)); this.applyBannerStyles(); this.emit(); }

  /** Per-edge padding setters — only ever fired from the 4-chip
   *  "Edit individually" mode (bannerPadLinked() === true). Each
   *  setter updates only its own edge; the X/Y legacy mirrors are
   *  kept in step with the most-recent axis-mate so old consumers
   *  reading padX / padY still get a sane value. */
  setBannerPadTop(v: number): void {
    const n = clamp(v, 0, 200);
    this.bannerColPadTop.set(n);
    this.bannerColPadY.set(Math.round((this.bannerColPadTop() + this.bannerColPadBottom()) / 2));
    this.applyBannerStyles(); this.emit();
  }
  setBannerPadRight(v: number): void {
    const n = clamp(v, 0, 200);
    this.bannerColPadRight.set(n);
    this.bannerColPadX.set(Math.round((this.bannerColPadLeft() + this.bannerColPadRight()) / 2));
    this.applyBannerStyles(); this.emit();
  }
  setBannerPadBottom(v: number): void {
    const n = clamp(v, 0, 200);
    this.bannerColPadBottom.set(n);
    this.bannerColPadY.set(Math.round((this.bannerColPadTop() + this.bannerColPadBottom()) / 2));
    this.applyBannerStyles(); this.emit();
  }
  setBannerPadLeft(v: number): void {
    const n = clamp(v, 0, 200);
    this.bannerColPadLeft.set(n);
    this.bannerColPadX.set(Math.round((this.bannerColPadLeft() + this.bannerColPadRight()) / 2));
    this.applyBannerStyles(); this.emit();
  }
  setBannerVMargin(v: number): void { this.bannerVMargin.set(clamp(v, 0, 200)); this.applyBannerStyles(); this.emit(); }
  setBannerBreakpoint(v: number): void { this.bannerBreakpoint.set(clamp(v, 200, 1600)); this.applyBannerStyles(); this.emit(); }

  /** Toggle the link icon on Column padding. Toggle OFF (default)
   *  shows two chips — Horizontal (X = left/right) and Vertical
   *  (Y = top/bottom). Toggle ON opens to four chips, one per edge,
   *  letting the user edit each side individually. */
  toggleBannerPadLinked(): void {
    const next = !this.bannerPadLinked();
    this.bannerPadLinked.set(next);
    if (next) {
      // Switching ON (individual mode): make sure the 4 edges
      // reflect the current X/Y so the chips that just appeared
      // show values that match what was rendering a moment ago.
      this.bannerColPadLeft.set(this.bannerColPadX());
      this.bannerColPadRight.set(this.bannerColPadX());
      this.bannerColPadTop.set(this.bannerColPadY());
      this.bannerColPadBottom.set(this.bannerColPadY());
    }
  }
  /** Linked-mode (default, toggle off) handlers — when the user
   *  types into the Horizontal chip, mirror the value into both the
   *  left and right edges so the apply path renders it on both sides.
   *  Same for vertical mapping to top + bottom. */
  onPadX(v: number): void {
    const n = clamp(v, 0, 200);
    this.bannerColPadX.set(n);
    this.bannerColPadLeft.set(n);
    this.bannerColPadRight.set(n);
    this.applyBannerStyles(); this.emit();
  }
  onPadY(v: number): void {
    const n = clamp(v, 0, 200);
    this.bannerColPadY.set(n);
    this.bannerColPadTop.set(n);
    this.bannerColPadBottom.set(n);
    this.applyBannerStyles(); this.emit();
  }

  // ─── Column-background setters ───
  setColBgKind(v: 'color' | 'image'): void { this.colBgKind.set(v); this.applyBannerStyles(); this.emit(); }
  setColBgImage(url: string): void {
    this.colBgImage.set(url || '');
    if (url) this.colBgKind.set('image');
    this.applyBannerStyles(); this.emit();
  }
  /** Public API for the parent to call after picking from its own
   *  media-library modal. */
  pickColBgImage(): void { this.colBgImageClick.emit(); }

  /** Emits `cellImageClick` so the host can launch its own media
   *  library. The host then calls `replaceCellImagePlaceholder` with
   *  the chosen URL to swap the placeholder for an <img>. No native
   *  file-picker fallback — picking always goes through the host. */
  pickCellImage(placeholderEl: HTMLElement): void {
    this.cellImageClick.emit(placeholderEl);
  }

  /** Replace an "Add image" placeholder slot with an <img> element
   *  whose `src` is the given URL. Keeps the wrapping `data-cell-image`
   *  container so subsequent clicks can re-open the picker. */
  replaceCellImagePlaceholder(placeholderEl: HTMLElement, url: string): void {
    const slot = (placeholderEl.closest('[data-cell-image]') as HTMLElement | null) ?? placeholderEl.parentElement ?? placeholderEl;
    slot.innerHTML = `<img src="${url}" alt="" style="display:block;width:100%;height:auto;border-radius:4px;" />`;
    this.emit();
  }
  clearColBgImage(): void {
    this.colBgImage.set('');
    this.colBgKind.set('color');
    this.applyBannerStyles(); this.emit();
  }
  setColImageOpacity(v: number): void { this.colImageOpacity.set(clamp(v, 0, 100)); this.applyBannerStyles(); this.emit(); }
  setColOverlayColor(v: string): void { this.colOverlayColor.set(v || '#000000'); this.applyBannerStyles(); this.emit(); }
  setColOverlayOpacity(v: number): void { this.colOverlayOpacity.set(clamp(v, 0, 100)); this.applyBannerStyles(); this.emit(); }
  setColImageScaling(v: 'cover' | 'contain' | 'fill' | 'tile'): void { this.colImageScaling.set(v); this.applyBannerStyles(); this.emit(); }
  setColImagePosition(v: string): void { this.colImagePosition.set(v); this.applyBannerStyles(); this.emit(); }
  setColFillColor(v: string): void {
    if (v) {
      this.colFillColor.set(v);
      if (this.colFillOpacity() === 0) this.colFillOpacity.set(100);
    } else {
      this.colFillColor.set('');
      this.colFillOpacity.set(0);
    }
    this.applyBannerStyles();
    this.emit();
  }
  setColFillOpacity(v: number): void { this.colFillOpacity.set(clamp(v, 0, 100)); this.applyBannerStyles(); this.emit(); }
  setColBorderColor(v: string): void {
    if (v) {
      this.colBorderColor.set(v);
      if (this.colBorderOpacity() === 0) this.colBorderOpacity.set(100);
    } else {
      this.colBorderColor.set('');
      this.colBorderOpacity.set(0);
    }
    this.applyBannerStyles();
    this.emit();
  }
  setColBorderOpacity(v: number): void { this.colBorderOpacity.set(clamp(v, 0, 100)); this.applyBannerStyles(); this.emit(); }
  setColBorderWidth(v: number): void { this.colBorderWidth.set(clamp(v, 0, 32)); this.applyBannerStyles(); this.emit(); }
  setColCornerRadius(v: number): void { this.colCornerRadius.set(clamp(v, 0, 200)); this.applyBannerStyles(); this.emit(); }
  /** Apply vertical-content alignment to the selected cell. Writes
   *  inline `justify-content` since the cell is a flex column, and
   *  persists via `data-valign` on the cell so it round-trips. */
  setCellVAlign(v: 'top' | 'middle' | 'bottom'): void {
    this.cellVAlign.set(v);
    // Apply per-cell: justifyContent on the flex column. Only visible
    // when the cell has extra vertical space (e.g. full-height mode
    // or a tall sibling pushing the row), but kept so 2-col banners
    // with mismatched content heights still respect per-cell choice.
    const col = this.selectedColumn();
    if (col) {
      const jc = v === 'top' ? 'flex-start' : v === 'bottom' ? 'flex-end' : 'center';
      col.style.justifyContent = jc;
      col.dataset['valign'] = v;
    }
    // Also drive the banner-level vertical alignment so the toolbar
    // button has an immediately visible effect on a normal-height
    // banner (where the cell itself has no extra height to use).
    this.setBannerVAlign(v === 'top' ? 'top' : v === 'bottom' ? 'bottom' : 'middle');
  }
  /** Apply horizontal-content alignment (text-align) to the selected
   *  cell. Cascades into every text node inside. */
  setCellHAlign(v: 'left' | 'center' | 'right'): void {
    this.cellHAlign.set(v);
    const col = this.selectedColumn();
    if (!col) return;
    col.style.textAlign = v;
    col.dataset['halign'] = v;
    this.emit();
  }
  /** Seed cellVAlign / cellHAlign signals from the selected cell so
   *  the toolbar reflects the cell's current state on selection. */
  private syncCellAlignment(col: HTMLElement | null): void {
    if (!col) { this.cellVAlign.set('top'); this.cellHAlign.set('left'); return; }
    const v = col.dataset['valign'] as 'top' | 'middle' | 'bottom' | undefined;
    const h = col.dataset['halign'] as 'left' | 'center' | 'right' | undefined;
    this.cellVAlign.set(v ?? 'top');
    this.cellHAlign.set(h ?? 'left');
  }

  setColFullHeight(v: boolean): void {
    this.colFullHeight.set(v);
    const f = this.selectedFigure();
    if (f) {
      f.classList.toggle('is-full-height', v);
      f.dataset['colFullHeight'] = v ? 'true' : 'false';
    }
    this.emit();
  }

  // ─── Section image-extras setters ───
  setSectionImageOpacity(v: number): void { this.sectionImageOpacity.set(clamp(v, 0, 100)); this.applyBannerStyles(); this.emit(); }
  setSectionOverlayColor(v: string): void {
    if (v) {
      this.sectionOverlayColor.set(v);
      if (this.sectionOverlayOpacity() === 0) this.sectionOverlayOpacity.set(100);
    } else {
      this.sectionOverlayColor.set('');
      this.sectionOverlayOpacity.set(0);
    }
    this.applyBannerStyles();
    this.emit();
  }
  setSectionOverlayOpacity(v: number): void { this.sectionOverlayOpacity.set(clamp(v, 0, 100)); this.applyBannerStyles(); this.emit(); }
  setSectionImageScaling(v: 'cover' | 'contain' | 'fill' | 'tile'): void { this.sectionImageScaling.set(v); this.applyBannerStyles(); this.emit(); }
  setSectionImagePosition(v: string): void { this.sectionImagePosition.set(v); this.applyBannerStyles(); this.emit(); }

  setBannerBehavior(v: 'stacked' | 'horizontal'): void {
    this.bannerBehavior.set(v);
    const f = this.selectedFigure();
    if (f) f.dataset['behavior'] = v;
    // Re-emit the @container rule so the new behavior takes effect
    // (bannerStackRule reads bannerBehavior()).
    this.applyBannerStyles();
    this.emit();
  }

  /** Public API used by the parent (post-composer) after picking a
   *  background image via the media library. */
  setBannerBgImage(url: string): void {
    this.bannerBgImage.set(url || '');
    this.bannerBgKind.set('image');
    this.applyBannerStyles();
    this.emit();
  }

  /** Triggered by the "+ image" tile in the Layout-section panel.
   *  Just bubbles up — the parent owns the media library modal. */
  pickBannerBgImage(): void {
    this.bgImageClick.emit();
  }

  // ─── Gallery ───────────────────────────────────────────────────────
  /** CSS aspect-ratio value for each gallery ratio id. */
  private static readonly GALLERY_RATIO: Record<string, string> = {
    '16:9': '16 / 9', '4:3': '4 / 3', '1:1': '1 / 1', '3:4': '3 / 4', '9:16': '9 / 16',
  };

  /** Open the shared gallery panel, seeding config + image list from
   *  the selected gallery figure. */
  openGalleryPanel(): void {
    if (this.galleryPanelOpen()) { this.galleryPanelOpen.set(false); return; }
    this.seedGalleryState();
    this.figMenu.set(null);
    // Capture a STABLE viewport position once — the panel is
    // position:fixed and must not follow the toolbar as the gallery
    // resizes. Prefer the space left of the figure; fall back to its
    // right, then clamp into the viewport.
    const f = this.selectedFigure();
    const PANEL_W = 320;
    if (f) {
      const r = f.getBoundingClientRect();
      let left = r.left - PANEL_W - 12;
      if (left < 12) left = Math.min(r.right + 12, window.innerWidth - PANEL_W - 12);
      if (left < 12) left = 12;
      const top = Math.max(12, Math.min(r.top, window.innerHeight - 360));
      this.galleryPanelPos.set({ top, left });
    } else {
      this.galleryPanelPos.set({ top: 80, left: 80 });
    }
    this.galleryPanelOffset.set({ x: 0, y: 0 });
    this.galleryPanelOpen.set(true);
  }

  /** Read the gallery figure's data-* config + <img> tiles into the
   *  signals that drive the shared panel. */
  private seedGalleryState(): void {
    const f = this.selectedFigure(); if (!f) return;
    const ds = f.dataset;
    this.galleryConfig.set({
      layout: (ds['layout'] as GalleryLayout) || 'grid',
      crop: ds['crop'] !== 'fit',
      ratio: (ds['ratio'] as GalleryConfig['ratio']) || '1:1',
      cols: Math.max(1, Math.min(6, parseInt(ds['cols'] || '3', 10) || 3)),
      spacing: Math.max(0, Math.min(40, parseInt(ds['spacing'] || '5', 10) || 0)),
      rowHeight: Math.max(100, Math.min(600, parseInt(ds['rowHeight'] || '300', 10) || 300)),
      columnWidth: Math.max(100, Math.min(600, parseInt(ds['columnWidth'] || '300', 10) || 300)),
      orientation: (ds['orientation'] as GalleryConfig['orientation']) || 'horizontal',
      scrollDir: (ds['scrollDir'] as GalleryConfig['scrollDir']) || 'vertical',
      thumbPlacement: (ds['thumbPlacement'] as GalleryConfig['thumbPlacement']) || 'bottom',
      clickExpand: ds['clickExpand'] === 'true',
      allowDownload: ds['allowDownload'] === 'true',
      autoplay: ds['autoplay'] === 'true',
      slideDuration: Math.max(1000, Math.min(30000, parseInt(ds['slideDuration'] || '5000', 10) || 5000)),
      stopOnClick: ds['stopOnClick'] !== 'false',
      stopOnMouse: ds['stopOnMouse'] === 'true',
      stopOnMedia: ds['stopOnMedia'] !== 'false',
      resumeOnClick: ds['resumeOnClick'] === 'true',
      resumeOnMouse: ds['resumeOnMouse'] === 'true',
      resumeOnMedia: ds['resumeOnMedia'] !== 'false',
    });
    const imgs = Array.from(f.querySelectorAll('.re-gallery img')) as HTMLImageElement[];
    const list = imgs.map((img, i) => ({
      id: img.dataset['gid'] || `g${i}`,
      url: img.getAttribute('src') || '',
      alt: img.getAttribute('alt') || '',
      mediaId: img.dataset['mediaId'] || undefined,
    }));
    this.galleryImages.set(list);
    // Normalize legacy galleries (direct <img> children, no wrapper)
    // into the .re-gallery-item container model so the layout CSS —
    // which now targets the container — applies to them too.
    const gal = f.querySelector('.re-gallery') as HTMLElement | null;
    if (gal && gal.querySelector(':scope > img')) this.writeGalleryImages(list);
  }

  /** Apply the panel's config to the selected gallery figure — writes
   *  data-* attributes, the layout class, crop/ratio attrs and the
   *  --re-gal-cols / --re-gal-ratio CSS vars on the inner .re-gallery. */
  onGalleryConfigChange(cfg: GalleryConfig): void {
    // NOTE: don't push cfg back into galleryConfig() here — the panel
    // owns its working state, and re-feeding it via [config] would
    // churn the round-trip. galleryConfig is only seeded on open.
    const f = this.selectedFigure(); if (!f) return;
    f.dataset['layout']        = cfg.layout;
    f.dataset['crop']          = cfg.crop ? 'crop' : 'fit';
    f.dataset['ratio']         = cfg.ratio;
    f.dataset['cols']          = String(cfg.cols);
    f.dataset['spacing']       = String(cfg.spacing);
    f.dataset['rowHeight']     = String(cfg.rowHeight);
    f.dataset['columnWidth']   = String(cfg.columnWidth);
    f.dataset['orientation']   = cfg.orientation;
    f.dataset['scrollDir']     = cfg.scrollDir;
    f.dataset['thumbPlacement'] = cfg.thumbPlacement;
    f.dataset['clickExpand']   = cfg.clickExpand ? 'true' : 'false';
    f.dataset['allowDownload'] = cfg.allowDownload ? 'true' : 'false';
    const bool = (b: boolean) => (b ? 'true' : 'false');
    f.dataset['autoplay']      = bool(cfg.autoplay);
    f.dataset['slideDuration'] = String(cfg.slideDuration);
    f.dataset['stopOnClick']   = bool(cfg.stopOnClick);
    f.dataset['stopOnMouse']   = bool(cfg.stopOnMouse);
    f.dataset['stopOnMedia']   = bool(cfg.stopOnMedia);
    f.dataset['resumeOnClick'] = bool(cfg.resumeOnClick);
    f.dataset['resumeOnMouse'] = bool(cfg.resumeOnMouse);
    f.dataset['resumeOnMedia'] = bool(cfg.resumeOnMedia);
    const gal = f.querySelector('.re-gallery') as HTMLElement | null;
    if (gal) {
      gal.className = `re-gallery re-gallery--${cfg.layout}`;
      gal.dataset['crop']  = cfg.crop ? 'crop' : 'fit';
      gal.dataset['ratio'] = cfg.ratio;
      gal.dataset['orientation'] = cfg.orientation;
      gal.dataset['scrollDir'] = cfg.scrollDir;
      gal.dataset['thumbPlacement'] = cfg.thumbPlacement;
      gal.dataset['autoplay']      = bool(cfg.autoplay);
      gal.dataset['slideDuration'] = String(cfg.slideDuration);
      gal.dataset['stopOnClick']   = bool(cfg.stopOnClick);
      gal.dataset['stopOnMouse']   = bool(cfg.stopOnMouse);
      gal.dataset['stopOnMedia']   = bool(cfg.stopOnMedia);
      gal.dataset['resumeOnClick'] = bool(cfg.resumeOnClick);
      gal.dataset['resumeOnMouse'] = bool(cfg.resumeOnMouse);
      gal.dataset['resumeOnMedia'] = bool(cfg.resumeOnMedia);
      gal.style.setProperty('--re-gal-cols', String(cfg.cols));
      gal.style.setProperty('--re-gal-ratio', RichEditorComponent.GALLERY_RATIO[cfg.ratio] || '1 / 1');
      gal.style.setProperty('--re-gal-gap', `${cfg.spacing}px`);
      gal.style.setProperty('--re-gal-row-h', `${cfg.rowHeight}px`);
      gal.style.setProperty('--re-gal-col-w', `${cfg.columnWidth}px`);
    }
    this.emit();
    // The gallery's height changes with layout / cols / ratio — re-snap
    // the resize handles + toolbar to the new bounds so the handle
    // squares don't stick at the old position.
    queueMicrotask(() => {
      this.layoutGalleryMasonry(gal);
      this.layoutGalleryCollage(gal);
      this.applyGalleryNav(gal);
      this.refreshFigureToolbar();
      this.positionResizeHandles(f);
    });
  }

  /** Justified-rows masonry (layout model). For horizontal orientation we
   *  pack items into rows that each fill the container width while the
   *  images keep their natural aspect ratios — so row heights vary.
   *  Pure CSS can't do this (needs each image's intrinsic ratio), so we
   *  compute it here and write inline width/height per .re-gallery-item.
   *  Vertical orientation uses the CSS multi-column rules instead. */
  /** Re-run the width-dependent layouts (justified masonry + collage
   *  mosaic) for every gallery on the surface — used after content
   *  loads and on resize so they re-pack to the current width. */
  private layoutAllMasonry(): void {
    const host = this.editable?.nativeElement;
    if (!host) return;
    host.querySelectorAll('.re-gallery--masonry, .re-gallery--collage[data-orientation="horizontal"]:not([data-scroll-dir="horizontal"])').forEach(g => this.layoutGalleryMasonry(g as HTMLElement));
    host.querySelectorAll('.re-gallery--collage').forEach(g => this.layoutGalleryCollage(g as HTMLElement));
    host.querySelectorAll('.re-gallery--thumbnails, .re-gallery--slideshow, .re-gallery--slider, .re-gallery--collage[data-scroll-dir="horizontal"]').forEach(g => this.applyGalleryNav(g as HTMLElement));
  }

  /** Re-pack width-dependent galleries when the viewport changes. */
  @HostListener('window:resize')
  onWindowResize(): void { this.layoutAllMasonry(); }

  /** Collage mosaic — compute the column count + square cell size from
   *  the Column-width setting so the CSS span pattern renders as a
   *  balanced mosaic that fills the container width. */
  private layoutGalleryCollage(gal: HTMLElement | null): void {
    if (!gal || !gal.classList.contains('re-gallery--collage')) return;
    const cs = getComputedStyle(gal);
    const gap = parseFloat(cs.getPropertyValue('--re-gal-gap')) || 6;
    const colW = parseFloat(cs.getPropertyValue('--re-gal-col-w')) || 200;
    const containerW = gal.clientWidth;
    if (!containerW) return;
    if (gal.dataset['scrollDir'] === 'horizontal') {
      // Horizontal scroll — the mosaic flows into a fixed number of rows
      // that overflow sideways. The Column-width control sizes each cell
      // directly (wider value = bigger tiles); rows derive from how many
      // cells fit the current width so the strip stays balanced.
      const rows = Math.max(2, Math.round((containerW + gap) / (colW + gap)));
      const cell = (containerW - gap * (rows - 1)) / rows;
      gal.style.setProperty('--collage-rows', String(rows));
      gal.style.setProperty('--collage-cell', `${Math.floor(cell)}px`);
      return;
    }
    const cols = Math.max(2, Math.round((containerW + gap) / (colW + gap)));
    const cell = (containerW - gap * (cols - 1)) / cols;
    gal.style.setProperty('--collage-cols', String(cols));
    gal.style.setProperty('--collage-cell', `${Math.floor(cell)}px`);
  }

  /** Thumbnails + Slideshow + Carousel layouts — overlay prev/next nav
   *  arrows. Thumbnails/Slideshow also promote one image to a large
   *  "stage" (.is-active, index in the persisted data-active); the
   *  Carousel shows a row of tiles with no single stage. The .is-active
   *  class + the arrow buttons are transient (stripped from saved HTML,
   *  re-derived here on every render / resize / content load). Idempotent:
   *  clears prior arrows + active marks first, then re-applies. */
  private applyGalleryNav(gal: HTMLElement | null): void {
    if (!gal) return;
    // Clear any previous transient state so this is safe to call after a
    // layout switch (className change leaves stale arrows/markers behind).
    gal.querySelectorAll(':scope > .re-gal-nav').forEach(b => b.remove());
    const items = Array.from(gal.querySelectorAll(':scope > .re-gallery-item')) as HTMLElement[];
    items.forEach(it => it.classList.remove('is-active'));
    const hasStage = gal.classList.contains('re-gallery--thumbnails')
      || gal.classList.contains('re-gallery--slideshow');
    const hasNav = hasStage || gal.classList.contains('re-gallery--slider')
      || (gal.classList.contains('re-gallery--collage') && gal.dataset['scrollDir'] === 'horizontal');
    if (!hasNav || !items.length) return;
    if (hasStage) {
      // Promote the active image to the stage (Carousel has no single stage).
      let active = parseInt(gal.dataset['active'] || '0', 10);
      if (isNaN(active) || active < 0) active = 0;
      if (active >= items.length) active = items.length - 1;
      gal.dataset['active'] = String(active);
      items[active].classList.add('is-active');
    }
    // Arrows only make sense with more than one image.
    if (items.length > 1) {
      const arrow = (dir: 'prev' | 'next') => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `re-gal-nav re-gal-nav--${dir}`;
        b.setAttribute('contenteditable', 'false');
        b.dataset['nav'] = dir;
        const pts = dir === 'prev' ? '15 18 9 12 15 6' : '9 18 15 12 9 6';
        b.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="${pts}"/></svg>`;
        return b;
      };
      gal.appendChild(arrow('prev'));
      gal.appendChild(arrow('next'));
    }
    this.positionGalleryNav(gal);
  }

  /** Place the nav arrows over the vertical centre, hugging the left /
   *  right edges. For a stage layout (Thumbnails / Slideshow) it reads the
   *  active item's box (works for every Thumbnails placement); for the
   *  Carousel (no single stage) it centres on the gallery viewport. */
  private positionGalleryNav(gal: HTMLElement): void {
    const prev = gal.querySelector(':scope > .re-gal-nav--prev') as HTMLElement | null;
    const next = gal.querySelector(':scope > .re-gal-nav--next') as HTMLElement | null;
    if (!prev || !next) return;
    const active = gal.querySelector(':scope > .re-gallery-item.is-active') as HTMLElement | null;
    const box = active
      ? { top: active.offsetTop, left: active.offsetLeft, w: active.offsetWidth, h: active.offsetHeight }
      : { top: 0, left: 0, w: gal.clientWidth, h: gal.clientHeight };
    const cy = box.top + box.h / 2;
    prev.style.top = next.style.top = `${cy}px`;
    prev.style.left = `${box.left + 10}px`;
    next.style.left = `${box.left + box.w - 10 - next.offsetWidth}px`;
  }

  private layoutGalleryMasonry(gal: HTMLElement | null): void {
    if (!gal) return;
    const isMasonry = gal.classList.contains('re-gallery--masonry');
    // Collage with horizontal image-orientation + vertical scroll uses the
    // same justified-rows packing as masonry-horizontal.
    const isCollageJustified = gal.classList.contains('re-gallery--collage')
      && gal.dataset['orientation'] === 'horizontal'
      && gal.dataset['scrollDir'] !== 'horizontal';
    const shouldJustify =
      (isMasonry && gal.dataset['orientation'] !== 'vertical') || isCollageJustified;
    const items = Array.from(gal.querySelectorAll(':scope > .re-gallery-item')) as HTMLElement[];
    // Not a justified layout — clear any inline sizing we previously
    // stamped so the other layouts' CSS wins.
    if (!shouldJustify) {
      items.forEach(it => { it.style.removeProperty('width'); it.style.removeProperty('height'); it.style.removeProperty('flex'); });
      return;
    }
    if (!items.length) return;
    const cs = getComputedStyle(gal);
    const gap = parseFloat(cs.getPropertyValue('--re-gal-gap')) || 6;
    // Target row height — read from the figure's data-row-height (the
    // source of truth set when the panel changes), falling back to the
    // inline CSS var then a default. Reading the dataset avoids any
    // getComputedStyle quirk with inline custom properties so the
    // Row-height control reliably drives the packing.
    const fig = gal.closest('figure.re-embed-figure') as HTMLElement | null;
    const targetH =
      parseFloat(fig?.dataset['rowHeight'] || '')
      || parseFloat(gal.style.getPropertyValue('--re-gal-row-h'))
      || parseFloat(cs.getPropertyValue('--re-gal-row-h'))
      || 300;
    const containerW = gal.clientWidth;
    if (!containerW) return;
    const imgs = items.map(it => it.querySelector('img') as HTMLImageElement | null);
    // Need natural dimensions — if any image hasn't loaded yet, recompute
    // once it does.
    let pending = false;
    imgs.forEach(img => {
      if (img && !img.complete) {
        pending = true;
        img.addEventListener('load', () => this.layoutGalleryMasonry(gal), { once: true });
      }
    });
    const aspects = imgs.map(img => {
      const w = img?.naturalWidth || 0, h = img?.naturalHeight || 0;
      return w > 0 && h > 0 ? w / h : 1; // square fallback until loaded
    });
    if (pending) { /* still size with current (fallback) aspects below */ }

    // Justified row packing (Wix-style): start a NEW row before adding an
    // item that would overflow the container at the target height, then
    // scale every row to fill the width exactly (heights vary by aspect).
    const rows: number[][] = [];
    let row: number[] = [];
    let aSum = 0;
    for (let i = 0; i < items.length; i++) {
      const wouldW = (aSum + aspects[i]) * targetH + gap * row.length;
      if (row.length && wouldW > containerW) { rows.push(row); row = []; aSum = 0; }
      row.push(i);
      aSum += aspects[i];
    }
    if (row.length) rows.push(row);

    rows.forEach((r) => {
      const aspectSum = r.reduce((s, idx) => s + aspects[idx], 0) || 1;
      const avail = containerW - gap * (r.length - 1);
      const h = avail / aspectSum; // justify: stretch the row to fill the width
      let used = 0;
      r.forEach((idx, j) => {
        const it = items[idx];
        let w = Math.floor(aspects[idx] * h);
        if (j === r.length - 1) w = Math.max(1, Math.round(avail - used)); // absorb rounding
        used += w;
        // !important so these beat the layout CSS's own !important rules
        // (the collage base sizes items width:100% !important).
        it.style.setProperty('flex', '0 0 auto', 'important');
        it.style.setProperty('height', `${Math.round(h)}px`, 'important');
        it.style.setProperty('width', `${w}px`, 'important');
      });
    });
  }

  /** Rebuild the gallery's <img> tiles from a list of image specs.
   *  Used by remove / reorder / append so the DOM stays the single
   *  source of truth (re-seed reads it back). */
  private writeGalleryImages(list: GalleryImage[]): void {
    const f = this.selectedFigure(); if (!f) return;
    const gal = f.querySelector('.re-gallery') as HTMLElement | null;
    if (!gal) return;
    gal.innerHTML = list.map(img => {
      const mid = img.mediaId ? ` data-media-id="${escapeAttr(img.mediaId)}"` : '';
      return `<div class="re-gallery-item"><img src="${escapeAttr(img.url)}" alt="${escapeAttr(img.alt)}" data-gid="${escapeAttr(img.id)}"${mid}/></div>`;
    }).join('');
    this.galleryImages.set(list);
    this.emit();
    queueMicrotask(() => {
      this.layoutGalleryMasonry(gal);
      this.layoutGalleryCollage(gal);
      this.applyGalleryNav(gal);
      this.refreshFigureToolbar();
      this.positionResizeHandles(f);
    });
  }

  onGalleryRemove(id: string): void {
    this.writeGalleryImages(this.galleryImages().filter(i => i.id !== id));
  }
  onGalleryReorder(e: { from: number; to: number }): void {
    const list = [...this.galleryImages()];
    const [moved] = list.splice(e.from, 1);
    if (!moved) return;
    list.splice(e.to, 0, moved);
    this.writeGalleryImages(list);
  }
  onGalleryAddImages(): void {
    const f = this.selectedFigure(); if (!f) return;
    this.galleryAddImages.emit(f);
  }

  /** Media ids of the current gallery images — the host passes these as
   *  the media picker's preSelectedIds so re-opening "Add media" shows
   *  the current selection (manage mode). */
  currentGalleryMediaIds(): string[] {
    return this.galleryImages().map(i => i.mediaId).filter((id): id is string => !!id);
  }

  /** Host callback: replace the gallery with the picker's full
   *  selection (manage mode). Existing images that are still selected
   *  keep their order + caption; newly-picked ones are appended. */
  setGalleryImages(items: Array<{ url: string; alt?: string; mediaId?: string }>): void {
    const existing = this.galleryImages();
    const selectedMedia = new Set(items.map(i => i.mediaId).filter(Boolean) as string[]);
    // Keep still-selected existing images in their current order.
    const kept = existing.filter(e => e.mediaId && selectedMedia.has(e.mediaId));
    const keptMedia = new Set(kept.map(e => e.mediaId));
    // Append newly-picked images (those not already kept).
    let seq = 0;
    const added: GalleryImage[] = items
      .filter(i => !i.mediaId || !keptMedia.has(i.mediaId))
      .map(i => ({ id: `g-${i.mediaId ?? `new${seq++}`}`, url: i.url, alt: i.alt ?? '', mediaId: i.mediaId }));
    const next = [...kept, ...added];
    if (!next.length) return; // never empty the gallery from the picker
    this.writeGalleryImages(next);
    this.seedGalleryState();
  }

  applyImageSettings(): void {
    const f = this.selectedFigure(); if (!f) return;
    const img = this.getFigureImg(); if (!img) return;
    if (this.imageDecorative()) {
      img.setAttribute('alt', '');
      img.setAttribute('role', 'presentation');
    } else {
      img.setAttribute('alt', this.imageAlt());
      img.removeAttribute('role');
    }
    f.dataset['clickExpand']   = this.imageClickExpand()  ? 'true' : 'false';
    f.dataset['allowDownload'] = this.imageAllowDownload() ? 'true' : 'false';
    // The Settings panel is driven by figPanel(), not figMenu() — close
    // the right one so Save actually dismisses the panel.
    this.closeFigPanel();
    this.emit();
  }

  setFigSize(size: 'compact' | 'standard' | 'extended' | 'original'): void {
    const f = this.selectedFigure(); if (!f) return;
    f.classList.remove('re-size-compact', 're-size-standard', 're-size-extended', 're-size-original');
    // Strip any inline dimensions left over from a previous manual
    // drag-resize. Without this, the !important inline width/height
    // would beat the preset CSS — Original size in particular would
    // be ignored because the inline px width still applied.
    f.style.removeProperty('width');
    f.style.removeProperty('max-width');
    f.style.removeProperty('height');
    f.classList.add(`re-size-${size}`);
    this.figureSize.set(size);
    this.figMenu.set(null);
    this.emit();
    queueMicrotask(() => {
      this.refreshFigureToolbar();
      this.positionResizeHandles(f);
    });
  }

  setFigAlign(align: 'left' | 'center' | 'right'): void {
    const f = this.selectedFigure(); if (!f) return;
    f.classList.remove('re-align-left', 're-align-center', 're-align-right');
    f.classList.add(`re-align-${align}`);
    this.figureAlign.set(align);
    this.figMenu.set(null);
    this.emit();
    queueMicrotask(() => this.refreshFigureToolbar());
  }

  toggleFigWrap(): void {
    const f = this.selectedFigure(); if (!f) return;
    const next = !this.figureWrap();
    f.classList.toggle('re-wrap-text', next);
    this.figureWrap.set(next);
    this.emit();
    queueMicrotask(() => this.refreshFigureToolbar());
  }

  onReplaceFigure(): void {
    const f = this.selectedFigure(); if (!f) return;
    this.blockReplace.emit(f);
  }

  /** Public API — parent calls this in response to `blockReplace` to
   *  swap the figure's media in place. The replacement HTML must
   *  produce a single block element (typically another <figure>). */
  replaceSelectedFigure(html: string): void {
    const f = this.selectedFigure(); if (!f) return;
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const next = tpl.content.firstElementChild as HTMLElement | null;
    if (!next) return;
    f.replaceWith(next);
    // Re-select the new figure so the toolbar keeps tracking it.
    this.selectedFigure.set(null);
    this.selectFigure(next);
    this.emit();
  }

  deleteSelectedFigure(): void {
    const f = this.selectedFigure(); if (!f) return;
    f.remove();
    this.clearFigureSelection();
    this.emit();
  }

  private nodeAtCaret(): HTMLElement | null {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    let node: Node | null = sel.anchorNode;
    if (node && node.nodeType === Node.TEXT_NODE) node = node.parentNode;
    const editable = this.editable?.nativeElement;
    if (!node || !editable || !editable.contains(node)) return null;
    return node as HTMLElement;
  }

  private currentBlockTag(): BlockOption['tag'] | null {
    let el = this.nodeAtCaret();
    const editable = this.editable?.nativeElement;
    while (el && el !== editable) {
      const tag = el.tagName as BlockOption['tag'];
      if (BLOCKS.some(b => b.tag === tag)) return tag;
      el = el.parentElement;
    }
    return null;
  }

  private currentFontSize(): string | null {
    const el = this.nodeAtCaret();
    if (!el) return null;
    const px = window.getComputedStyle(el).fontSize;
    const n = parseFloat(px);
    return Number.isFinite(n) ? String(Math.round(n)) : null;
  }

  private currentAlignValue(): AlignOption['value'] | null {
    let el = this.nodeAtCaret();
    const editable = this.editable?.nativeElement;
    while (el && el !== editable) {
      const ta = window.getComputedStyle(el).textAlign;
      if (ta === 'center')  return 'center';
      if (ta === 'right' || ta === 'end')   return 'right';
      if (ta === 'justify') return 'justify';
      if (ta === 'left' || ta === 'start')  return 'left';
      el = el.parentElement;
    }
    return 'left';
  }

  /** Computed labels for the dropdown buttons. */
  currentBlockLabel(): string {
    return BLOCKS.find(b => b.tag === this.currentBlock())?.label ?? 'Paragraph';
  }
  currentAlignIcon(): string {
    return ALIGNS.find(a => a.value === this.currentAlign())?.iconPath ?? ALIGNS[0].iconPath;
  }

  // ─── Helpers ────────────────────────────────────────────────────────────
  /** Strip transient selection-state classes + interactive overlay
   *  nodes so they don't leak into the persisted post content. Used by
   *  both emit() (what we save) and setHtml() (what we compare against
   *  the live DOM) — keeping them in sync is what prevents a
   *  self-originated ngModel round-trip from rebuilding the editor. */
  private stripTransient(raw: string): string {
    return raw
      .replace(/\sis-selected(?=["\s])/g, '')
      .replace(/\sis-selected-col(?=["\s])/g, '')
      .replace(/\sis-resizing(?=["\s])/g, '')
      .replace(/\sis-active(?=["\s])/g, '')
      .replace(/\sis-html-editing(?=["\s])/g, '')
      .replace(/\sre-cell-sel(?=["\s])/g, '')
      .replace(/\sre-col-edge(?=["\s])/g, '')
      .replace(/\sre-row-edge(?=["\s])/g, '')
      .replace(/\sre-cell-elem-active(?=["\s])/g, '')
      .replace(/\sre-cell-elem-dragging(?=["\s])/g, '')
      .replace(/<button[^>]*class="re-gal-nav[^"]*"[^>]*>[\s\S]*?<\/button>/g, '')
      .replace(/<textarea[^>]*class="re-html-code"[^>]*>[\s\S]*?<\/textarea>/g, '')
      .replace(/<div[^>]*class="re__resizer[^"]*"[^>]*><\/div>/g, '')
      .replace(/<div[^>]*class="re__radiusGrip[^"]*"[^>]*><\/div>/g, '')
      .replace(/<div[^>]*class="re__radiusChip[^"]*"[^>]*>[\s\S]*?<\/div>/g, '')
      .replace(/<span[^>]*class="re-banner-col-handle[^"]*"[^>]*><\/span>/g, '')
      .replace(/<span[^>]*class="re-banner-cell-handle[^"]*"[^>]*>[\s\S]*?<\/span>/g, '')
      .replace(/<span[^>]*class="re-banner-handle[^"]*"[^>]*><\/span>/g, '')
      .replace(/<span[^>]*class="re-banner-marker[^"]*"[^>]*><\/span>/g, '')
      .replace(/<span[^>]*class="re-banner-col-divider[^"]*"[^>]*><\/span>/g, '');
  }

  private setHtml(html: string): void {
    if (!this.editable) return;
    // Seed an empty editor with a single empty paragraph so the caret
    // always lands inside a block when the user clicks in. Without
    // this, contenteditable on a blank div creates raw text nodes and
    // toolbar commands (formatBlock, lists, align) become no-ops on
    // first use.
    const next = html || '<p><br></p>';
    // Compare against the CLEANED live DOM, not the raw one. An edit we
    // just made (e.g. dragging the gallery "images per row" slider)
    // round-trips back through ngModel as cleaned HTML; if we compared
    // it to the raw live DOM (which still carries is-selected + resize
    // handles) it would always differ and we'd rebuild innerHTML —
    // detaching the very figure the user is editing and crashing the
    // open panel. Cleaning both sides makes a self-originated change a
    // no-op so the live DOM + selection survive.
    const liveClean = this.stripTransient(this.editable.nativeElement.innerHTML);
    if (liveClean !== next) {
      this.editable.nativeElement.innerHTML = next;
      // Loaded HTML may contain banners without editable bookends —
      // add empty paragraphs around them so the user can reach the
      // caret position immediately before/after each banner.
      this.ensureBannerBookends();
      // Buttons are edited via the Settings panel only — never inline.
      this.editable.nativeElement.querySelectorAll('a.re-btn-block')
        .forEach(b => b.setAttribute('contenteditable', 'false'));
      // Add empty editable lines around / between ALL non-editable blocks
      // (galleries, accordions, polls, product cards, embeds, tables…) so
      // the caret can always land between adjacent widgets to insert.
      this.ensureTrailingBlock();
      // Justified masonry galleries need their rows re-packed to the
      // current width once the loaded markup is in the DOM.
      queueMicrotask(() => this.layoutAllMasonry());
    }
  }

  private emit(): void {
    const html = this.stripTransient(this.editable.nativeElement.innerHTML);
    this.onChange(html);
    this.changed.emit(html);
  }

  onInput(): void {
    this.normalizeBlockNesting();
    this.ensureTrailingBlock();
    this.emit();
    this.refreshState();
    this.refreshAddBtn();
    this.updateSlashMenu();
  }

  /** Guarantee an editable line after a trailing table (or figure) so
   *  the caret + line placeholder land *after* the element instead of
   *  overlapping it — a table can't be the very last node or there's
   *  nowhere to type below it. Idempotent: only appends when needed. */
  /** Guarantee an editable paragraph at the start, BETWEEN, and after
   *  non-editable block widgets (galleries, accordions, banners, polls,
   *  product cards, embeds, tables…). Without this, two such blocks sit
   *  adjacent with no caret position between them — so you can't click in
   *  to add anything. The empty line also surfaces the floating "+" insert
   *  affordance there. */
  private ensureTrailingBlock(): void {
    const editable = this.editable?.nativeElement;
    if (!editable) return;

    const isBlock = (el: Element | null): boolean =>
      !!el && el.nodeType === 1 &&
      (el.getAttribute('contenteditable') === 'false' || el.tagName === 'TABLE');

    const para = (): HTMLParagraphElement => {
      const p = document.createElement('p');
      p.appendChild(document.createElement('br'));
      return p;
    };

    // Open with an editable line if the content starts with a block.
    if (isBlock(editable.firstElementChild)) {
      editable.insertBefore(para(), editable.firstElementChild);
    }
    // Drop an editable line between any two adjacent blocks.
    let node: Element | null = editable.firstElementChild;
    while (node) {
      if (isBlock(node) && isBlock(node.nextElementSibling)) {
        editable.insertBefore(para(), node.nextElementSibling);
      }
      node = node.nextElementSibling;
    }
    // Trailing line after a final block.
    if (isBlock(editable.lastElementChild)) {
      editable.appendChild(para());
    }
  }
  onBlur(): void { this.onTouched(); this.emit(); }

  /** Built-in title textarea handlers. The textarea is opt-in via the
   *  showTitle() input. We mirror to the titleValue signal (drives the
   *  auto-grow rows + char counter) and emit titleChange so the caller
   *  can two-way bind. Clamping to titleMaxLength is also enforced by
   *  the textarea's maxlength attribute. */
  onTitleInput(ev: Event): void {
    const ta = ev.target as HTMLTextAreaElement;
    const max = Math.max(1, this.titleMaxLength());
    const next = (ta.value ?? '').slice(0, max);
    if (next !== ta.value) ta.value = next;
    this.titleValue.set(next);
    this.titleChange.emit(next);
  }
  onTitleFocus(): void { this.titleFocused.set(true); }
  onTitleBlur():  void { this.titleFocused.set(false); }
  /** Roughly compute textarea rows from the current value so the
   *  field grows with content. Uses newline count + a coarse wrap
   *  estimate; the textarea also has `field-sizing: content` in CSS
   *  as a progressive enhancement for browsers that support it. */
  titleRows = computed<number>(() => {
    const v = this.titleValue();
    const explicit = (v.match(/\n/g)?.length ?? 0) + 1;
    const wrapped  = Math.ceil(v.length / 60);
    return Math.max(1, Math.min(8, Math.max(explicit, wrapped)));
  });

  // ─── HTML source view ───────────────────────────────────────────────────
  /** Toolbar action — flip between WYSIWYG and raw HTML textarea. */
  toggleMode(ev: Event): void {
    ev.preventDefault();
    this.closeMenu();
    if (this.mode() === 'wysiwyg') {
      this.htmlSource.set(this.editable.nativeElement.innerHTML);
      this.mode.set('html');
    } else {
      this.setHtml(this.htmlSource());
      this.normalizeBlockNesting();
      this.mode.set('wysiwyg');
      this.emit();
    }
  }

  onHtmlInput(raw: string): void {
    this.htmlSource.set(raw ?? '');
    this.onChange(raw ?? '');
    this.changed.emit(raw ?? '');
  }

  /** Plain-text paste so users don't smuggle in attacker-supplied styles.
   *  When [embedOnPaste] is enabled and the clipboard is a single URL
   *  pasted on its own (no surrounding text), the URL is converted to
   *  an embed card — YouTube/Vimeo iframe, or a bare-link card for
   *  anything else. */
  onPaste(e: ClipboardEvent): void {
    e.preventDefault();
    const text = (e.clipboardData?.getData('text/plain') ?? '').trim();
    if (!text) return;

    if (this.embedOnPaste() && isStandaloneUrl(text)) {
      const html = buildEmbedHtml(text);
      if (html) {
        this.insertHtml(html);
        return;
      }
    }

    document.execCommand('insertText', false, text);
    this.emit();
  }

  /** Public API — insert an arbitrary HTML fragment at the current
   *  caret position. Used by parent components (e.g. the composer-style
   *  "Add" panel) to inject blocks like videos, dividers, buttons,
   *  tables. The fragment is wrapped in a paragraph break on either
   *  side so it ends up as its own block in the flow. */
  /** Insert a fresh `<section class="re-banner">` block at the caret
   *  position. This is the public entry point for the "Banner" tile in
   *  the Add panel — it builds the same shape that
   *  `imageFigureToSectionBanner` produces (overlay + column with a
   *  placeholder paragraph), so banner behaviour is identical whether
   *  the section was inserted directly or converted from an image. */
  /** Built-in banner presets. Each one wraps a config that the
   *  insert flow applies to the freshly-scaffolded section: bg,
   *  columns, padding, cell content. Designed to be a small,
   *  curated set (matches the preset row). */
  readonly bannerPresets = [
    {
      id: 'hero-card',
      name: 'Hero card',
      description: 'Soft background + centred title card',
      config: {
        bgColor: '#e0f2fe', columns: 1 as 1, vAlign: 'middle' as const,
        colFillColor: '#ffffff', colFillOpacity: 100, colCornerRadius: 8,
        padTop: 32, padRight: 40, padBottom: 32, padLeft: 40, vMargin: 24,
        cells: [{
          html: '<h2 style="margin:0 0 8px;text-align:center;">WELCOME</h2>'
              + '<p style="margin:0 0 16px;text-align:center;color:#475569;">Discover what makes us different. Start your journey with us today.</p>'
              + '<p style="text-align:center;"><a href="#" style="display:inline-block;padding:8px 20px;background:#0f172a;color:#fff;border-radius:4px;text-decoration:none;font-size:14px;">Read more</a></p>',
        }],
      },
    },
    {
      id: 'minimal',
      name: 'Minimal centered',
      description: 'Clean light background, centred content',
      config: {
        bgColor: '#f1f5f9', columns: 1 as 1, vAlign: 'middle' as const,
        colCornerRadius: 0,
        padTop: 32, padRight: 40, padBottom: 32, padLeft: 40, vMargin: 0,
        cells: [{
          html: '<h2 style="margin:0 0 8px;text-align:center;">Grow Your Vision</h2>'
              + '<p style="margin:0 0 16px;text-align:center;color:#475569;font-size:14px;">A short sentence explaining your purpose and value.</p>'
              + '<p style="text-align:center;"><a href="#" style="display:inline-block;padding:8px 20px;background:#0f172a;color:#fff;border-radius:4px;text-decoration:none;font-size:14px;">Read more</a></p>',
        }],
      },
    },
    {
      id: 'split',
      name: 'Text + image',
      description: 'Two columns: text on the left, image on the right',
      config: {
        bgColor: '#ffffff', columns: 2 as 2, vAlign: 'middle' as const,
        padTop: 24, padRight: 24, padBottom: 24, padLeft: 24, vMargin: 16,
        cells: [
          {
            html: '<h2 style="margin:0 0 8px;color:#b45309;">Empower Growth</h2>'
                + '<p style="margin:0 0 16px;color:#475569;font-size:14px;">A short paragraph explaining your offering.</p>'
                + '<p><a href="#" style="display:inline-block;padding:8px 20px;background:#0f172a;color:#fff;border-radius:4px;text-decoration:none;font-size:14px;">Read more</a></p>',
          },
          {
            html: '<div data-cell-image contenteditable="false" style="background:#e6f7fa;height:160px;border-radius:4px;overflow:hidden;">'
                + '<button type="button" data-add-image style="width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;background:transparent;border:none;color:#32acc1;font:500 14px/1.2 inherit;cursor:pointer;">'
                +   '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M19 5h-3l-1.5-2h-5L8 5H5C3.9 5 3 5.9 3 7v12c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm-7 12c-2.8 0-5-2.2-5-5s2.2-5 5-5 5 2.2 5 5-2.2 5-5 5z"/></svg>'
                +   '<span>Add image</span>'
                + '</button>'
                + '</div>',
          },
        ],
      },
    },
    {
      id: 'dark',
      name: 'Dark hero',
      description: 'Dark background with bold title and supporting text',
      config: {
        bgColor: '#1f2937', columns: 2 as 2, vAlign: 'middle' as const,
        padTop: 32, padRight: 32, padBottom: 32, padLeft: 32, vMargin: 24,
        cells: [
          { html: '<h2 style="margin:0;color:#ffffff;font-size:24px;line-height:1.2;">Welcome<br>to Our Site</h2>' },
          { html: '<p style="margin:0;color:#cbd5e1;font-size:14px;line-height:1.6;">A short paragraph that supports the headline. Replace this with your own content.</p>' },
        ],
      },
    },
    {
      id: 'blank',
      name: 'Blank',
      description: 'Start with an empty banner',
      config: {
        bgColor: '#ffffff', columns: 1 as 1, vAlign: 'middle' as const,
        padTop: 18, padRight: 0, padBottom: 18, padLeft: 0, vMargin: 0,
        cells: [{ html: '<p>Add your text</p>' }],
      },
    },
    // ── Layout section presets (blank columns + multi-image) ──────────
    {
      id: 'lay-2col',
      name: '2 columns',
      description: 'Two blank columns',
      config: {
        bgColor: '#ffffff', columns: 2 as 2, vAlign: 'top' as const,
        padTop: 12, padRight: 0, padBottom: 12, padLeft: 0, vMargin: 12,
        cells: [{ html: '<p><br></p>' }, { html: '<p><br></p>' }],
      },
    },
    {
      id: 'lay-3col',
      name: '3 columns',
      description: 'Three blank columns',
      config: {
        bgColor: '#ffffff', columns: 3 as 3, vAlign: 'top' as const,
        padTop: 12, padRight: 0, padBottom: 12, padLeft: 0, vMargin: 12,
        cells: [{ html: '<p><br></p>' }, { html: '<p><br></p>' }, { html: '<p><br></p>' }],
      },
    },
    {
      id: 'lay-3img',
      name: '3 images',
      description: 'Three image columns with captions',
      config: {
        bgColor: '#ffffff', columns: 3 as 3, vAlign: 'top' as const,
        padTop: 12, padRight: 0, padBottom: 12, padLeft: 0, vMargin: 12,
        cells: [
          { html: LAYOUT_IMG_CELL },
          { html: LAYOUT_IMG_CELL },
          { html: LAYOUT_IMG_CELL },
        ],
      },
    },
    {
      id: 'lay-4col',
      name: '4 columns',
      description: 'Four blank columns',
      config: {
        bgColor: '#ffffff', columns: 4 as 4, vAlign: 'top' as const,
        padTop: 12, padRight: 0, padBottom: 12, padLeft: 0, vMargin: 12,
        cells: [{ html: '<p><br></p>' }, { html: '<p><br></p>' }, { html: '<p><br></p>' }, { html: '<p><br></p>' }],
      },
    },
    {
      id: 'lay-4img',
      name: '4 images',
      description: 'Four image columns with captions',
      config: {
        bgColor: '#ffffff', columns: 4 as 4, vAlign: 'top' as const,
        padTop: 12, padRight: 0, padBottom: 12, padLeft: 0, vMargin: 12,
        cells: [
          { html: LAYOUT_IMG_CELL },
          { html: LAYOUT_IMG_CELL },
          { html: LAYOUT_IMG_CELL },
          { html: LAYOUT_IMG_CELL },
        ],
      },
    },
  ] as const;

  private modalService = inject(ModalService);

  /** Open the preset picker via the project's ModalService — the
   *  picker emits the chosen preset id through ModalRef.close(); we
   *  then build the banner from that preset. Dismiss (close button /
   *  backdrop) returns undefined, no insert happens. */
  insertBanner(): void {
    const ref = this.modalService.open<BannerPresetPickerComponent, BannerPresetPickerData, string>(
      BannerPresetPickerComponent,
      {
        size: 'md',
        data: { presets: this.bannerPresets.map(p => ({ id: p.id, name: p.name, description: p.description })) },
      },
    );
    ref.afterClosed().then((id) => {
      if (id) this.applyBannerPreset(id);
    });
  }

  /** Apply a chosen preset (or `null` for "Blank") then insert the
   *  resulting banner at the caret. Replaces the cell content with
   *  the preset's sample HTML so the inserted banner looks polished
   *  out of the box. */
  applyBannerPreset(presetId: string): void {
    const preset = this.bannerPresets.find((p) => p.id === presetId) ?? this.bannerPresets[this.bannerPresets.length - 1];
    const cfg = preset.config;

    const section = this.buildBannerScaffold();
    section.dataset['bgShow']    = 'true';
    section.dataset['bgKind']    = 'color';
    section.dataset['bgColor']   = cfg.bgColor ?? '#ffffff';
    section.dataset['bgOpacity'] = '100';
    section.dataset['cols']      = String(cfg.columns);
    section.dataset['vAlign']    = cfg.vAlign ?? 'middle';
    if (cfg.padTop    !== undefined) section.dataset['padTop']    = String(cfg.padTop);
    if (cfg.padRight  !== undefined) section.dataset['padRight']  = String(cfg.padRight);
    if (cfg.padBottom !== undefined) section.dataset['padBottom'] = String(cfg.padBottom);
    if (cfg.padLeft   !== undefined) section.dataset['padLeft']   = String(cfg.padLeft);
    if (cfg.vMargin   !== undefined) section.dataset['vMargin']   = String(cfg.vMargin);
    if ('colFillColor' in cfg)   section.dataset['colFillColor']   = (cfg as { colFillColor?: string }).colFillColor ?? '';
    if ('colFillOpacity' in cfg) section.dataset['colFillOpacity'] = String((cfg as { colFillOpacity?: number }).colFillOpacity ?? 0);
    if ('colCornerRadius' in cfg) section.dataset['colCornerRadius'] = String((cfg as { colCornerRadius?: number }).colCornerRadius ?? 0);

    // Vertical-align class — cast through string so TS doesn't narrow
    // cfg.vAlign down to a single literal (all presets happen to use
    // 'middle', but future presets may pick top/bottom).
    section.classList.remove('re-banner-vtop', 're-banner-vmid', 're-banner-vbot');
    const va = (cfg.vAlign as string) ?? 'middle';
    section.classList.add(va === 'top' ? 're-banner-vtop' : va === 'bottom' ? 're-banner-vbot' : 're-banner-vmid');

    // Rebuild cells from the preset spec.
    const inner = section.querySelector(':scope > .re-banner-backdrop > .re-banner-resizer > .re-banner-inner') as HTMLElement | null;
    if (inner) {
      // Clear the default cell and re-add one per preset spec.
      Array.from(inner.querySelectorAll(':scope > .re-banner-cell')).forEach((c) => c.remove());
      cfg.cells.forEach((cellSpec) => {
        const cell = this.buildBannerCell();
        const content = cell.querySelector(':scope > .re-banner-cell-content') as HTMLElement | null;
        if (content) content.innerHTML = cellSpec.html;
        inner.appendChild(cell);
      });
    }

    this.insertHtml(section.outerHTML);
    const inserted = this.editable.nativeElement.querySelector('section.re-banner:last-of-type') as HTMLElement | null;
    if (inserted) {
      this.selectFigure(inserted);
      this.openFigPanel('settings');
    }
  }

  // ─── Expandable list ──────────────────────────────────────────────────────
  /** Currently-selected expandable group (drives the toolbar + popover). */
  selectedExpand = signal<HTMLElement | null>(null);
  expandToolbar  = signal<{ show: boolean; top: number; left: number }>({ show: false, top: 0, left: 0 });
  expandPanel    = signal<{ show: boolean; top: number; left: number }>({ show: false, top: 0, left: 0 });
  /** Settings mirrors for the selected group. */
  expDefault     = signal<'all' | 'first' | 'none'>('first');
  expSingle      = signal<boolean>(false);
  expDir         = signal<'left' | 'right'>('left');

  private readonly EXP_CHEV = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`;
  private readonly EXP_DRAG = `<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true"><circle cx="5" cy="4" r="1"/><circle cx="11" cy="4" r="1"/><circle cx="5" cy="8" r="1"/><circle cx="11" cy="8" r="1"/><circle cx="5" cy="12" r="1"/><circle cx="11" cy="12" r="1"/></svg>`;

  /** One accordion item. `open` controls the initial expanded state. */
  private expandItemHtml(open: boolean): string {
    return `<div class="re-expand" data-open="${open}">` +
      `<div class="re-expand__head" contenteditable="false">` +
        `<span class="re-expand__drag" title="Drag to reorder">${this.EXP_DRAG}</span>` +
        `<button type="button" class="re-expand__chev" title="Collapse">${this.EXP_CHEV}</button>` +
        `<span class="re-expand__title" contenteditable="true" data-placeholder="Write a title"></span>` +
      `</div>` +
      `<div class="re-expand__body" contenteditable="true" data-placeholder="Add content to expand"></div>` +
    `</div>`;
  }

  /** Insert a fresh expandable list (one item + "Add another"). */
  insertExpandable(): void {
    const html =
      `<div class="re-expand-group" data-default="first" data-single="false" data-dir="left">` +
        this.expandItemHtml(true) +
        `<div class="re-expand__add" contenteditable="false" role="button" tabindex="-1">+ Add another expandable item</div>` +
      `</div>`;
    this.insertHtml(html);
    queueMicrotask(() => {
      const title = this.editable?.nativeElement
        .querySelector('.re-expand-group:last-of-type .re-expand__title') as HTMLElement | null;
      if (title) this.placeCaretAtStart(title);
    });
  }

  /** Toggle an item open/closed. Respects the group's "one at a time". */
  toggleExpandItem(item: HTMLElement): void {
    const open = item.getAttribute('data-open') !== 'false';
    const group = item.closest('.re-expand-group') as HTMLElement | null;
    if (group?.getAttribute('data-single') === 'true' && open === false) {
      group.querySelectorAll<HTMLElement>('.re-expand').forEach(it => it.setAttribute('data-open', 'false'));
    }
    item.setAttribute('data-open', open ? 'false' : 'true');
    this.emit();
  }

  /** Append a new empty item before the group's "Add another" button. */
  addExpandItem(group: HTMLElement, addBtn: HTMLElement): void {
    const tpl = document.createElement('template');
    tpl.innerHTML = this.expandItemHtml(true);
    const item = tpl.content.firstElementChild as HTMLElement;
    group.insertBefore(item, addBtn);
    this.emit();
    const title = item.querySelector('.re-expand__title') as HTMLElement | null;
    if (title) this.placeCaretAtStart(title);
  }

  /** Select a group → show its floating toolbar (Settings · Delete). */
  selectExpand(group: HTMLElement): void {
    if (this.selectedExpand() === group && this.expandToolbar().show) return;
    this.selectedExpand.set(group);
    const wrap = this.editable?.nativeElement?.parentElement;
    if (!wrap) return;
    const wr = wrap.getBoundingClientRect();
    const gr = group.getBoundingClientRect();
    this.expandToolbar.set({ show: true, top: Math.max(0, gr.top - wr.top - 40), left: gr.left - wr.left });
    // Re-position an already-open settings panel, but don't auto-open it.
    if (this.expandPanel().show) this.openExpandSettings();
  }

  /** Open the settings popover for the selected group (from the toolbar). */
  openExpandSettings(): void {
    const group = this.selectedExpand();
    const wrap = this.editable?.nativeElement?.parentElement;
    if (!group || !wrap) return;
    this.expDefault.set((group.getAttribute('data-default') as any) ?? 'first');
    this.expSingle.set(group.getAttribute('data-single') === 'true');
    this.expDir.set((group.getAttribute('data-dir') as any) ?? 'left');
    // Open just below the toolbar (draggable afterward), matching the
    // other element settings panels.
    const tb = this.expandToolbar();
    this.expandPanel.set({ show: true, top: tb.top + 44, left: tb.left });
  }

  /** Delete the selected expandable group. */
  deleteExpand(): void {
    this.selectedExpand()?.remove();
    this.closeExpand();
    this.emit();
  }

  /** Clear selection + hide the toolbar and settings panel. */
  closeExpand(): void {
    this.selectedExpand.set(null);
    if (this.expandToolbar().show) this.expandToolbar.set({ show: false, top: 0, left: 0 });
    if (this.expandPanel().show) this.expandPanel.set({ show: false, top: 0, left: 0 });
  }

  setExpandDefault(v: 'all' | 'first' | 'none'): void {
    this.expDefault.set(v);
    const g = this.selectedExpand(); if (!g) return;
    g.setAttribute('data-default', v);
    const items = [...g.querySelectorAll<HTMLElement>('.re-expand')];
    items.forEach((it, i) => it.setAttribute('data-open',
      v === 'all' ? 'true' : v === 'none' ? 'false' : (i === 0 ? 'true' : 'false')));
    this.emit();
  }
  setExpandSingle(v: boolean): void {
    this.expSingle.set(v);
    const g = this.selectedExpand(); if (!g) return;
    g.setAttribute('data-single', String(v));
    if (v) {
      // Collapse all but the first open item.
      let kept = false;
      g.querySelectorAll<HTMLElement>('.re-expand').forEach(it => {
        const open = it.getAttribute('data-open') !== 'false';
        if (open && !kept) { kept = true; } else { it.setAttribute('data-open', 'false'); }
      });
    }
    this.emit();
  }
  setExpandDir(v: 'left' | 'right'): void {
    this.expDir.set(v);
    const g = this.selectedExpand(); if (!g) return;
    g.setAttribute('data-dir', v);
    this.emit();
  }

  // ─── HTML embed element ───────────────────────────────────────────────────
  selectedEmbed = signal<HTMLElement | null>(null);
  embedToolbar  = signal<{ show: boolean; top: number; left: number }>({ show: false, top: 0, left: 0 });
  /** Edit-HTML panel state. */
  embedEdit     = signal<{ show: boolean; tab: 'html' | 'link'; code: string; url: string; error: string }>(
    { show: false, tab: 'html', code: '', url: '', error: '' });
  /** Edit-HTML panel position (draggable). */
  embedPanelPos = signal<{ top: number; left: number }>({ top: 0, left: 0 });
  /** Width / Height slider popovers. */
  embedSize     = signal<{ kind: 'width' | 'height' | null; value: number }>({ kind: null, value: 0 });
  embedAlignOpen = signal<boolean>(false);
  embedAlign    = signal<'left' | 'center' | 'right'>('center');
  embedWrap     = signal<boolean>(false);

  /** Insert an empty HTML embed (placeholder until the user adds code). */
  insertHtmlEmbed(): void {
    const html =
      `<div class="re-embed re-embed--empty" contenteditable="false" data-align="center" data-wrap="false" style="width:350px;">` +
        `<div class="re-embed__frame"></div>` +
      `</div>`;
    this.insertHtml(html);
    queueMicrotask(() => {
      const el = this.editable?.nativeElement.querySelector('.re-embed:last-of-type') as HTMLElement | null;
      if (el) { this.selectEmbed(el); this.openEmbedEdit(); }
    });
  }

  selectEmbed(el: HTMLElement): void {
    if (this.selectedEmbed() && this.selectedEmbed() !== el) this.selectedEmbed()!.classList.remove('is-selected');
    el.classList.add('is-selected');
    this.selectedEmbed.set(el);
    this.embedAlign.set((el.getAttribute('data-align') as any) ?? 'center');
    this.embedWrap.set(el.getAttribute('data-wrap') === 'true');
    const wrap = this.editable?.nativeElement?.parentElement;
    if (!wrap) return;
    const wr = wrap.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    this.embedToolbar.set({ show: true, top: Math.max(0, r.bottom - wr.top + 8), left: r.left - wr.left });
  }
  closeEmbed(): void {
    this.selectedEmbed()?.classList.remove('is-selected');
    this.selectedEmbed.set(null);
    this.embedToolbar.set({ show: false, top: 0, left: 0 });
    this.embedEdit.update(s => ({ ...s, show: false }));
    this.embedSize.set({ kind: null, value: 0 });
    this.embedAlignOpen.set(false);
  }

  openEmbedEdit(): void {
    const el = this.selectedEmbed(); if (!el) return;
    const frame = el.querySelector('.re-embed__frame') as HTMLElement | null;
    const iframe = frame?.querySelector('iframe');
    this.embedEdit.set({
      show: true,
      tab: iframe ? 'link' : 'html',
      code: iframe ? '' : (frame?.innerHTML.trim() ?? ''),
      url: iframe?.getAttribute('src') ?? '',
      error: '',
    });
    const tb = this.embedToolbar();
    this.embedPanelPos.set({ top: tb.top + 44, left: tb.left });
    this.embedSize.set({ kind: null, value: 0 });
    this.embedAlignOpen.set(false);
  }
  setEmbedTab(tab: 'html' | 'link'): void { this.embedEdit.update(s => ({ ...s, tab, error: '' })); }
  setEmbedCode(v: string): void { this.embedEdit.update(s => ({ ...s, code: v })); }
  setEmbedUrl(v: string): void { this.embedEdit.update(s => ({ ...s, url: v })); }

  saveEmbedCode(): void {
    const el = this.selectedEmbed(); if (!el) return;
    const frame = el.querySelector('.re-embed__frame') as HTMLElement | null; if (!frame) return;
    const e = this.embedEdit();
    if (e.tab === 'link') {
      const url = e.url.trim();
      if (!/^https:\/\/\S+$/i.test(url)) { this.embedEdit.update(s => ({ ...s, error: 'Enter a valid HTTPS URL.' })); return; }
      frame.innerHTML = `<iframe src="${url}" style="width:100%;height:360px;border:0;" loading="lazy" referrerpolicy="no-referrer" allowfullscreen></iframe>`;
    } else {
      const code = e.code.trim();
      if (!code) { this.embedEdit.update(s => ({ ...s, error: 'Paste some HTML to embed.' })); return; }
      // HTTPS-only: reject insecure http:// resource refs.
      if (/\b(src|href)\s*=\s*["']http:\/\//i.test(code)) {
        this.embedEdit.update(s => ({ ...s, error: 'Embed code must use HTTPS resources.' })); return;
      }
      frame.innerHTML = code;
    }
    el.classList.toggle('re-embed--empty', !frame.innerHTML.trim());
    this.embedEdit.update(s => ({ ...s, show: false, error: '' }));
    this.emit();
  }

  openEmbedSize(kind: 'width' | 'height'): void {
    const el = this.selectedEmbed(); if (!el) return;
    const frame = el.querySelector('.re-embed__frame') as HTMLElement | null;
    const ifr = frame?.querySelector('iframe') as HTMLElement | null;
    const cur = kind === 'width'
      ? parseInt(el.style.width || '350', 10) || 350
      : parseInt((ifr?.style.height || frame?.style.height || '360'), 10) || 360;
    this.embedSize.set({ kind, value: cur });
    this.embedEdit.update(s => ({ ...s, show: false }));
    this.embedAlignOpen.set(false);
  }
  setEmbedSizeValue(v: number): void {
    const el = this.selectedEmbed(); const s = this.embedSize();
    this.embedSize.set({ ...s, value: v });
    if (!el) return;
    if (s.kind === 'width') { el.style.width = `${v}px`; return; }
    // Height drives the iframe (link embeds) or the frame box (HTML snippets).
    const f = el.querySelector('.re-embed__frame') as HTMLElement | null;
    const ifr = f?.querySelector('iframe') as HTMLElement | null;
    if (ifr) ifr.style.height = `${v}px`;
    else if (f) f.style.height = `${v}px`;
    this.emit();
  }

  toggleEmbedAlignMenu(): void {
    this.embedAlignOpen.update(v => !v);
    this.embedEdit.update(s => ({ ...s, show: false }));
    this.embedSize.set({ kind: null, value: 0 });
  }
  setEmbedAlign(a: 'left' | 'center' | 'right'): void {
    this.embedAlign.set(a);
    const el = this.selectedEmbed(); if (el) { el.setAttribute('data-align', a); this.emit(); }
  }
  toggleEmbedWrap(): void {
    const v = !this.embedWrap();
    this.embedWrap.set(v);
    const el = this.selectedEmbed(); if (el) { el.setAttribute('data-wrap', String(v)); this.emit(); }
  }
  deleteEmbed(): void { this.selectedEmbed()?.remove(); this.closeEmbed(); this.emit(); }

  // ─── Poll element ─────────────────────────────────────────────────────────
  selectedPoll = signal<HTMLElement | null>(null);
  pollToolbar  = signal<{ show: boolean; top: number; left: number }>({ show: false, top: 0, left: 0 });
  pollLayoutOpen = signal<boolean>(false);
  pollPanel    = signal<{ show: boolean; top: number; left: number; tab: 'layout' | 'design' | 'settings' }>(
    { show: false, top: 0, left: 0, tab: 'layout' });
  // Settings mirrors (read from / written to the poll's data-*).
  pollLayout   = signal<'list' | 'grid'>('list');
  pollQImage   = signal<boolean>(false);
  pollAImage   = signal<boolean>(false);
  pollDir      = signal<'left' | 'right'>('left');
  pollBgKind   = signal<'color' | 'gradient' | 'image'>('color');
  pollBgValue  = signal<string>('#0f172a');   // hex (color) or CSS gradient string
  pollBgImage  = signal<string>('');          // data URL / image src
  pollRadius   = signal<number>(0);
  pollAnsRadius = signal<number>(0);
  pollVoteWho  = signal<'members' | 'everyone'>('everyone');
  pollMulti    = signal<boolean>(false);
  pollResults  = signal<'everyone' | 'voters' | 'onlyme'>('voters');
  pollShowCount = signal<boolean>(true);
  pollShowVoters = signal<boolean>(true);

  private pollAnswerHtml(withImg: boolean): string {
    return `<div class="re-poll__ans">` +
      (withImg ? `<div class="re-poll__aimg" data-cell-image contenteditable="false">${POLL_ADD_IMG}</div>` : '') +
      `<span class="re-poll__ans-text" contenteditable="true" data-placeholder="Write an answer"></span>` +
      `<button type="button" class="re-poll__ans-remove" contenteditable="false" title="Remove answer">` +
        `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>` +
      `</button>` +
    `</div>`;
  }

  /** Insert a poll. type: 'simple' (list), 'image' (question image + list),
   *  'grid' (answer cards with images). */
  insertPoll(type: 'simple' | 'image' | 'grid'): void {
    const layout: 'list' | 'grid' = type === 'grid' ? 'grid' : 'list';
    const qImage = type === 'image';
    const aImage = type === 'grid';
    const ans = this.pollAnswerHtml(aImage);
    const html =
      `<div class="re-poll" contenteditable="false" data-layout="${layout}" data-q-image="${qImage}" data-a-image="${aImage}" ` +
        `data-dir="left" data-bg-kind="color" data-bg-value="#0f172a" data-bg-image="" data-poll-radius="0" data-ans-radius="0" ` +
        `data-vote-who="everyone" data-multi="false" data-results-who="voters" data-show-count="true" data-show-voters="true" ` +
        `style="background-color:#0f172a;">` +
        `<div class="re-poll__inner">` +
          (qImage ? `<div class="re-poll__qimg" data-cell-image contenteditable="false">${POLL_ADD_IMG}</div>` : '') +
          `<div class="re-poll__q" contenteditable="true" data-placeholder="Ask your question"></div>` +
          `<div class="re-poll__answers">${ans}${ans}` +
            `<button type="button" class="re-poll__add" contenteditable="false">+ Add answer</button>` +
          `</div>` +
        `</div>` +
      `</div>`;
    this.insertHtml(html);
    queueMicrotask(() => {
      const el = this.editable?.nativeElement.querySelector('.re-poll:last-of-type') as HTMLElement | null;
      if (el) { this.selectPoll(el); const q = el.querySelector('.re-poll__q') as HTMLElement | null; if (q) this.placeCaretAtStart(q); }
    });
  }

  selectPoll(el: HTMLElement): void {
    if (this.selectedPoll() && this.selectedPoll() !== el) this.selectedPoll()!.classList.remove('is-selected');
    el.classList.add('is-selected');
    this.selectedPoll.set(el);
    // Seed mirrors from data-*.
    this.pollLayout.set((el.getAttribute('data-layout') as any) ?? 'list');
    this.pollQImage.set(el.getAttribute('data-q-image') === 'true');
    this.pollAImage.set(el.getAttribute('data-a-image') === 'true');
    this.pollDir.set((el.getAttribute('data-dir') as any) ?? 'left');
    this.pollBgKind.set((el.getAttribute('data-bg-kind') as any) ?? 'color');
    this.pollBgValue.set(el.getAttribute('data-bg-value') || el.getAttribute('data-bg-color') || '#0f172a');
    this.pollBgImage.set(el.getAttribute('data-bg-image') || '');
    this.pollRadius.set(+(el.getAttribute('data-poll-radius') || 0));
    this.pollAnsRadius.set(+(el.getAttribute('data-ans-radius') || 0));
    this.pollVoteWho.set((el.getAttribute('data-vote-who') as any) ?? 'everyone');
    this.pollMulti.set(el.getAttribute('data-multi') === 'true');
    this.pollResults.set((el.getAttribute('data-results-who') as any) ?? 'voters');
    this.pollShowCount.set(el.getAttribute('data-show-count') !== 'false');
    this.pollShowVoters.set(el.getAttribute('data-show-voters') !== 'false');
    const wrap = this.editable?.nativeElement?.parentElement;
    if (!wrap) return;
    const wr = wrap.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    this.pollToolbar.set({ show: true, top: Math.max(0, r.top - wr.top - 40), left: r.left - wr.left });
  }
  closePoll(): void {
    this.selectedPoll()?.classList.remove('is-selected');
    this.selectedPoll.set(null);
    this.pollToolbar.set({ show: false, top: 0, left: 0 });
    this.pollPanel.update(s => ({ ...s, show: false }));
    this.pollLayoutOpen.set(false);
  }
  openPollPanel(tab: 'layout' | 'design' | 'settings'): void {
    const tb = this.pollToolbar();
    this.pollPanel.set({ show: true, top: tb.top + 44, left: tb.left, tab });
    this.pollLayoutOpen.set(false);
  }
  togglePollLayoutMenu(): void { this.pollLayoutOpen.update(v => !v); }
  deletePoll(): void { this.selectedPoll()?.remove(); this.closePoll(); this.emit(); }

  addPollAnswer(): void {
    const el = this.selectedPoll(); if (!el) return;
    const list = el.querySelector('.re-poll__answers'); const addBtn = el.querySelector('.re-poll__add');
    if (!list || !addBtn) return;
    const tpl = document.createElement('template');
    tpl.innerHTML = this.pollAnswerHtml(this.pollAImage());
    const ans = tpl.content.firstElementChild as HTMLElement;
    list.insertBefore(ans, addBtn);
    this.emit();
    const t = ans.querySelector('.re-poll__ans-text') as HTMLElement | null; if (t) this.placeCaretAtStart(t);
  }
  removePollAnswer(ansEl: HTMLElement): void {
    const el = this.selectedPoll();
    // Keep at least one answer.
    if (el && el.querySelectorAll('.re-poll__ans').length <= 1) return;
    ansEl.remove();
    this.emit();
  }

  /** Generic data-attr setter + signal sync + emit. */
  private setPollAttr(name: string, value: string): void {
    const el = this.selectedPoll(); if (!el) return;
    el.setAttribute(name, value);
    this.emit();
  }
  setPollLayout(v: 'list' | 'grid'): void { this.pollLayout.set(v); this.setPollAttr('data-layout', v); this.pollLayoutOpen.set(false); }
  setPollDir(v: 'left' | 'right'): void { this.pollDir.set(v); this.setPollAttr('data-dir', v); }

  /** Apply the current background (color / gradient / image) to the poll. */
  private applyPollBg(): void {
    const el = this.selectedPoll(); if (!el) return;
    const kind = this.pollBgKind();
    el.setAttribute('data-bg-kind', kind);
    el.setAttribute('data-bg-value', this.pollBgValue());
    el.setAttribute('data-bg-image', this.pollBgImage());
    if (kind === 'image' && this.pollBgImage()) {
      el.style.backgroundColor = '';
      el.style.backgroundImage = `url("${this.pollBgImage()}")`;
    } else if (kind === 'gradient') {
      el.style.backgroundImage = '';
      el.style.background = this.pollBgValue();
    } else {
      el.style.backgroundImage = '';
      el.style.backgroundColor = this.pollBgValue();
    }
    this.emit();
  }
  /** Color/gradient value from the shared colors-panel. */
  setPollBgColor(v: string): void {
    this.pollBgValue.set(v);
    this.pollBgKind.set(v.includes('gradient') ? 'gradient' : 'color');
    this.applyPollBg();
  }
  setPollBgKind(k: 'color' | 'gradient' | 'image'): void {
    this.pollBgKind.set(k);
    if (k === 'gradient' && !this.pollBgValue().includes('gradient')) {
      this.pollBgValue.set('linear-gradient(180deg, #0f172a 0%, #334155 100%)');
    } else if (k === 'color' && this.pollBgValue().includes('gradient')) {
      this.pollBgValue.set('#0f172a');
    }
    this.applyPollBg();
  }
  /** Ask the host to open its media library for the poll background. */
  pickPollBgImage(): void { this.pollBgImageClick.emit(); }
  /** Host callback with the chosen media URL. */
  setPollBgImageUrl(url: string): void {
    if (!url) return;
    this.pollBgImage.set(url);
    this.pollBgKind.set('image');
    this.applyPollBg();
  }
  removePollBgImage(): void { this.pollBgImage.set(''); this.pollBgKind.set('color'); this.applyPollBg(); }
  setPollRadius(v: number): void { this.pollRadius.set(v); const el = this.selectedPoll(); if (el) { el.setAttribute('data-poll-radius', String(v)); el.style.borderRadius = `${v}px`; this.emit(); } }
  setPollAnsRadius(v: number): void { this.pollAnsRadius.set(v); const el = this.selectedPoll(); if (el) { el.setAttribute('data-ans-radius', String(v)); el.style.setProperty('--poll-ans-radius', `${v}px`); this.emit(); } }
  setPollVoteWho(v: 'members' | 'everyone'): void { this.pollVoteWho.set(v); this.setPollAttr('data-vote-who', v); }
  togglePollMulti(): void { const v = !this.pollMulti(); this.pollMulti.set(v); this.setPollAttr('data-multi', String(v)); }
  setPollResults(v: 'everyone' | 'voters' | 'onlyme'): void { this.pollResults.set(v); this.setPollAttr('data-results-who', v); }
  togglePollShowCount(): void { const v = !this.pollShowCount(); this.pollShowCount.set(v); this.setPollAttr('data-show-count', String(v)); }
  togglePollShowVoters(): void { const v = !this.pollShowVoters(); this.pollShowVoters.set(v); this.setPollAttr('data-show-voters', String(v)); }

  /** Toggle question / answer images — rebuilds the affected cells. */
  togglePollQImage(): void {
    const el = this.selectedPoll(); if (!el) return;
    const v = !this.pollQImage(); this.pollQImage.set(v); el.setAttribute('data-q-image', String(v));
    const inner = el.querySelector('.re-poll__inner'); const q = el.querySelector('.re-poll__q');
    const existing = el.querySelector('.re-poll__qimg');
    if (v && !existing && inner && q) {
      const d = document.createElement('div'); d.className = 're-poll__qimg'; d.setAttribute('data-cell-image', ''); d.setAttribute('contenteditable', 'false'); d.innerHTML = POLL_ADD_IMG;
      inner.insertBefore(d, q);
    } else if (!v && existing) existing.remove();
    this.emit();
  }
  togglePollAImage(): void {
    const el = this.selectedPoll(); if (!el) return;
    const v = !this.pollAImage(); this.pollAImage.set(v); el.setAttribute('data-a-image', String(v));
    el.querySelectorAll('.re-poll__ans').forEach(a => {
      const existing = a.querySelector('.re-poll__aimg');
      if (v && !existing) {
        const d = document.createElement('div'); d.className = 're-poll__aimg'; d.setAttribute('data-cell-image', ''); d.setAttribute('contenteditable', 'false'); d.innerHTML = POLL_ADD_IMG;
        a.insertBefore(d, a.firstChild);
      } else if (!v && existing) existing.remove();
    });
    this.emit();
  }

  // ─── Product element ──────────────────────────────────────────────────────
  selectedProduct = signal<HTMLElement | null>(null);
  prodToolbar     = signal<{ show: boolean; top: number; left: number }>({ show: false, top: 0, left: 0 });
  prodPresetOpen  = signal<boolean>(false);
  prodSizeOpen    = signal<boolean>(false);
  prodSize        = signal<'compact' | 'standard' | 'extended' | 'original'>('standard');
  prodPanel       = signal<{ show: boolean; top: number; left: number; tab: 'settings' | 'layout' | 'design' }>(
    { show: false, top: 0, left: 0, tab: 'settings' });
  /** The product the next picker result should fill — null = insert new. */
  private prodPendingReplace: HTMLElement | null = null;

  // Settings mirrors (read from / written to the card's data-*).
  prodShowImage   = signal<boolean>(true);
  prodShowPrice   = signal<boolean>(true);
  prodShowButton  = signal<boolean>(true);
  prodBtnText     = signal<string>('Buy Now');
  prodShowRibbon  = signal<boolean>(false);
  prodRibbonText  = signal<string>('Sale');
  // Layout mirrors.
  prodImgPos      = signal<'left' | 'top' | 'right'>('left');
  prodImgRatio    = signal<'square' | 'landscape'>('square');
  prodImgFit      = signal<'fill' | 'fit'>('fill');
  prodAlign       = signal<'left' | 'center' | 'right'>('left');
  prodTpLayout    = signal<'stack' | 'inline'>('stack');
  prodRibbonPlace = signal<'image' | 'info'>('info');
  // Design mirrors.
  prodPrimary     = signal<string>('#0f172a');
  prodSecondary   = signal<string>('#475569');
  prodFill        = signal<string>('');   // '' = transparent
  prodBorderColor = signal<string>('#e2e8f0');
  prodBorderWidth = signal<number>(1);
  prodRadius      = signal<number>(0);
  prodPad         = signal<boolean>(true);

  /** Layout presets shown in the toolbar "Presets" popover. Each one is a
   *  combination of image position + title/price layout + alignment. */
  readonly prodPresets: { id: number; name: string; pos: 'left' | 'top' | 'right'; tp: 'stack' | 'inline'; align: 'left' | 'center' | 'right'; thumb: SafeHtml }[] = [
    { id: 1, name: 'Image left',          pos: 'left',  tp: 'stack',  align: 'left',   thumb: this.prodPresetThumb('left',  'stack') },
    { id: 2, name: 'Image top',           pos: 'top',   tp: 'stack',  align: 'left',   thumb: this.prodPresetThumb('top',   'stack') },
    { id: 3, name: 'Image right',         pos: 'right', tp: 'stack',  align: 'left',   thumb: this.prodPresetThumb('right', 'stack') },
    { id: 4, name: 'Image top, inline',   pos: 'top',   tp: 'inline', align: 'center', thumb: this.prodPresetThumb('top',   'inline') },
    { id: 5, name: 'Image top, centered', pos: 'top',   tp: 'stack',  align: 'center', thumb: this.prodPresetThumb('top',   'stack') },
  ];
  private prodPresetThumb(pos: 'left' | 'top' | 'right', tp: 'stack' | 'inline'): SafeHtml {
    const img = pos === 'top'
      ? '<rect x="6" y="6" width="76" height="30" rx="3" fill="#cbd5e1"/>'
      : pos === 'right'
        ? '<rect x="50" y="6" width="32" height="44" rx="3" fill="#cbd5e1"/>'
        : '<rect x="6" y="6" width="32" height="44" rx="3" fill="#cbd5e1"/>';
    const ix = pos === 'right' ? 6 : pos === 'left' ? 44 : 6;
    const iy = pos === 'top' ? 42 : 12;
    const line = (y: number, w: number, c: string) => `<rect x="${ix}" y="${y}" width="${w}" height="4" rx="2" fill="${c}"/>`;
    const info = tp === 'inline'
      ? line(iy, 40, '#94a3b8') + `<rect x="${ix + 44}" y="${iy}" width="16" height="4" rx="2" fill="#2563eb"/>`
      : line(iy, 36, '#94a3b8') + line(iy + 9, 18, '#2563eb');
    const btn = `<rect x="${ix}" y="${iy + (tp === 'inline' ? 12 : 21)}" width="24" height="8" rx="2" fill="#0f172a"/>`;
    return this.sanitizer.bypassSecurityTrustHtml(`<svg viewBox="0 0 88 56" width="100%" height="100%">${img}${info}${btn}</svg>`);
  }

  /** Build the product-card HTML from a picked product. */
  private buildProductCard(d: { id: string; name: string; price: string; image: string }): string {
    const img = d.image
      ? `<img src="${escapeAttr(d.image)}" alt=""/>`
      : `<div class="re-product__noimg"><svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z"/></svg></div>`;
    return `<div class="re-product re-size-standard" contenteditable="false" data-pid="${escapeAttr(d.id)}" ` +
      `data-show-image="true" data-show-price="true" data-show-button="true" data-show-ribbon="false" ` +
      `data-btn-text="Buy Now" data-ribbon-text="Sale" data-size="standard" ` +
      `data-img-pos="left" data-img-ratio="square" data-img-fit="fill" ` +
      `data-align="left" data-tp-layout="stack" data-ribbon-place="info" ` +
      `data-primary="#0f172a" data-secondary="#475569" data-fill="" data-border-color="#e2e8f0" data-border-width="1" data-radius="0" data-pad="true" ` +
      `style="--rp-primary:#0f172a;--rp-secondary:#475569;border:1px solid #e2e8f0;border-radius:0;">` +
        `<div class="re-product__card">` +
          `<div class="re-product__media"><span class="re-product__ribbon re-product__ribbon--img">Sale</span>${img}</div>` +
          `<div class="re-product__info">` +
            `<span class="re-product__ribbon re-product__ribbon--info">Sale</span>` +
            `<div class="re-product__title">${escapeText(d.name)}</div>` +
            `<div class="re-product__price">${escapeText(d.price)}</div>` +
            `<a class="re-product__btn" href="#" onclick="return false">Buy Now</a>` +
          `</div>` +
        `</div>` +
      `</div>`;
  }

  /** Public — host calls this after the user picks a product. Either
   *  inserts a new card or replaces the product in the selected one. */
  setProductCard(d: { id: string; name: string; price: string; image: string }): void {
    const replace = this.prodPendingReplace;
    this.prodPendingReplace = null;
    if (replace) {
      replace.setAttribute('data-pid', d.id);
      const titleEl = replace.querySelector('.re-product__title');
      const priceEl = replace.querySelector('.re-product__price');
      const mediaEl = replace.querySelector('.re-product__media');
      if (titleEl) titleEl.textContent = d.name;
      if (priceEl) priceEl.textContent = d.price;
      if (mediaEl) {
        const oldImg = mediaEl.querySelector('img, .re-product__noimg');
        const ribbon = mediaEl.querySelector('.re-product__ribbon--img')?.outerHTML ?? '';
        mediaEl.innerHTML = ribbon + (d.image
          ? `<img src="${escapeAttr(d.image)}" alt=""/>`
          : `<div class="re-product__noimg"></div>`);
        void oldImg;
      }
      this.emit();
      return;
    }
    this.insertHtml(this.buildProductCard(d));
    queueMicrotask(() => {
      const el = this.editable?.nativeElement.querySelector('.re-product:last-of-type') as HTMLElement | null;
      if (el) this.selectProduct(el);
    });
  }

  /** Host asks to open the picker (initial insert). */
  insertProduct(): void { this.prodPendingReplace = null; this.productPickClick.emit(); }
  /** Toolbar "Change product" — keep current card, swap its product. */
  changeProduct(): void { this.prodPendingReplace = this.selectedProduct(); this.productPickClick.emit(); }

  selectProduct(el: HTMLElement): void {
    if (this.selectedProduct() && this.selectedProduct() !== el) this.selectedProduct()!.classList.remove('is-selected');
    el.classList.add('is-selected');
    this.selectedProduct.set(el);
    this.prodShowImage.set(el.getAttribute('data-show-image') !== 'false');
    this.prodShowPrice.set(el.getAttribute('data-show-price') !== 'false');
    this.prodShowButton.set(el.getAttribute('data-show-button') !== 'false');
    this.prodBtnText.set(el.getAttribute('data-btn-text') || 'Buy Now');
    this.prodShowRibbon.set(el.getAttribute('data-show-ribbon') === 'true');
    this.prodRibbonText.set(el.getAttribute('data-ribbon-text') || 'Sale');
    this.prodImgPos.set((el.getAttribute('data-img-pos') as any) ?? 'left');
    this.prodImgRatio.set((el.getAttribute('data-img-ratio') as any) ?? 'square');
    this.prodImgFit.set((el.getAttribute('data-img-fit') as any) ?? 'fill');
    this.prodAlign.set((el.getAttribute('data-align') as any) ?? 'left');
    this.prodTpLayout.set((el.getAttribute('data-tp-layout') as any) ?? 'stack');
    this.prodRibbonPlace.set((el.getAttribute('data-ribbon-place') as any) ?? 'info');
    this.prodPrimary.set(el.getAttribute('data-primary') || '#0f172a');
    this.prodSecondary.set(el.getAttribute('data-secondary') || '#475569');
    this.prodFill.set(el.getAttribute('data-fill') || '');
    this.prodBorderColor.set(el.getAttribute('data-border-color') || '#e2e8f0');
    this.prodBorderWidth.set(+(el.getAttribute('data-border-width') || 1));
    this.prodRadius.set(+(el.getAttribute('data-radius') || 0));
    this.prodPad.set(el.getAttribute('data-pad') !== 'false');
    this.prodSize.set((el.getAttribute('data-size') as any) ?? 'standard');
    const wrap = this.editable?.nativeElement?.parentElement;
    if (!wrap) return;
    const wr = wrap.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    this.prodToolbar.set({ show: true, top: Math.max(0, r.top - wr.top - 40), left: r.left - wr.left });
  }
  closeProduct(): void {
    this.selectedProduct()?.classList.remove('is-selected');
    this.selectedProduct.set(null);
    this.prodToolbar.set({ show: false, top: 0, left: 0 });
    this.prodPanel.update(s => ({ ...s, show: false }));
    this.prodPresetOpen.set(false);
    this.prodSizeOpen.set(false);
  }
  openProdPanel(tab: 'settings' | 'layout' | 'design'): void {
    const tb = this.prodToolbar();
    this.prodPanel.set({ show: true, top: tb.top + 44, left: tb.left, tab });
    this.prodPresetOpen.set(false);
    this.prodSizeOpen.set(false);
  }
  toggleProdPresetMenu(): void { this.prodSizeOpen.set(false); this.prodPresetOpen.update(v => !v); }
  toggleProdSizeMenu(): void { this.prodPresetOpen.set(false); this.prodSizeOpen.update(v => !v); }
  /** Width preset — mirrors the figure size control (Compact / Standard /
   *  Extended / Original), applied to the whole product card. */
  setProdSize(v: 'compact' | 'standard' | 'extended' | 'original'): void {
    const el = this.selectedProduct(); if (!el) return;
    el.classList.remove('re-size-compact', 're-size-standard', 're-size-extended', 're-size-original');
    el.classList.add(`re-size-${v}`);
    el.setAttribute('data-size', v);
    this.prodSize.set(v);
    this.prodSizeOpen.set(false);
    this.emit();
  }
  deleteProduct(): void { this.selectedProduct()?.remove(); this.closeProduct(); this.emit(); }

  /** Generic data-attr setter (CSS-driven layout/visibility) + emit. */
  private setProdAttr(name: string, value: string): void {
    const el = this.selectedProduct(); if (!el) return;
    el.setAttribute(name, value);
    this.emit();
  }
  // Settings.
  toggleProdImage(): void  { const v = !this.prodShowImage();  this.prodShowImage.set(v);  this.setProdAttr('data-show-image', String(v)); }
  toggleProdPrice(): void  { const v = !this.prodShowPrice();  this.prodShowPrice.set(v);  this.setProdAttr('data-show-price', String(v)); }
  toggleProdButton(): void { const v = !this.prodShowButton(); this.prodShowButton.set(v); this.setProdAttr('data-show-button', String(v)); }
  toggleProdRibbon(): void { const v = !this.prodShowRibbon(); this.prodShowRibbon.set(v); this.setProdAttr('data-show-ribbon', String(v)); }
  setProdBtnText(v: string): void {
    this.prodBtnText.set(v);
    const el = this.selectedProduct(); if (!el) return;
    el.setAttribute('data-btn-text', v);
    const b = el.querySelector('.re-product__btn'); if (b) b.textContent = v || 'Buy Now';
    this.emit();
  }
  setProdRibbonText(v: string): void {
    this.prodRibbonText.set(v);
    const el = this.selectedProduct(); if (!el) return;
    el.setAttribute('data-ribbon-text', v);
    el.querySelectorAll('.re-product__ribbon').forEach(r => r.textContent = v || 'Sale');
    this.emit();
  }
  // Layout.
  setProdImgPos(v: 'left' | 'top' | 'right'): void   { this.prodImgPos.set(v);   this.setProdAttr('data-img-pos', v); }
  setProdImgRatio(v: 'square' | 'landscape'): void   { this.prodImgRatio.set(v); this.setProdAttr('data-img-ratio', v); }
  setProdImgFit(v: 'fill' | 'fit'): void             { this.prodImgFit.set(v);   this.setProdAttr('data-img-fit', v); }
  setProdAlign(v: 'left' | 'center' | 'right'): void { this.prodAlign.set(v);    this.setProdAttr('data-align', v); }
  setProdTpLayout(v: 'stack' | 'inline'): void       { this.prodTpLayout.set(v); this.setProdAttr('data-tp-layout', v); }
  setProdRibbonPlace(v: 'image' | 'info'): void      { this.prodRibbonPlace.set(v); this.setProdAttr('data-ribbon-place', v); }
  applyProdPreset(id: number): void {
    const p = this.prodPresets.find(x => x.id === id); if (!p) return;
    this.setProdImgPos(p.pos);
    this.setProdTpLayout(p.tp);
    this.setProdAlign(p.align);
    this.prodPresetOpen.set(false);
  }
  // Design.
  private applyProdDesign(): void {
    const el = this.selectedProduct(); if (!el) return;
    el.style.setProperty('--rp-primary', this.prodPrimary());
    el.style.setProperty('--rp-secondary', this.prodSecondary());
    el.style.background = this.prodFill() || 'transparent';
    el.style.border = this.prodBorderWidth() > 0 ? `${this.prodBorderWidth()}px solid ${this.prodBorderColor()}` : 'none';
    el.style.borderRadius = `${this.prodRadius()}px`;
    el.setAttribute('data-primary', this.prodPrimary());
    el.setAttribute('data-secondary', this.prodSecondary());
    el.setAttribute('data-fill', this.prodFill());
    el.setAttribute('data-border-color', this.prodBorderColor());
    el.setAttribute('data-border-width', String(this.prodBorderWidth()));
    el.setAttribute('data-radius', String(this.prodRadius()));
    this.emit();
  }
  setProdPrimary(v: string): void     { this.prodPrimary.set(v);     this.applyProdDesign(); }
  setProdSecondary(v: string): void   { this.prodSecondary.set(v);   this.applyProdDesign(); }
  setProdFill(v: string): void        { this.prodFill.set(v);        this.applyProdDesign(); }
  setProdBorderColor(v: string): void { this.prodBorderColor.set(v); this.applyProdDesign(); }
  setProdBorderWidth(v: number): void { this.prodBorderWidth.set(v); this.applyProdDesign(); }
  setProdRadius(v: number): void      { this.prodRadius.set(v);      this.applyProdDesign(); }
  toggleProdPad(): void { const v = !this.prodPad(); this.prodPad.set(v); this.setProdAttr('data-pad', String(v)); }
  // Resets.
  resetProdSettings(): void {
    this.prodShowImage.set(true);  this.setProdAttr('data-show-image', 'true');
    this.prodShowPrice.set(true);  this.setProdAttr('data-show-price', 'true');
    this.prodShowButton.set(true); this.setProdAttr('data-show-button', 'true');
    this.setProdBtnText('Buy Now');
    this.prodShowRibbon.set(false); this.setProdAttr('data-show-ribbon', 'false');
    this.setProdRibbonText('Sale');
  }
  resetProdLayout(): void {
    this.setProdImgPos('left'); this.setProdImgRatio('square'); this.setProdImgFit('fill');
    this.setProdAlign('left');  this.setProdTpLayout('stack');  this.setProdRibbonPlace('info');
  }
  resetProdDesign(): void {
    this.prodPrimary.set('#0f172a'); this.prodSecondary.set('#475569');
    this.prodFill.set(''); this.prodBorderColor.set('#e2e8f0');
    this.prodBorderWidth.set(1); this.prodRadius.set(0);
    this.applyProdDesign();
    this.prodPad.set(true); this.setProdAttr('data-pad', 'true');
  }

  insertHtml(html: string): void {
    if (!html) return;
    // After the inserted DOM + caret settle (this method has many early
    // returns), recompute the floating "+"/placeholder and slash state so
    // a stale hint never lingers over freshly-inserted content (e.g. a
    // table dropped on the first line).
    queueMicrotask(() => {
      this.ensureTrailingBlock();
      this.refreshAddBtn();
      this.updateSlashMenu();
    });
    this.editable.nativeElement.focus();
    const sel = window.getSelection();
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const frag = tpl.content.cloneNode(true) as DocumentFragment;
    const lastNode = frag.lastChild;

    // Block banner-inside-banner: if the new content includes a
    // banner section AND the insertion target is inside an existing
    // banner, escape to AFTER the outer banner so we never produce
    // a nested layout-wrapper tree.
    const fragHasBanner = !!(tpl.content.querySelector('section.re-banner, [data-layout-banner]'));
    if (fragHasBanner) {
      const col = this.selectedColumn();
      const caretEl = sel && sel.rangeCount > 0
        ? (sel.getRangeAt(0).startContainer.nodeType === Node.ELEMENT_NODE
            ? sel.getRangeAt(0).startContainer as Element
            : sel.getRangeAt(0).startContainer.parentElement)
        : null;
      const outerBanner = (col?.closest('section.re-banner') as HTMLElement | null)
                       ?? (caretEl?.closest('section.re-banner') as HTMLElement | null)
                       ?? (this.cellElementRef?.closest('section.re-banner') as HTMLElement | null);
      if (outerBanner && outerBanner.parentNode) {
        const insertedFirst = frag.firstChild as Node | null;
        outerBanner.parentNode.insertBefore(frag, outerBanner.nextSibling);
        this.ensureBannerBookends();
        // Drop the caret into the bookend AFTER the new banner so the
        // user has a reachable cursor position instead of landing on
        // the banner itself (contenteditable=false → no caret).
        const newBanner = (insertedFirst && insertedFirst.nodeType === Node.ELEMENT_NODE && (insertedFirst as Element).matches('section.re-banner'))
          ? insertedFirst as HTMLElement
          : (lastNode && lastNode.nodeType === Node.ELEMENT_NODE && (lastNode as Element).matches('section.re-banner'))
              ? lastNode as HTMLElement
              : null;
        const trailing = newBanner?.nextElementSibling as HTMLElement | null;
        if (trailing && trailing.tagName === 'P') this.placeCaretAtStart(trailing);
        this.emit();
        this.refreshState();
        return;
      }
    }

    // If a banner column is currently selected (the user just focused
    // a cell), insert INTO that cell's content area instead of at the
    // document caret. Without this, picking "Image" or "Button" from
    // the side panel would drop the element at the top-level after
    // the banner, not inside the focused column.
    const col = this.selectedColumn();
    if (col) {
      const target = (col.querySelector(':scope > [data-layout-cell-content]') as HTMLElement | null) ?? col;
      target.appendChild(frag);
      // Park caret at the end of the appended content so subsequent
      // typing continues inside the cell.
      if (lastNode) {
        const after = document.createRange();
        after.setStartAfter(lastNode);
        after.collapse(true);
        sel?.removeAllRanges();
        sel?.addRange(after);
      }
      this.normalizeBlockNesting();
      this.emit();
      this.refreshState();
      return;
    }

    if (!sel || sel.rangeCount === 0) {
      // No caret yet — append at the end.
      this.editable.nativeElement.insertAdjacentHTML('beforeend', html);
      this.emit();
      this.refreshState();
      return;
    }

    // Check if the caret sits inside an element that CAN'T hold the
    // inserted block (an <a>, <button>, <img>, etc. — inline / void
    // wrappers). If so, escape to the nearest block ancestor and
    // insert AFTER it, so a Banner doesn't end up wedged inside a
    // button's anchor markup. Picked-element ref also forces this
    // route since clicking a button doesn't always move the caret.
    const range = sel.getRangeAt(0);
    if (!range.collapsed) range.deleteContents();
    const anchorEl = range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as Element)
      : (range.startContainer.parentElement as Element | null);
    const inlineWrap = (anchorEl?.closest('a, button, img') as HTMLElement | null)
                    ?? (this.cellElementRef && (this.cellElementRef.matches('a, button, img') ? this.cellElementRef : null));
    if (inlineWrap && this.editable.nativeElement.contains(inlineWrap)) {
      const block = (inlineWrap.closest('p, h1, h2, h3, h4, h5, h6, blockquote, li, div, section, figure') as HTMLElement | null) ?? inlineWrap;
      // Insert AFTER the block — keeps the inserted content as a
      // sibling of the host paragraph rather than nesting it inside
      // the inline button/anchor wrapper.
      const parent = block.parentNode;
      if (parent) {
        parent.insertBefore(frag, block.nextSibling);
        if (lastNode) {
          const after = document.createRange();
          after.setStartAfter(lastNode);
          after.collapse(true);
          sel.removeAllRanges();
          sel.addRange(after);
        }
        this.normalizeBlockNesting();
        this.emit();
        this.refreshState();
        return;
      }
    }

    const insertedFirst = frag.firstChild as Node | null;
    range.insertNode(frag);

    // If the inserted content is (or contains) a banner, drop the
    // caret into the editable bookend after it so the user can keep
    // typing/pressing Enter — banners themselves are contenteditable
    // =false and won't accept the caret.
    const insertedBanner = (insertedFirst && insertedFirst.nodeType === Node.ELEMENT_NODE
        && (insertedFirst as Element).matches('section.re-banner, [data-layout-banner]'))
      ? insertedFirst as HTMLElement
      : null;
    this.ensureBannerBookends();
    if (insertedBanner) {
      const trailing = insertedBanner.nextElementSibling as HTMLElement | null;
      if (trailing && trailing.tagName === 'P') this.placeCaretAtStart(trailing);
    } else if (lastNode) {
      const after = document.createRange();
      after.setStartAfter(lastNode);
      after.collapse(true);
      sel.removeAllRanges();
      sel.addRange(after);
    }
    this.normalizeBlockNesting();
    this.emit();
    this.refreshState();
  }

  // ─── Toolbar handlers ───────────────────────────────────────────────────
  /** `mousedown` + `preventDefault` preserves the editor selection
   *  (otherwise clicking the button strips focus before the command
   *  runs and execCommand operates on an empty range). */
  cmd(ev: Event, command: string, value?: string): void {
    ev.preventDefault();
    this.editable.nativeElement.focus();
    document.execCommand(command, false, value);
    this.normalizeBlockNesting();
    this.emit();
    this.refreshState();
  }

  /** Banners (and other top-level contenteditable=false blocks) reject
   *  the caret, so without an editable paragraph immediately before /
   *  after them the user can't position the cursor next to the block
   *  to type or press Enter. Walk every banner and add empty
   *  `<p><br></p>` bookends where missing. Safe to call repeatedly —
   *  only inserts a bookend when the neighbour is missing or another
   *  contenteditable=false block. */
  private ensureBannerBookends(): void {
    const editable = this.editable?.nativeElement;
    if (!editable) return;
    const banners = editable.querySelectorAll<HTMLElement>('section.re-banner, [data-layout-banner]');
    const makeBookend = (): HTMLElement => {
      const p = document.createElement('p');
      p.appendChild(document.createElement('br'));
      return p;
    };
    const needsBookend = (n: ChildNode | null): boolean => {
      if (!n) return true;
      if (n.nodeType !== Node.ELEMENT_NODE) return false;
      const el = n as Element;
      // An adjacent text/inline content keeps the caret reachable; only
      // bookend when the neighbour is another non-editable block.
      if (el.matches('section.re-banner, [data-layout-banner], figure, hr')) return true;
      return false;
    };
    banners.forEach((b) => {
      const parent = b.parentElement;
      if (!parent) return;
      if (needsBookend(b.previousSibling)) parent.insertBefore(makeBookend(), b);
      if (needsBookend(b.nextSibling))     parent.insertBefore(makeBookend(), b.nextSibling);
    });
  }

  /** Place the caret at the very start of a node — used to drop the
   *  user into a freshly-created bookend paragraph after inserting a
   *  banner so they immediately have a reachable editable spot. */
  private placeCaretAtStart(node: Node): void {
    const sel = window.getSelection(); if (!sel) return;
    const r = document.createRange();
    r.setStart(node, 0);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
  }

  /** Fix invalid block-level nesting introduced by execCommand —
   *  most notably `<p><ol>…</ol></p>` after `insertOrderedList`
   *  /`insertUnorderedList` when the selection was already inside a
   *  paragraph. The HTML spec doesn't allow block elements inside
   *  `<p>`, and persisting that markup makes the list render as
   *  plain stacked text and round-trips badly through the HTML
   *  source view. Walks the editor once and lifts any block child
   *  out of a containing `<p>`, dropping the now-redundant wrapper
   *  if nothing else was inside. */
  private normalizeBlockNesting(): void {
    const editable = this.editable?.nativeElement;
    if (!editable) return;
    const BLOCKS = 'ul, ol, blockquote, pre, h1, h2, h3, h4, h5, h6, div';
    let changed = true;
    // Iterate until stable — unwrapping one offender may expose
    // another that was nested in the same `<p>`.
    while (changed) {
      changed = false;
      const offenders = editable.querySelectorAll<HTMLElement>(`p > :is(${BLOCKS})`);
      offenders.forEach((child) => {
        const p = child.parentElement as HTMLElement | null;
        if (!p || p.tagName !== 'P') return;
        // Split the `<p>` around the offending block. Pre / post
        // siblings keep their `<p>` wrapper so any text either side
        // of the list stays inside a paragraph.
        const beforeNodes: Node[] = [];
        const afterNodes:  Node[] = [];
        let seenChild = false;
        Array.from(p.childNodes).forEach((n) => {
          if (n === child) { seenChild = true; return; }
          (seenChild ? afterNodes : beforeNodes).push(n);
        });
        const parent = p.parentNode!;
        if (beforeNodes.length) {
          const before = document.createElement('p');
          beforeNodes.forEach((n) => before.appendChild(n));
          parent.insertBefore(before, p);
        }
        parent.insertBefore(child, p);
        if (afterNodes.length) {
          const after = document.createElement('p');
          afterNodes.forEach((n) => after.appendChild(n));
          parent.insertBefore(after, p);
        }
        parent.removeChild(p);
        changed = true;
      });
    }
  }

  /** "Clear formatting" — `execCommand('removeFormat')` only strips
   *  inline formatting (bold/italic/colors), not block-level styles.
   *  Users hit this expecting it to also undo headings/quotes, so we
   *  also reset the block to a plain `<p>`. List wrappers stay (use
   *  the list toolbar buttons to toggle them off). */
  clearFormat(ev: Event): void {
    ev.preventDefault();
    this.editable.nativeElement.focus();
    document.execCommand('removeFormat');
    document.execCommand('formatBlock', false, '<p>');
    this.normalizeBlockNesting();
    this.emit();
    this.refreshState();
  }

  /** Block format dropdown — paragraph, headings, blockquote, pre.
   *  `formatBlock` only works when the caret is inside a block-level
   *  element; on a fresh, unwrapped contenteditable the user's text
   *  sits in raw text nodes and the command becomes a no-op. We wrap
   *  any orphan text in a `<p>` first so the user sees the heading
   *  style apply on the first click. */
  pickBlock(ev: Event, tag: BlockOption['tag']): void {
    ev.preventDefault();
    this.editable.nativeElement.focus();
    this.ensureBlockWrapper();
    document.execCommand('formatBlock', false, `<${tag}>`);
    this.normalizeBlockNesting();
    this.closeMenu();
    this.emit();
    this.refreshState();
  }

  /** Ensure the editable root has at least one block-level child
   *  containing the caret. If the content is just raw text nodes (or
   *  empty), wrap everything in a `<p>` and move the caret inside it
   *  so subsequent `formatBlock` / `indent` / `justify*` commands
   *  have a block to operate on. */
  private ensureBlockWrapper(): void {
    const editable = this.editable.nativeElement;
    const sel = window.getSelection();
    if (!sel) return;

    // Already inside a block? Nothing to do.
    let node: Node | null = sel.anchorNode;
    while (node && node !== editable) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const tag = (node as HTMLElement).tagName;
        if (['P','DIV','H1','H2','H3','H4','H5','H6','LI','BLOCKQUOTE','PRE'].includes(tag)) return;
      }
      node = node.parentNode;
    }

    // Wrap the entire editable content in a single <p>, then place
    // the caret at the end so the user keeps typing where they left off.
    const p = document.createElement('p');
    while (editable.firstChild) p.appendChild(editable.firstChild);
    editable.appendChild(p);
    const range = document.createRange();
    range.selectNodeContents(p);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  /** Font-size dropdown — wraps the selection in a span style font-size Xpx.
   *  Falls back to `execCommand('fontSize', '1-7')` only if no selection. */
  pickSize(ev: Event, sizePx: string): void {
    ev.preventDefault();
    this.editable.nativeElement.focus();
    this.applyInlineStyle('font-size', `${sizePx}px`);
    this.currentSize.set(sizePx);
    this.closeMenu();
    this.emit();
  }

  /** Commit a font-size from the toolbar's number input (Ricos pattern
   *  — typing a number then Enter / blur applies it to the selection).
   *  Clamps to a sane range and only commits valid integers; an empty
   *  value or non-numeric input is ignored (caret formatting stays). */
  commitSizeFromInput(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const raw = (input.value ?? '').trim();
    if (!raw) { input.value = this.currentSize(); return; }
    const n = Math.round(Number(raw));
    if (!Number.isFinite(n) || n <= 0) { input.value = this.currentSize(); return; }
    const clamped = Math.max(6, Math.min(200, n));
    const sizePx = String(clamped);
    input.value = sizePx;
    this.editable.nativeElement.focus();
    this.applyInlineStyle('font-size', `${sizePx}px`);
    this.currentSize.set(sizePx);
    this.emit();
  }
  /** Pressing Enter inside the size input commits + blurs (closes the
   *  keyboard on touch devices and gives a clear "committed" affordance). */
  onSizeInputKeydown(ev: KeyboardEvent): void {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      (ev.target as HTMLInputElement).blur();
    }
  }

  /** Wraps the current selection in a `<span>` carrying the given
   *  inline style. Falls back to a caret-position insert if the
   *  selection is collapsed (next typed character takes the style). */
  private applyInlineStyle(prop: 'font-size' | 'line-height' | 'color' | 'background-color', val: string): void {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (range.collapsed) {
      // Insert a zero-width-space span that the user can type into.
      const span = document.createElement('span');
      (span.style as any)[this.camelize(prop)] = val;
      span.appendChild(document.createTextNode('​'));
      range.insertNode(span);
      const newRange = document.createRange();
      newRange.setStart(span.firstChild!, 1);
      newRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(newRange);
      return;
    }
    const span = document.createElement('span');
    (span.style as any)[this.camelize(prop)] = val;
    span.appendChild(range.extractContents());
    range.insertNode(span);
    // Restore selection over the wrapped content.
    const newRange = document.createRange();
    newRange.selectNodeContents(span);
    sel.removeAllRanges();
    sel.addRange(newRange);
  }

  private camelize(kebab: string): string {
    return kebab.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  }

  /** Colour-palette pick. `foreColor` is a stable execCommand. */
  pickColor(ev: Event, color: string): void {
    ev.preventDefault();
    this.editable.nativeElement.focus();
    document.execCommand('foreColor', false, color);
    this.lastColor.set(color);
    this.closeMenu();
    this.emit();
    this.refreshState();
  }

  /** Highlight palette pick. `hiliteColor` first, fall back to
   *  `backColor` for older Chromium builds. `transparent` clears it. */
  pickHighlight(ev: Event, color: string): void {
    ev.preventDefault();
    this.editable.nativeElement.focus();
    const v = color === 'transparent' ? 'transparent' : color;
    if (!document.execCommand('hiliteColor', false, v)) {
      document.execCommand('backColor', false, v);
    }
    if (color !== 'transparent') this.lastHighlight.set(color);
    this.closeMenu();
    this.emit();
    this.refreshState();
  }

  pickAlign(ev: Event, a: AlignOption): void {
    ev.preventDefault();
    this.editable.nativeElement.focus();
    document.execCommand(a.cmd);
    this.normalizeBlockNesting();
    this.currentAlign.set(a.value);
    this.closeMenu();
    this.emit();
  }

  /** Line-height applies via the nearest block-level ancestor — list
   *  items, paragraphs, headings, blockquote, the editable root if
   *  nothing else is wrapping the caret. */
  pickLineHeight(ev: Event, h: string): void {
    ev.preventDefault();
    this.editable.nativeElement.focus();
    let el = this.nodeAtCaret();
    const editable = this.editable.nativeElement;
    while (el && el !== editable) {
      const tag = el.tagName;
      if (['P','DIV','LI','H1','H2','H3','H4','H5','H6','BLOCKQUOTE','PRE'].includes(tag)) {
        el.style.lineHeight = h;
        break;
      }
      el = el.parentElement;
    }
    if (!el || el === editable) editable.style.lineHeight = h;
    this.closeMenu();
    this.emit();
  }

  /** Wraps selection in `<code>` for inline code style. Toggles off
   *  if the caret sits inside an existing `<code>`. On a collapsed
   *  selection, inserts an empty `<code>` and parks the caret inside
   *  it so the next typed character is styled — same UX expectation
   *  users have for Bold / Italic when no selection is active. */
  toggleCode(ev: Event): void {
    ev.preventDefault();
    this.editable.nativeElement.focus();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;

    // Already inside <code>? Unwrap.
    let el = this.nodeAtCaret();
    while (el && el !== this.editable.nativeElement) {
      if (el.tagName === 'CODE') {
        const parent = el.parentNode!;
        while (el.firstChild) parent.insertBefore(el.firstChild, el);
        parent.removeChild(el);
        this.emit();
        return;
      }
      el = el.parentElement;
    }

    const range = sel.getRangeAt(0);
    const code = document.createElement('code');
    if (range.collapsed) {
      // Park an empty <code> at the caret with a zero-width-space so
      // the user can type inside it; the ZWSP gets removed once real
      // content lands (browsers usually swallow it on first keystroke).
      code.appendChild(document.createTextNode('​'));
      range.insertNode(code);
      const inner = document.createRange();
      inner.setStart(code.firstChild!, 1);
      inner.collapse(true);
      sel.removeAllRanges();
      sel.addRange(inner);
    } else {
      code.appendChild(range.extractContents());
      range.insertNode(code);
      const after = document.createRange();
      after.selectNodeContents(code);
      sel.removeAllRanges();
      sel.addRange(after);
    }
    this.emit();
  }

  linkPrompt(ev: Event): void {
    ev.preventDefault();
    this.editable.nativeElement.focus();
    const url = window.prompt('Link URL', 'https://');
    if (!url) return;
    if (/^\s*javascript:/i.test(url)) return;
    document.execCommand('createLink', false, url);
    this.emit();
  }

  // ─── Menu / dropdown plumbing ───────────────────────────────────────────
  toggleMenu(ev: Event, key: Exclude<MenuKey, null>): void {
    ev.preventDefault();
    this.openMenu.set(this.openMenu() === key ? null : key);
  }
  closeMenu(): void { this.openMenu.set(null); }

  // CDK's `overlayOutsideClick` event handles click-outside dismissal
  // for every dropdown — no document-level mousedown listener needed.

  // ─── Keyboard ───────────────────────────────────────────────────────────
  // Enter handling is taken over completely instead of leaning on
  // browser defaults. Chromium's default `insertParagraph` is
  // unreliable inside an empty `<p>` — it may insert a stray `<br>`,
  // do nothing, or split the wrong node — and the inconsistency is
  // exactly what the user reported ("works once then stops"). Always
  // owning the action keeps every Enter press deterministic.
  //
  // Shift+Enter is still left to the browser (soft `<br>` break).
  // Ctrl+K opens the link prompt.
  /** Close the figure toolbar dropdown when clicking outside the
   *  toolbar itself. Selection (the underlying figure) is cleared by
   *  onSurfaceClick when the click landed inside the surface. */
  @HostListener('document:mousedown', ['$event'])
  onDocMousedown(ev: MouseEvent): void {
    const target = ev.target as HTMLElement | null;
    if (this.figMenu() && !target?.closest('.re__figTb')) this.figMenu.set(null);
    if (this.columnMenu() && !target?.closest('.re__colTb')) this.columnMenu.set(null);
  }

  /** Keep the toolbar pinned to the selected figure when the user
   *  scrolls the editable surface. */
  @HostListener('document:scroll')
  onDocScroll(): void {
    if (this.selectedFigure()) this.refreshFigureToolbar();
    if (this.selectedColumn()) this.refreshColumnToolbar();
    // The chip-anchored slider popovers are position:fixed — if the
    // page scrolls while one is visible, re-anchor it to the chip so
    // it doesn't drift off-screen.
    this.repositionVisibleFigSliders();
  }

  /** Sliders are `position: fixed` so they escape the panel's
   *  overflow-clipping. That means we set their top/left explicitly,
   *  relative to the matching chip's viewport rect, on focusin and on
   *  scroll. The host-level focusin captures every chip in any panel
   *  variant — no per-row plumbing. */
  @HostListener('focusin', ['$event'])
  onHostFocusIn(ev: FocusEvent): void {
    const t = ev.target as HTMLElement | null;
    if (!t) return;
    // Either the chip's number-input or the slider itself can have
    // focus — both should keep the popover anchored.
    const chip = t.closest('.re__figTbNum') as HTMLElement | null;
    if (chip) {
      const row = chip.closest('.re__figRow') as HTMLElement | null;
      const slider = (chip.parentElement?.querySelector(':scope > .re__figSlider') as HTMLElement | null)
                  ?? (row?.querySelector('.re__figSlider') as HTMLElement | null);
      if (slider) {
        this.activateFigSlider(slider);
        this.positionFigSlider(chip, slider);
      }
      return;
    }
    const slider = t.closest('.re__figSlider') as HTMLElement | null;
    if (slider) {
      const row = slider.closest('.re__figRow') as HTMLElement | null;
      const chipSibling = (slider.parentElement?.querySelector(':scope > .re__figTbNum') as HTMLElement | null)
                       ?? (row?.querySelector('.re__figTbNum') as HTMLElement | null);
      if (chipSibling) {
        this.activateFigSlider(slider);
        this.positionFigSlider(chipSibling, slider);
      }
    }
  }

  @HostListener('focusout', ['$event'])
  onHostFocusOut(ev: FocusEvent): void {
    const t = ev.target as HTMLElement | null;
    if (!t) return;
    const row = t.closest('.re__figRow') as HTMLElement | null;
    if (!row) return;
    const slider = row.querySelector('.re__figSlider') as HTMLElement | null;
    if (!slider) return;
    // Defer to next tick so focus moving from chip → slider (or
    // slider → chip) within the same row doesn't briefly hide the
    // popover.
    setTimeout(() => {
      if (!row.contains(document.activeElement)) {
        slider.classList.remove('is-active');
        slider.style.opacity = '';
        slider.style.visibility = '';
        slider.style.transform = '';
      }
    }, 0);
  }

  private activateFigSlider(slider: HTMLElement): void {
    slider.classList.add('is-active');
    // Inline overrides bypass any CSS specificity surprises from
    // Angular's view-encapsulation rewrite when the slider is
    // rendered inside the <app-re-slider> child component.
    slider.style.opacity = '1';
    slider.style.visibility = 'visible';
    slider.style.transform = 'translateX(0) scale(1)';
  }

  private positionFigSlider(chip: HTMLElement, slider: HTMLElement): void {
    const r = chip.getBoundingClientRect();
    const width = slider.offsetWidth || 88;
    const sliderH = slider.offsetHeight || 28;
    // Place the slider 8px to the RIGHT of the chip, vertically
    // centred on it (composer-style side popover). If the right edge
    // would overflow the viewport, fall back to the chip's left side
    // — keeps the slider always reachable on narrow viewports.
    let left = r.right + 8;
    if (left + width > window.innerWidth - 8) left = Math.max(8, r.left - width - 8);
    const top = r.top + (r.height - sliderH) / 2;
    // Inline position:fixed defends against any encapsulation case
    // where the base CSS rule isn't applying through the wrapper.
    slider.style.position = 'fixed';
    slider.style.zIndex = '9999';
    slider.style.left = `${left}px`;
    slider.style.top  = `${top}px`;
  }

  private repositionVisibleFigSliders(): void {
    const host = this.editable?.nativeElement?.parentElement;
    if (!host) return;
    const sliders = host.querySelectorAll('.re__figSlider');
    sliders.forEach((s) => {
      const el = s as HTMLElement;
      // Only reposition if currently visible (focus-within made it
      // opaque). Skip hidden ones to save layout work.
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden') return;
      // Chip lookup — direct sibling for the legacy inline slider, or
      // the chip in the same row when the slider is wrapped in
      // <app-re-slider>.
      const row = el.closest('.re__figRow') as HTMLElement | null;
      const chip = (el.parentElement?.querySelector(':scope > .re__figTbNum') as HTMLElement | null)
                ?? (row?.querySelector('.re__figTbNum') as HTMLElement | null);
      if (chip) this.positionFigSlider(chip, el);
    });
  }

  /** Document-level handler so the Delete / Backspace shortcut works
   *  whether the editable surface has focus or not. When a figure
   *  is selected the user often isn't typing — the focus is on the
   *  body / a panel button — but the key should still nuke the
   *  selected element. Skipped when the user is typing in an input
   *  / textarea / contenteditable so it doesn't eat normal text
   *  deletes. */
  @HostListener('document:keydown', ['$event'])
  onDocKeydown(e: KeyboardEvent): void {
    if (e.key !== 'Delete' && e.key !== 'Backspace') return;
    const target = e.target as HTMLElement | null;
    const inInput = !!target?.closest('input, textarea, [contenteditable="true"]');
    if (inInput) return;
    // Per-element toolbar takes priority — if a button/image inside
    // a cell is picked, Delete removes that element instead of the
    // whole banner.
    if (this.cellElementToolbar().type && this.cellElementRef) {
      e.preventDefault();
      this.deleteCellElement();
      return;
    }
    if (!this.selectedFigure()) return;
    e.preventDefault();
    this.deleteSelectedFigure();
  }

  @HostListener('keydown', ['$event'])
  onKeydown(e: KeyboardEvent): void {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      this.linkPrompt(e);
      return;
    }

    // Keep ArrowUp / ArrowDown inside the editable surface even when
    // the caret is at the very first / last position. Without this,
    // pressing ArrowUp at the top edge of the editor can hand focus
    // back to the previous tab-stop (the page title input or one of
    // the toolbar buttons), at which point a follow-up Enter
    // accidentally activates that button or submits the input.
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const editable = this.editable?.nativeElement;
      const sel = window.getSelection();
      if (editable && sel && sel.rangeCount > 0 && editable.contains(sel.anchorNode)) {
        // Make sure there's always an editable bookend the caret can
        // land in at the boundary, then let the browser do its
        // normal caret traversal. Stay-in-bounds is enforced by the
        // bookend (a `<p><br></p>` sibling of whatever non-editable
        // block sits at the edge).
        this.ensureBannerBookends();
      }
      return;
    }

    if (e.key !== 'Enter' || e.shiftKey) return;

    const editable = this.editable?.nativeElement;
    const sel = window.getSelection();
    if (!editable || !sel || sel.rangeCount === 0) return;

    // Look for an <li> ancestor first — the caret may be inside a
    // <p>/<div> nested inside the <li> (some browsers and paste paths
    // produce `<li><p>…</p></li>`), in which case `nearestBlock`
    // would return the inner block and miss the list. Empty <li> →
    // exit list; non-empty <li> → split the <li> at the caret so a
    // fresh sibling <li> is created deterministically (Chromium's
    // default Enter inside lists is the same `insertParagraph` path
    // that's been flaky for plain blocks).
    const li = this.findAncestor(sel.anchorNode, editable, 'LI');
    if (li) {
      const isEmpty = (li.textContent ?? '').trim() === '';
      e.preventDefault();
      if (isEmpty) {
        this.exitListAtCaret(li);
      } else {
        this.splitListItemAtCaret(li);
      }
      this.normalizeBlockNesting();
      this.emit();
      this.refreshState();
      return;
    }

    const block = this.nearestBlock(sel.anchorNode, editable);

    e.preventDefault();
    // If there's no block ancestor yet (fresh editor, raw text
    // nodes), wrap the current line in <p> before splitting so the
    // resulting structure stays valid.
    if (!block) document.execCommand('formatBlock', false, '<p>');

    // When the caret is at the very start (or end) of a paragraph
    // that wraps a styled inline like `<a class="re-btn-block">`,
    // splitting via extractContents() clones the wrapper and leaves
    // a hollow empty copy behind (e.g. an empty styled button chip).
    // Detect those edge positions and instead create a fresh
    // `<p><br></p>` sibling — keeps the original block intact.
    //
    // Only fire this path when the block actually has substantive
    // content (text or a styled inline). For an already-empty
    // paragraph, fall through to the standard split — otherwise
    // every Enter press in an empty `<p><br></p>` would spawn a
    // new empty sibling and stack them indefinitely.
    const range = sel.getRangeAt(0);
    const liveBlock = this.nearestBlock(sel.anchorNode, editable);
    if (liveBlock && this.blockHasSubstance(liveBlock)
        && this.caretAtStartOfBlock(range, liveBlock)) {
      this.insertEmptyParagraph('before', liveBlock);
    } else if (liveBlock && this.blockHasSubstance(liveBlock)
        && this.caretAtEndOfBlock(range, liveBlock)) {
      this.insertEmptyParagraph('after', liveBlock);
    } else {
      this.insertParagraphAtCaret();
    }
    this.normalizeBlockNesting();
    this.emit();
    this.refreshState();
  }

  /** True when the block contains real content — visible text or a
   *  styled inline wrapper that we don't want extractContents() to
   *  clone on split. Used to gate the "Enter at start/end of block"
   *  shortcut so it never fires inside a placeholder `<p><br></p>`. */
  private blockHasSubstance(block: HTMLElement): boolean {
    if ((block.textContent ?? '').trim().length > 0) return true;
    return !!block.querySelector('a.re-btn-block, img, button, video, iframe');
  }

  /** True when nothing of substance sits between the block's start
   *  and the caret — used to detect "Enter before this element"
   *  positions where splitting would clone styled inline wrappers
   *  (e.g. an `<a class="re-btn-block">`). */
  private caretAtStartOfBlock(range: Range, block: HTMLElement): boolean {
    const r = document.createRange();
    r.setStart(block, 0);
    r.setEnd(range.startContainer, range.startOffset);
    return (r.cloneContents().textContent ?? '').length === 0;
  }
  private caretAtEndOfBlock(range: Range, block: HTMLElement): boolean {
    const r = document.createRange();
    r.setStart(range.endContainer, range.endOffset);
    if (block.lastChild) r.setEndAfter(block.lastChild); else r.setEnd(block, 0);
    return (r.cloneContents().textContent ?? '').length === 0;
  }
  /** Insert an empty `<p><br></p>` sibling of `block` on the chosen
   *  side and park the caret in it. Leaves `block` untouched so
   *  styled inlines inside it aren't cloned by a split. */
  private insertEmptyParagraph(where: 'before' | 'after', block: HTMLElement): void {
    const newP = document.createElement('p');
    newP.appendChild(document.createElement('br'));
    const parent = block.parentNode;
    if (!parent) return;
    if (where === 'before') parent.insertBefore(newP, block);
    else                    parent.insertBefore(newP, block.nextSibling);
    this.placeCaretAtStart(newP);
  }

  /** Pull the caret out of an empty `<li>` and park it in a new
   *  `<p>` directly after the parent list. The empty `<li>` is
   *  removed; if it was the only item in the list, the entire list
   *  is removed too. Matches the Google Docs / the rich editor "press
   *  Enter twice to exit a list" UX. */
  private exitListAtCaret(emptyLi: HTMLElement): void {
    const list = emptyLi.parentElement;
    if (!list) return;
    const newP = document.createElement('p');
    newP.appendChild(document.createElement('br'));
    list.parentNode!.insertBefore(newP, list.nextSibling);
    emptyLi.remove();
    if (list.children.length === 0) list.remove();
    const sel = window.getSelection();
    if (!sel) return;
    const r = document.createRange();
    r.setStart(newP, 0);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
  }

  /** Walk up from `start` to find the nearest ancestor with the
   *  given tag, bounded by `editable`. Used by Enter handling to
   *  detect an `<li>` even when a `<p>`/`<div>` sits between the
   *  caret and the list item. */
  private findAncestor(start: Node | null, editable: HTMLElement, tag: string): HTMLElement | null {
    let node: Node | null = start;
    while (node && node !== editable) {
      if (node.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).tagName === tag) {
        return node as HTMLElement;
      }
      node = node.parentNode;
    }
    return null;
  }

  /** Split the current `<li>` at the caret and create a fresh
   *  sibling `<li>` after it that owns the tail content. Caret is
   *  parked at the start of the new item. Owning this rather than
   *  relying on Chromium's default Enter keeps list-item creation
   *  deterministic even when the caret sits in a nested `<p>` or
   *  inline span. */
  private splitListItemAtCaret(li: HTMLElement): void {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!range.collapsed) range.deleteContents();

    // Tail = everything from the caret to the end of the <li>.
    const tail = document.createRange();
    tail.setStart(range.startContainer, range.startOffset);
    tail.setEndAfter(li.lastChild ?? li);

    const newLi = document.createElement('li');
    newLi.appendChild(tail.extractContents());
    if (!newLi.textContent && newLi.children.length === 0) {
      newLi.appendChild(document.createElement('br'));
    }
    // If the source <li> just emptied, keep it visible with a <br>.
    if (!li.textContent && li.children.length === 0) {
      li.appendChild(document.createElement('br'));
    }
    li.parentNode!.insertBefore(newLi, li.nextSibling);

    const caret = document.createRange();
    caret.setStart(newLi, 0);
    caret.collapse(true);
    sel.removeAllRanges();
    sel.addRange(caret);
  }

  /** Walk up from `start` to find the nearest block-level ancestor
   *  contained by `editable`. Returns null when the caret lives in
   *  raw text directly under the contenteditable root. */
  private nearestBlock(start: Node | null, editable: HTMLElement): HTMLElement | null {
    let node: Node | null = start;
    while (node && node !== editable) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const tag = (node as HTMLElement).tagName;
        if (['P','DIV','H1','H2','H3','H4','H5','H6','LI','BLOCKQUOTE','PRE'].includes(tag)) {
          return node as HTMLElement;
        }
      }
      node = node.parentNode;
    }
    return null;
  }

  /** Split the current block at the caret and place the cursor at
   *  the start of the new sibling block. Always produces a fresh
   *  `<p>` so heading/quote/pre blocks return to plain paragraphs on
   *  Enter — matches the behaviour of Google Docs / the rich editor. */
  private insertParagraphAtCaret(): void {
    const editable = this.editable.nativeElement;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);

    // Collapse selection first (preserve start) so we split at one point.
    if (!range.collapsed) {
      range.deleteContents();
    }

    const block = this.nearestBlock(range.startContainer, editable) ?? editable;

    // Range from caret to end of current block — moved into the new <p>.
    const tail = document.createRange();
    tail.setStart(range.startContainer, range.startOffset);
    tail.setEndAfter(block.lastChild ?? block);

    const newP = document.createElement('p');
    newP.appendChild(tail.extractContents());
    // Empty paragraphs need a <br> to remain selectable/clickable
    // in Firefox; Chromium tolerates an empty <p> but the <br> is
    // harmless on collapse.
    if (!newP.textContent && newP.children.length === 0) {
      newP.appendChild(document.createElement('br'));
    }
    // Also leave a <br> behind if we just emptied the source block —
    // otherwise an empty <p>/<h*> collapses to zero height.
    if (block !== editable && !block.textContent && block.children.length === 0) {
      block.appendChild(document.createElement('br'));
    }

    if (block === editable) {
      editable.appendChild(newP);
    } else {
      block.parentNode!.insertBefore(newP, block.nextSibling);
    }

    // Caret to start of the new paragraph.
    const caret = document.createRange();
    caret.setStart(newP, 0);
    caret.collapse(true);
    sel.removeAllRanges();
    sel.addRange(caret);
  }
}

// ── Paste-to-embed helpers ───────────────────────────────────────────

/** A pasted blob is a "standalone URL" when the entire clipboard
 *  payload (after trimming) is one well-formed http(s) URL with no
 *  surrounding text — that's the signal that the user wants an embed
 *  card, not an inline link. */
function isStandaloneUrl(text: string): boolean {
  if (/\s/.test(text)) return false;
  // Accept scheme-less URLs (e.g. "youtube.com/watch?v=…") by trying an
  // https:// prefix. Require a dotted host so plain words aren't treated
  // as links.
  const candidate = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  try {
    const u = new URL(candidate);
    return (u.protocol === 'http:' || u.protocol === 'https:') && /\.[a-z]{2,}$/i.test(u.hostname);
  } catch {
    return false;
  }
}

/** Map a URL to an embed HTML fragment. YouTube + Vimeo become
 *  responsive iframe wrappers; anything else becomes a clickable
 *  "link card" showing the URL and host. Returns null for inputs
 *  that aren't safely embeddable. */
function buildEmbedHtml(url: string): string | null {
  // Normalise scheme-less input (e.g. "youtube.com/watch?v=…") so URL
  // parsing + provider detection work.
  const normalized = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  const safe = escapeAttr(normalized);
  const yt = parseYouTubeId(normalized);
  if (yt) {
    return responsiveIframe(`https://www.youtube.com/embed/${yt}`, 'YouTube video');
  }
  const vm = parseVimeoId(normalized);
  if (vm) {
    return responsiveIframe(`https://player.vimeo.com/video/${vm}`, 'Vimeo video');
  }
  // Generic bare-link card.
  let host = '';
  try { host = new URL(normalized).host.replace(/^www\./, ''); } catch { host = normalized; }
  return `<div class="re-embed-card" contenteditable="false" data-embed-url="${safe}">
    <a href="${safe}" target="_blank" rel="noopener noreferrer">
      <span class="re-embed-card__host">${escapeText(host)}</span>
      <span class="re-embed-card__url">${escapeText(normalized)}</span>
    </a>
  </div>`;
}

function responsiveIframe(src: string, title: string): string {
  const safeSrc = escapeAttr(src);
  const safeTitle = escapeAttr(title);
  return `<figure class="re-embed-figure re-align-center">
    <div class="re-embed-video" contenteditable="false">
      <div class="re-embed-video__loading" aria-hidden="true">
        <span class="re-embed-video__spinner"></span>
        <span class="re-embed-video__loadingTitle">Loading video…</span>
        <span class="re-embed-video__loadingSub">This may take a few seconds.</span>
      </div>
      <iframe src="${safeSrc}" title="${safeTitle}"
        frameborder="0"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowfullscreen></iframe>
    </div>
    <figcaption class="re-embed-caption" data-placeholder="Write a caption"></figcaption>
  </figure>`;
}

function parseYouTubeId(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.slice(1).split('/')[0];
      return /^[\w-]{6,}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      if (u.pathname === '/watch') {
        const id = u.searchParams.get('v');
        return id && /^[\w-]{6,}$/.test(id) ? id : null;
      }
      const m = u.pathname.match(/^\/(embed|shorts|live)\/([\w-]{6,})/);
      if (m) return m[2];
    }
    return null;
  } catch { return null; }
}

function parseVimeoId(url: string): string | null {
  try {
    const u = new URL(url);
    if (!u.hostname.endsWith('vimeo.com')) return null;
    const m = u.pathname.match(/^\/(\d{6,})/);
    return m ? m[1] : null;
  } catch { return null; }
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Parse a dataset string into a number with fallback. dataset values
 *  arrive as strings; this trims, parses, and substitutes the default
 *  when the input is empty or not a finite number. */
function num(v: string | undefined, def: number): number {
  const n = parseFloat((v ?? '').trim());
  return Number.isFinite(n) ? n : def;
}

/** Clamp a numeric input to [min, max]. Treats non-finite as min so a
 *  caller can hand in `null` or junk without blowing up the slider. */
function clamp(v: number, min: number, max: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

/** Convert a #RRGGBB / #RGB hex string to its RGB components. Falls
 *  back to black on bad input so callers don't have to null-check. */
function hexToRgb(hex: string): { r: number; g: number; b: number } {
  let h = (hex || '').trim().replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) return { r: 0, g: 0, b: 0 };
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

/** Parse a CSS rgb(...) / rgba(...) string and return a #rrggbb hex.
 *  Returns the empty string when the input doesn't look like a colour
 *  the editor can round-trip (transparent, currentColor, etc.). */
function rgbToHex(rgb: string): string {
  const s = (rgb || '').trim();
  if (!s || s === 'transparent') return '';
  const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(s);
  if (!m) return '';
  const to = (n: string) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0');
  return `#${to(m[1])}${to(m[2])}${to(m[3])}`;
}

/** Read the alpha channel from an rgba(...) CSS string and return it
 *  as a 0–100 percentage. rgb(...) (no alpha) or unparseable inputs
 *  default to 100. */
function rgbaAlphaPct(rgb: string): number {
  const s = (rgb || '').trim();
  if (!s || s === 'transparent') return 0;
  const m = /rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([0-9.]+)\s*\)/.exec(s);
  if (!m) return 100;
  const a = Number(m[1]);
  return Number.isFinite(a) ? Math.max(0, Math.min(100, a * 100)) : 100;
}

/** Parse the limited subset of CSS colour strings we round-trip on
 *  the image's border (rgba / rgb / hex). Returns the hex form +
 *  alpha so the Design panel can show the same colour the next time
 *  the user opens it. Returns null when the input is unrecognised. */
function parseColor(input: string): { hex: string; alpha: number } | null {
  if (!input) return null;
  const s = input.trim();
  // rgba(...) / rgb(...)
  const m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([0-9.]+))?\s*\)$/i.exec(s);
  if (m) {
    const r = +m[1], g = +m[2], b = +m[3];
    const a = m[4] != null ? Math.max(0, Math.min(1, +m[4])) : 1;
    const hex = '#' + [r, g, b].map(n => n.toString(16).padStart(2, '0')).join('');
    return { hex, alpha: a };
  }
  // #RRGGBB / #RGB
  if (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(s)) {
    return { hex: s.length === 4 ? '#' + s.slice(1).split('').map(c => c + c).join('') : s.toLowerCase(), alpha: 1 };
  }
  return null;
}

/** Add-image placeholder cell reused by the multi-image layout presets. */
const LAYOUT_IMG_CELL =
  '<div data-cell-image contenteditable="false" style="background:#e6f7fa;height:140px;border-radius:4px;overflow:hidden;">' +
    '<button type="button" data-add-image style="width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;background:transparent;border:none;color:#32acc1;font:500 14px/1.2 inherit;cursor:pointer;">' +
      '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M19 5h-3l-1.5-2h-5L8 5H5C3.9 5 3 5.9 3 7v12c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm-7 12c-2.8 0-5-2.2-5-5s2.2-5 5-5 5 2.2 5 5-2.2 5-5 5z"/></svg>' +
      '<span>Add image</span>' +
    '</button>' +
  '</div><p style="margin:8px 0 0;color:#475569;font-size:13px;">This is a placeholder paragraph.</p>';

/** Add-image button used inside poll question/answer image cells. */
const POLL_ADD_IMG =
  '<button type="button" data-add-image style="width:100%;height:100%;min-height:120px;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,.08);border:none;color:rgba(255,255,255,.7);cursor:pointer;">' +
    '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true"><path d="M19 5h-3l-1.5-2h-5L8 5H5C3.9 5 3 5.9 3 7v12c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm-7 12c-2.8 0-5-2.2-5-5s2.2-5 5-5 5 2.2 5 5-2.2 5-5 5z"/></svg>' +
  '</button>';
