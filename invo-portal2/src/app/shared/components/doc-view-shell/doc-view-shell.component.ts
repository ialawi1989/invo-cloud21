import '../../../features/account/account-i18n';
import { ChangeDetectionStrategy, Component, ElementRef, ViewEncapsulation, computed, effect, input, model, output, signal, viewChild } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { DropdownMenuBtnComponent, DropdownMenuBtnItem } from '@shared/components/dropdown-menu-btn/dropdown-menu-btn.component';
import { DocumentPaperComponent } from '@shared/components/document-paper/document-paper.component';
import { DesignerPaperComponent } from '@shared/components/designer-paper/designer-paper.component';
import type { ReportTemplate } from '../../../features/settings/document-builder/report-engine/core/types/template.types';
import { DocumentRenderData } from '@shared/components/document-paper/utils/token-resolve';
import type { DocumentTemplate } from '../../../features/settings/document-builder/services/document-template.types';
import { DocRailBulkAction, DocRailItem } from '../../../features/account/services/document-view-base';
import { DocRailFilterComponent, DocRailFilterOption } from '../../../features/account/components/doc-rail-filter/doc-rail-filter.component';

/**
 * Page template of every sales / purchase document view — Zoho Books layout: a left rail listing
 * the other records (search, "+", "⋯"), the open document with a title bar (icon actions, a close
 * button back to the list), a single toolbar row (Edit, Send Email, Share, an optional primary
 * action, then whatever the entity supplies through `moreItems`), notice banners, and the document
 * on paper edge-to-edge (no page padding) with a status ribbon in its corner.
 *
 * Slots: `banner` (the blue/gray tip strips above the paper), `alt` (shown instead of the paper
 * when `showPaper` is false, e.g. a merged invoice).
 */
@Component({
  selector: 'app-doc-view-shell',
  standalone: true,
  imports: [TranslateModule, DropdownMenuBtnComponent, DocumentPaperComponent, DesignerPaperComponent, DocRailFilterComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './doc-view-shell.component.scss',
  templateUrl: './doc-view-shell.component.html',
})
export class DocViewShellComponent {
  /** Placeholder rows shown while the rail's first page is loading. */
  readonly skeletonRows = Array.from({ length: 7 }, (_, i) => i);
  /** Widths (%) of the placeholder text lines in the page skeleton shown while a document loads. */
  readonly skelLines = [40, 55, 35, 60, 45];

  docTitle = input<string>('');
  railTitle = input<string>('DOC_VIEW.ALL_RECORDS');
  railItems = input<DocRailItem[]>([]);
  /** A report-engine (free designer) design to draw instead of the classic paper, with the record it binds against. */
  reportDesign = input<ReportTemplate | null>(null);
  reportData = input<Record<string, unknown> | null>(null);
  /** Adds a checkbox to every rail row; ticked rows get a bar with these actions (they keep their ticks across pages). */
  railBulkActions = input<DocRailBulkAction[]>([]);
  /** Ticked rail rows by id (kept as items so an action still has them after the user pages away). */
  readonly checked = signal<ReadonlyMap<string, DocRailItem>>(new Map());
  readonly allChecked = computed(() => this.railItems().length > 0 && this.railItems().every((i) => this.checked().has(i.id)));
  readonly bulkMenu = computed<DropdownMenuBtnItem[]>(() => this.railBulkActions().map((a) => ({
    label: a.label, danger: !!a.danger, separator: !!a.separator, disabled: false, click: () => void this.runBulk(a),
  })));
  isChecked = (id: string) => this.checked().has(id);
  toggleCheck(item: DocRailItem): void {
    this.checked.update((m) => { const n = new Map(m); if (!n.delete(item.id)) n.set(item.id, item); return n; });
  }
  /** Ticks every row of the current page, or unticks them when they all are already. */
  toggleAll(): void {
    const all = this.allChecked();
    this.checked.update((m) => { const n = new Map(m); for (const i of this.railItems()) { if (all) n.delete(i.id); else n.set(i.id, i); } return n; });
  }
  clearChecked(): void { this.checked.set(new Map()); }
  private async runBulk(action: DocRailBulkAction): Promise<void> {
    const items = [...this.checked().values()];
    if (!items.length) return;
    try { await action.run(items); } finally { this.clearChecked(); }
  }
  railLoading = input<boolean>(false);
  railTerm = input<string>('');
  railPage = input<number>(1);
  railPageCount = input<number>(1);
  railMoreItems = input<DropdownMenuBtnItem[]>([]);
  /** Extra entries under the "+" split caret (e.g. "New Recurring Invoice"); the "+" itself always fires `add`. */
  addMenuItems = input<DropdownMenuBtnItem[]>([]);
  /** Turns the rail title into a status-filter dropdown (search + star favorites) when non-empty. */
  railFilterOptions = input<DocRailFilterOption[]>([]);
  railFilterValue = input<string | null>(null);
  /** `EmployeeOptions.docRailFavorites` key the filter's starred favorites are saved under. */
  railFilterStorageKey = input<string>('docRail');
  selectedId = input<string | null>(null);
  showAdd = input<boolean>(true);

  printItems = input<DropdownMenuBtnItem[]>([]);
  shareItems = input<DropdownMenuBtnItem[]>([]);
  exportItems = input<DropdownMenuBtnItem[]>([]);
  actionItems = input<DropdownMenuBtnItem[]>([]);
  showToolbar = input<boolean>(true);
  showEdit = input<boolean>(false);
  showPaper = input<boolean>(true);
  loading = input<boolean>(false);
  template = input<DocumentTemplate | null>(null);
  data = input<DocumentRenderData | null>(null);
  /** Zoom percentage; the page persists it. */
  zoom = model<number>(100);
  /** Diagonal corner ribbon (e.g. "Overdue"); omit for none. */
  ribbonText = input<string>('');
  ribbonKind = input<'warn' | 'danger'>('warn');

  /** Shows the floating page / zoom bar and the select / pan tools over the paper (PDF-viewer style). */
  viewerTools = input<boolean>(false);

  /** Zoom levels the +/- buttons step through (percent). */
  readonly zoomSteps = [25, 50, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300];
  tool = signal<'select' | 'hand'>('select');
  page = signal(1);
  pageCount = signal(1);
  panning = false;

  private body = viewChild<ElementRef<HTMLElement>>('body');
  private paper = viewChild<ElementRef<HTMLElement>>('paper');
  private pan: { x: number; y: number; left: number; top: number } | null = null;

  /** Fit the page to the viewer's width the first time it renders (legacy `calculateResponsiveZoom`); off once the user has a saved zoom. */
  autoFit = input<boolean>(false);
  autoFitZoom = output<number>();
  private fitted = false;

  /** Legacy rule: width-to-page ratio, capped by screen size (phones 80 … large screens 150), never below 50. */
  private fitZoom(): number | null {
    const paper = this.paper()?.nativeElement, page = this.pages()[0];
    if (!paper || !page) return null;
    const natural = page.getBoundingClientRect().width / (this.zoom() / 100);
    if (!natural) return null;
    const avail = paper.clientWidth - 32; // `.dv-paper` side padding
    const w = window.innerWidth;
    const cap = w <= 480 ? 80 : w <= 768 ? 90 : w <= 1024 ? 100 : w <= 1440 ? 120 : 150;
    return Math.round(Math.max(50, Math.min(avail / natural * 100, cap)));
  }

  constructor() {
    effect(() => {
      if (!this.autoFit() || !this.template() || !this.data()) return;
      if (this.fitted) return;
      // The paper renders a frame after its inputs arrive — retry briefly until it can be measured.
      const attempt = (left: number) => requestAnimationFrame(() => {
        const z = this.fitZoom();
        if (z == null) { if (left > 0) attempt(left - 1); return; }
        this.fitted = true;
        this.autoFitZoom.emit(z);
      });
      attempt(10);
    });
    // Re-count the paper boxes (`.dp` — main page + separate Terms / extra pages) whenever what's
    // drawn can change shape; wait a frame so the child has rendered first.
    effect(() => {
      this.template(); this.data(); this.zoom(); this.showPaper();
      requestAnimationFrame(() => this.updatePage());
    });
  }

  private pages(): HTMLElement[] {
    return Array.from(this.paper()?.nativeElement.querySelectorAll<HTMLElement>('.dp, .dsp .page') ?? []);
  }

  /** Recomputes the page count and the page currently under the top of the scroll area. */
  updatePage(): void {
    const pages = this.pages();
    this.pageCount.set(Math.max(1, pages.length));
    const body = this.body()?.nativeElement;
    if (!body || !pages.length) { this.page.set(1); return; }
    // The current page is the last one whose top has scrolled to within a third of the viewport.
    const line = body.getBoundingClientRect().top + body.clientHeight / 3;
    let cur = 0;
    pages.forEach((p, i) => { if (p.getBoundingClientRect().top <= line) cur = i; });
    this.page.set(cur + 1);
  }

  goToPage(n: number): void {
    const pages = this.pages();
    const target = pages[Math.min(Math.max(n, 1), pages.length) - 1];
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  stepZoom(dir: 1 | -1): void {
    const z = this.zoom();
    const next = dir > 0 ? this.zoomSteps.find(s => s > z) : [...this.zoomSteps].reverse().find(s => s < z);
    if (next != null) this.zoom.set(next);
  }

  // ── hand tool: drag the page to pan it (both axes) ─────────────────────
  panStart(e: PointerEvent): void {
    if (!this.viewerTools() || this.tool() !== 'hand' || e.button !== 0) return;
    const paper = this.paper()?.nativeElement, body = this.body()?.nativeElement;
    if (!paper || !body) return;
    this.pan = { x: e.clientX, y: e.clientY, left: paper.scrollLeft, top: body.scrollTop };
    this.panning = true;
    paper.setPointerCapture(e.pointerId);
  }
  panMove(e: PointerEvent): void {
    const paper = this.paper()?.nativeElement, body = this.body()?.nativeElement;
    if (!this.pan || !paper || !body) return;
    paper.scrollLeft = this.pan.left - (e.clientX - this.pan.x);
    body.scrollTop = this.pan.top - (e.clientY - this.pan.y);
  }
  panEnd(e: PointerEvent): void {
    if (!this.pan) return;
    this.pan = null;
    this.panning = false;
    this.paper()?.nativeElement.releasePointerCapture?.(e.pointerId);
  }

  railSearch = output<string>();
  railPick = output<DocRailItem>();
  railFilterPick = output<string | null>();
  railPrev = output<void>();
  railNext = output<void>();
  add = output<void>();
  close = output<void>();
  edit = output<void>();
}
