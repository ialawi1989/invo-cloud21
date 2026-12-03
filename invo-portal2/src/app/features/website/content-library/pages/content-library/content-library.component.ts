import { DragIconComponent } from '@shared/components/drag-icon/drag-icon.component';
import { Component, inject, signal, OnInit, OnDestroy, computed, HostListener, Injector, ChangeDetectionStrategy } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, ActivatedRoute, Router } from '@angular/router';
import { ContentLibraryService } from '../../services/content-library.service';
import { LayoutService } from '../../../../../core/layout/services/layout.service';
import { ModalService, ModalRef } from '../../../../../shared/modal/services/modal.service';
import { MODAL_REF, MODAL_DATA } from '../../../../../shared/modal/utils/modal.tokens';
import { Website } from '../../../models/website.model';
import { ContentField, ContentLibraryView, ContentItemTemplate } from '../../models/content-library.model';
import { ManageFieldsModalComponent } from '../../components/manage-fields-modal/manage-fields-modal.component';

import { ManageFieldsDrawerComponent } from '../../components/manage-fields-drawer/manage-fields-drawer.component';
import { SortModalComponent, SortResult }     from '../../components/sort-modal/sort-modal.component';
import { FilterModalComponent, FilterResult, FilterCondition } from '../../components/filter-modal/filter-modal.component';
import { ItemDetailDrawerComponent, ItemDrawerData } from '../../components/item-detail-panel/item-detail-panel.component';
import { CollectionSettingsModalComponent } from '../../components/collection-settings-modal/collection-settings-modal.component';
import { TooltipDirective } from '../../../../../shared/directives/tooltip.directive';
import { ExportCsvModalComponent, ExportCsvData } from '../../components/export-csv-modal/export-csv-modal.component';
import { ImportCsvModalComponent, ImportCsvData } from '../../components/import-csv-modal/import-csv-modal.component';
import { BreadcrumbsComponent, BreadcrumbItem } from '../../../../../shared/components/breadcrumbs';
import { MediaPickerModalComponent, MediaPickerConfig } from '../../../../../shared/components/media-picker';
import { ImageUrlModalComponent } from '../../../../settings/media/components/image-url-modal';
import { ReferencePickerComponent } from '../../components/reference-picker/reference-picker.component';
import {
  DropdownMenuBtnComponent,
  DropdownMenuBtnItem,
} from '../../../../../shared/components/dropdown-menu-btn/dropdown-menu-btn.component';

type ViewMode = 'table' | 'list' | 'gallery';
interface SortConfig   { field: string; dir: 'asc' | 'desc'; }
interface FilterConfig { field: string; condition: FilterCondition; value: string; }
interface LocalView {
  id: string; name: string; editing: boolean;
  sortConfig: SortConfig | null; filterConfig: FilterConfig | null; viewMode: ViewMode;
}

@Component({
  selector: 'app-content-library',
  standalone: true,
  imports: [DragIconComponent, CommonModule, FormsModule, RouterModule, TooltipDirective, BreadcrumbsComponent, ReferencePickerComponent, DropdownMenuBtnComponent],
  styleUrl: './content-library.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './content-library.component.html'
})
export class ContentLibraryComponent implements OnInit, OnDestroy {
  private route     = inject(ActivatedRoute);
  private router    = inject(Router);
  private cms       = inject(ContentLibraryService);
  private modalSvc  = inject(ModalService);
  private layoutSvc = inject(LayoutService);
  private sanitizer = inject(DomSanitizer);
  private parentModalRef = inject(MODAL_REF, { optional: true });
  private parentInjector = inject(Injector);

  // Inline drawer (used when component is inside a modal)
  inlineDrawerOpen     = signal(false);
  inlineDrawerComp: any = null;
  inlineDrawerInjector: Injector | undefined = undefined;

  collectionId = '';
  collection   = signal<Website | null>(null);

  collBreadcrumbs = computed<BreadcrumbItem[]>(() => [
    { label: 'Home', routerLink: '/', icon: 'home', iconOnly: true },
    { label: 'Content Library', routerLink: '/website/content-library' },
    { label: this.collection()?.template?.displayName || '…' },
  ]);
  items        = signal<Website[]>([]);
  loading      = signal(true);
  searchQuery  = '';
  viewMode     = signal<ViewMode>('table');
  moreOpen     = signal(false);
  layoutOpen   = signal(false);
  selectedIds  = signal<Set<string>>(new Set());
  panelItem    = signal<Website | null | undefined>(undefined);
  editCell     = signal<{ itemId: string; fieldId: string; fieldKey: string } | null>(null);
  focusedCell  = signal<{ rowIdx: number; colIdx: number } | null>(null);
  editValue    = '';
  editError    = signal<string>('');
  visMenuId    = signal<string | null>(null);
  visMenuPos   = { top: 0, left: 0 };
  colMenuField = signal<string | null>(null);
  manageFieldsActive = signal(false);

  // Views
  views       = signal<LocalView[]>([{ id: 'default', name: 'Default view', editing: false, sortConfig: null, filterConfig: null, viewMode: 'table' }]);
  activeViewId = signal('default');

  // Drag
  dragIdx: number | null = null;
  dragOver: number | null = null;
  private dragPreview: HTMLElement | null = null;

  private clickListener = () => {
    this.moreOpen.set(false);
    this.layoutOpen.set(false);
    this.visMenuId.set(null);
    this.colMenuField.set(null);
    // Commit any pending edit, then clear the focused cell
    if (this.editCell()) this.commitEditByRef();
    this.focusedCell.set(null);
  };

  allFields     = computed<ContentField[]>(() => this.collection()?.template?.fields ?? []);
  visibleFields = computed<ContentField[]>(() => this.allFields().filter((f: ContentField) => f.isVisible !== false));

  activeView   = computed(() => this.views().find(v => v.id === this.activeViewId()) ?? this.views()[0]);
  activeViewName = computed(() => this.activeView()?.name ?? 'Default view');
  activeSort   = computed(() => this.activeView()?.sortConfig ?? null);
  activeFilter = computed(() => this.activeView()?.filterConfig ?? null);

  processedItems = computed(() => {
    let data = [...this.items()];
    const q = this.searchQuery.toLowerCase().trim();
    if (q) data = data.filter(it => Object.values(it.template?.data ?? {}).some((v: any) => String(v).toLowerCase().includes(q)));
    const fc = this.activeFilter();
    if (fc) {
      data = data.filter(it => {
        const val = String(it.template?.data?.[fc.field] ?? '').toLowerCase();
        const fv  = fc.value.toLowerCase();
        switch (fc.condition) {
          case 'is':          return val === fv;
          case 'contains':    return val.includes(fv);
          case 'starts-with': return val.startsWith(fv);
          case 'not-empty':   return val.trim() !== '';
          case 'empty':       return val.trim() === '';
          default:            return true;
        }
      });
    }
    const sc = this.activeSort();
    if (sc && sc.field !== '__index') {
      // Non-index sorts: sort by field data
      data.sort((a, b) => {
        const av = String(a.template?.data?.[sc.field] ?? '');
        const bv = String(b.template?.data?.[sc.field] ?? '');
        return sc.dir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    } else {
      // Default: sort by template.index
      data.sort((a, b) => {
        const ai = (a.template?.index ?? 9999) as number;
        const bi = (b.template?.index ?? 9999) as number;
        return ai - bi;
      });
    }
    return data;
  });

  ngOnInit(): void {
    if (!this.parentModalRef) this.layoutSvc.setNoPadding(true);
    document.addEventListener('click', this.clickListener);
    this.collectionId = this.route.snapshot.paramMap.get('id') ?? '';
    this.loadCollection().then(() => this.loadItems());
  }
  ngOnDestroy(): void {
    if (!this.parentModalRef) this.layoutSvc.setNoPadding(false);
    document.removeEventListener('click', this.clickListener);
    this.dragPreview?.remove();
  }

  async loadCollection(): Promise<void> { this.collection.set(await this.cms.getCollectionById(this.collectionId)); }
  async loadItems(): Promise<void> {
    this.loading.set(true);
    try {
      const { list } = await this.cms.getItems(this.collectionId);
      // Normalize: always hydrate template into a ContentItemTemplate instance.
      // The API response items don't include a 'type' field, so Website.ParseJson
      // never creates a ContentItemTemplate — template stays as a raw object.
      list.forEach((item, i) => {
        // Capture raw server values BEFORE ParseJson overwrites with defaults
        const rawTpl = item.template && typeof item.template === 'object' ? item.template as any : {};
        const rawIndex = 'index' in rawTpl ? rawTpl.index : undefined;
        const rawOrder = '_order' in rawTpl ? rawTpl._order : undefined;

        if (!(item.template instanceof ContentItemTemplate)) {
          const tpl = new ContentItemTemplate();
          tpl.ParseJson(rawTpl);
          item.template = tpl;
        }

        // Priority: index → _order (legacy) → server order
        if (rawIndex !== undefined && rawIndex !== null) {
          item.template.index = rawIndex;
        } else if (rawOrder !== undefined && rawOrder !== null) {
          item.template.index = rawOrder;
        } else {
          item.template.index = 1000 + i;
        }
      });

      // Sort items by their stored index (ascending) — create new array so the signal detects change
      const sorted = [...list].sort((a, b) => (a.template?.index ?? 9999) - (b.template?.index ?? 9999));

      this.items.set(sorted);
    }
    finally { this.loading.set(false); }
  }
  async reloadItems(): Promise<void> { await this.loadItems(); }

  // ── Views ──────────────────────────────────────────────────────────────────
  switchView(id: string): void { this.activeViewId.set(id); }
  addView(): void {
    const id = 'v-' + Date.now();
    const src = this.activeView();
    this.views.update(vs => [...vs, { id, name: 'Untitled View', editing: false, sortConfig: null, filterConfig: null, viewMode: src?.viewMode ?? 'table' }]);
    this.activeViewId.set(id);
  }
  startRename(id: string, e: Event): void {
    e.stopPropagation();
    this.views.update(vs => vs.map(v => ({ ...v, editing: v.id === id })));
  }
  finishRename(view: LocalView): void { this.views.update(vs => vs.map(v => v.id === view.id ? { ...v, editing: false, name: view.name || 'Untitled View' } : v)); }
  cancelRename(view: LocalView): void { this.views.update(vs => vs.map(v => ({ ...v, editing: false }))); }

  // ── Layout / toolbar ───────────────────────────────────────────────────────
  setView(mode: ViewMode): void {
    this.viewMode.set(mode);
    this.layoutOpen.set(false);
  }
  /** Items rendered in the header "Manage definition" dropdown.
   *  Replaces the prior hand-rolled `<div class="dm">` popover. */
  manageMenuItems(): DropdownMenuBtnItem[] {
    return [
      { label: 'Import items',        click: () => this.importCsv(),     iconPath: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M17 8 L12 3 L7 8 M12 3 L12 15' },
      { label: 'Export to CSV',       click: () => this.exportCsv(),     iconPath: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M7 10 L12 15 L17 10 M12 15 L12 3' },
      { label: 'Collection settings', click: () => this.openSettings(),  separator: true, iconPath: 'M12 9 a3 3 0 1 0 0 6 a3 3 0 0 0 0 -6 z' },
      { label: 'Delete collection',   click: () => { /* handler TBD */ }, separator: true, danger: true, iconPath: 'M3 6 L21 6 M19 6 l-1 14 a2 2 0 0 1 -2 2 H8 a2 2 0 0 1 -2 -2 L5 6' },
    ];
  }

  toggleMoreActions(e: Event): void { e.stopPropagation(); this.moreOpen.update(v => !v); this.layoutOpen.set(false); }
  toggleLayoutMenu(e: Event): void  { e.stopPropagation(); this.layoutOpen.update(v => !v); this.moreOpen.set(false); }
  closePopovers(): void { this.visMenuId.set(null); this.colMenuField.set(null); }
  onSearch(): void { /* reactive */ }
  openSettings(): void {
    const coll = this.collection(); if (!coll) return;
    const ref = this.modalSvc.open(CollectionSettingsModalComponent, {
      size: 'lg', closeOnBackdrop: false,
      data: { collection: coll }
    });
    ref.afterClosed().then((r: any) => { if (r?.saved) this.loadCollection(); });
  }

  // ── Column header 3-dot menu ───────────────────────────────────────────────
  toggleColMenu(fieldId: string, e: Event): void {
    e.stopPropagation();
    this.colMenuField.set(this.colMenuField() === fieldId ? null : fieldId);
  }

  colMenuEdit(field: ContentField): void {
    this.colMenuField.set(null);
    this.openManageFieldsModal(field);
  }

  colMenuMakePrimary(field: ContentField): void {
    this.colMenuField.set(null);
    const coll = this.collection(); if (!coll) return;
    const fields = coll.template.fields.map((f: ContentField) => {
      const nf = Object.assign(new ContentField(), f);
      nf.id = f.id === field.id ? 'sys-title' : (f.id === 'sys-title' ? 'f-' + f.key : f.id);
      return nf;
    });
    coll.template.fields = fields;
    this.collection.set({ ...coll } as any);
    this.cms.saveCollection(coll).then(() => this.loadCollection());
  }

  colMenuHide(field: ContentField): void {
    this.colMenuField.set(null);
    const coll = this.collection(); if (!coll) return;
    const fields = coll.template.fields.map((f: ContentField) => {
      if (f.id !== field.id) return f;
      const nf = Object.assign(new ContentField(), f);
      nf.isVisible = false;
      return nf;
    });
    coll.template.fields = fields;
    this.collection.set({ ...coll } as any);
    this.cms.saveCollection(coll);
  }

  async colMenuDuplicate(field: ContentField, withContent: boolean): Promise<void> {
    this.colMenuField.set(null);
    const coll = this.collection(); if (!coll) return;

    // 1. Duplicate the field definition
    const dup    = Object.assign(new ContentField(), field);
    dup.id       = 'f-' + Date.now();
    dup.name     = field.name + ' (copy)';
    dup.key      = field.key + '_copy';
    dup.isSystem = false;
    const idx    = coll.template.fields.findIndex((f: ContentField) => f.id === field.id);
    const fields = [...coll.template.fields];
    fields.splice(idx + 1, 0, dup);
    coll.template.fields = fields;
    this.collection.set({ ...coll } as any);
    await this.cms.saveCollection(coll);

    // 2. Copy item values into the new key when withContent
    if (withContent) {
      const saves = this.items().map(item => {
        const val = item.template?.data?.[field.key];
        if (val === undefined || val === null || val === '') return Promise.resolve();
        item.template.data = { ...(item.template.data ?? {}), [dup.key]: val };
        return this.cms.saveItem(item, this.collectionId).catch(() => {});
      });
      await Promise.all(saves);
      // Refresh items signal so cells re-render
      this.items.set([...this.items()]);
    }
  }

  colMenuSort(field: ContentField, dir: 'asc' | 'desc'): void {
    this.colMenuField.set(null);
    this.views.update(vs => vs.map(v =>
      v.id === this.activeViewId() ? { ...v, sortConfig: { field: field.key, dir } } : v
    ));
  }

  colMenuFilter(field: ContentField): void {
    this.colMenuField.set(null);
    const ref = this.modalSvc.open(FilterModalComponent, {
      size: 'sm',
      data: { fields: this.visibleFields(), current: { field: field.key, condition: 'contains' as any, value: '' } }
    });
    ref.afterClosed().then((r: FilterResult | null | undefined) => {
      if (r === undefined) return;
      this.views.update(vs => vs.map(v => v.id === this.activeViewId() ? { ...v, filterConfig: r } : v));
    });
  }

  async colMenuDelete(field: ContentField): Promise<void> {
    this.colMenuField.set(null);
    if (!confirm(`Delete field "${field.name}"? This cannot be undone.`)) return;
    const coll = this.collection(); if (!coll) return;
    coll.template.fields = coll.template.fields.filter((f: ContentField) => f.id !== field.id);
    this.collection.set({ ...coll } as any);
    await this.cms.saveCollection(coll);
  }

  // ── Sort / Filter – use ModalService ──────────────────────────────────────
  toggleSort(field: string): void {
    const sc = this.activeSort();
    const next = sc?.field === field ? { field, dir: (sc.dir === 'asc' ? 'desc' : 'asc') as 'asc'|'desc' } : { field, dir: 'asc' as const };
    this.views.update(vs => vs.map(v => v.id === this.activeViewId() ? { ...v, sortConfig: next } : v));
  }
  clearSort(): void  { this.views.update(vs => vs.map(v => v.id === this.activeViewId() ? { ...v, sortConfig: null } : v)); }
  clearFilter(): void { this.views.update(vs => vs.map(v => v.id === this.activeViewId() ? { ...v, filterConfig: null } : v)); }

  openSort(): void {
    const ref = this.modalSvc.open(SortModalComponent, {
      size: 'sm',
      data: { fields: this.visibleFields(), current: this.activeSort() }
    });
    ref.afterClosed().then((r: SortResult | null | undefined) => {
      if (r === undefined) return; // dismissed
      this.views.update(vs => vs.map(v => v.id === this.activeViewId() ? { ...v, sortConfig: r } : v));
    });
  }

  openFilter(): void {
    const ref = this.modalSvc.open(FilterModalComponent, {
      size: 'sm',
      data: { fields: this.visibleFields(), current: this.activeFilter() }
    });
    ref.afterClosed().then((r: FilterResult | null | undefined) => {
      if (r === undefined) return;
      this.views.update(vs => vs.map(v => v.id === this.activeViewId() ? { ...v, filterConfig: r } : v));
    });
  }

  getSortName(): string   {
    const f = this.activeSort()?.field;
    if (f === '__index') return 'Order';
    return this.visibleFields().find(v => v.key === f)?.name ?? '';
  }
  getFilterName(): string { return this.visibleFields().find(f => f.key === this.activeFilter()?.field)?.name ?? ''; }

  // ── Manage Fields Drawer ──────────────────────────────────────────────────
  openManageFieldsDrawer(): void {
    const coll = this.collection(); if (!coll) return;
    this.manageFieldsActive.set(true);

    if (this.parentModalRef) {
      let _result: any;
      const fakeRef = {
        close: (result: any) => {
          _result = result;
          this.inlineDrawerOpen.set(false);
          this.manageFieldsActive.set(false);
          this.handleManageFieldsResult(result);
        },
        dismiss: () => {
          this.inlineDrawerOpen.set(false);
          this.manageFieldsActive.set(false);
          if (_result) this.handleManageFieldsResult(_result);
        },
        setResult: (r: any) => { _result = r; },
        afterClosed: () => Promise.resolve(undefined),
      };
      this.inlineDrawerComp = ManageFieldsDrawerComponent;
      this.inlineDrawerInjector = Injector.create({
        parent: this.parentInjector,
        providers: [
          { provide: MODAL_REF, useValue: fakeRef },
          { provide: MODAL_DATA, useValue: { collection: coll } },
        ],
      });
      this.inlineDrawerOpen.set(true);
      return;
    }

    const ref = this.modalSvc.open(ManageFieldsDrawerComponent, {
      drawer: true, drawerWidth: '340px', closeOnBackdrop: true,
      data: { collection: coll }
    });
    ref.afterClosed().then((result: any) => {
      this.manageFieldsActive.set(false);
      this.handleManageFieldsResult(result);
    });
  }

  private handleManageFieldsResult(result: any): void {
    if (result?.action === 'addField') {
      this.openManageFieldsModal();
    } else if (result?.action === 'edit') {
      this.openManageFieldsModal(result.field);
    } else if (result?.saved) {
      const coll = this.collection();
      if (coll && result.fields) {
        coll.template.fields = result.fields;
        this.collection.set({ ...coll } as any);
      }
      this.loadCollection();
    }
  }

  openManageFieldsModal(field?: any): void {
    const coll = this.collection(); if (!coll) return;
    const ref = this.modalSvc.open(ManageFieldsModalComponent, { size: 'md', closeOnBackdrop: false, data: { collection: coll, field: field ?? null } });
    ref.afterClosed().then((r: any) => { if (r?.saved) this.loadCollection(); });
  }

  // ── Selection ─────────────────────────────────────────────────────────────
  toggleSelect(id: string, e: Event): void {
    const checked = (e.target as HTMLInputElement).checked;
    const next = new Set(this.selectedIds()); if (checked) next.add(id); else next.delete(id);
    this.selectedIds.set(next);
  }
  toggleSelectAll(e: Event): void {
    const checked = (e.target as HTMLInputElement).checked;
    this.selectedIds.set(checked ? new Set(this.processedItems().map(i => i.id)) : new Set());
  }

  // ── Row drag ──────────────────────────────────────────────────────────────
  onDragStart(i: number, e: DragEvent): void {
    this.dragIdx = i; e.dataTransfer!.effectAllowed = 'move';
    const title = this.processedItems()[i]?.template?.data?.['title'] ?? `Item ${i+1}`;
    const preview = document.createElement('div');
    preview.style.cssText = 'position:fixed;top:-200px;left:0;background:#fff;border:1.5px solid #32acc1;border-radius:9px;padding:7px 16px;font-size:13px;font-weight:500;color:#111827;box-shadow:0 4px 14px rgba(50,172,193,.25);display:flex;align-items:center;gap:8px;white-space:nowrap;pointer-events:none;font-family:Inter,sans-serif';
    preview.innerHTML = `<svg width="10" height="14" viewBox="0 0 10 14" fill="none"><circle cx="3" cy="2.5" r="1.2" fill="#A8CAFF"/><circle cx="7" cy="2.5" r="1.2" fill="#A8CAFF"/><circle cx="3" cy="7" r="1.2" fill="#A8CAFF"/><circle cx="7" cy="7" r="1.2" fill="#A8CAFF"/><circle cx="3" cy="11.5" r="1.2" fill="#A8CAFF"/><circle cx="7" cy="11.5" r="1.2" fill="#A8CAFF"/></svg>${title}`;
    document.body.appendChild(preview); this.dragPreview = preview;
    e.dataTransfer!.setDragImage(preview, -16, 22);
  }
  onDragOver(e: DragEvent, i: number): void { e.preventDefault(); e.dataTransfer!.dropEffect = 'move'; this.dragOver = i; }
  onDrop(e: DragEvent, targetIdx: number): void {
    e.preventDefault();
    if (this.dragIdx === null || this.dragIdx === targetIdx) return;

    // Reorder by index: work with the currently-displayed (sorted) items
    const arr = [...this.processedItems()];
    const [r] = arr.splice(this.dragIdx, 1);
    arr.splice(targetIdx, 0, r);

    // Assign new indices so the sort reflects the new order
    arr.forEach((item, i) => { if (item.template) item.template.index = i; });

    this.items.set(arr);
    this.dragIdx = targetIdx;
    this.saveOrder(arr);
  }
  onDragEnd(): void { this.dragIdx = null; this.dragOver = null; this.dragPreview?.remove(); this.dragPreview = null; }

  private async saveOrder(items: Website[]): Promise<void> {
    // Assign new index on each item's template and force re-render
    items.forEach((item, i) => {
      if (item.template) item.template.index = i;
    });
    this.items.set([...items]);

    // Save each item — build payload manually to guarantee index is included
    const saves = items.map((item, i) => {
      const payload = item.toCleanJson();
      payload.template = { ...(payload.template ?? {}), index: i };
      return this.cms.saveRaw(payload).catch(() => {});
    });
    await Promise.all(saves);
  }

  // ── Visibility ────────────────────────────────────────────────────────────
  getVis(item: Website): 'visible' | 'hidden' {
    const isPublished = item.template?.status === 'published' || item.template?.data?.['published'] === true;
    return item.template?.data?.['_visibility'] ?? (isPublished ? 'visible' : 'hidden');
  }
  toggleVisMenu(id: string, e: Event): void {
    e.stopPropagation();
    if (this.visMenuId() === id) { this.visMenuId.set(null); return; }
    const btn = (e.target as HTMLElement).closest('.vis-btn') as HTMLElement;
    if (btn) {
      const r = btn.getBoundingClientRect();
      this.visMenuPos = { top: r.bottom + 4, left: r.left };
    }
    this.visMenuId.set(id);
  }
  async setVis(item: Website, val: 'visible' | 'hidden'): Promise<void> {
    item.template.data = { ...(item.template.data ?? {}), _visibility: val };
    item.template.status = val === 'visible' ? 'published' : 'draft';
    this.items.set([...this.items()]); this.visMenuId.set(null);
    try { await this.cms.saveItem(item, this.collectionId); } catch {}
  }

  // ── Inline edit (Excel-like) ──────────────────────────────────────────────
  onCellClick(item: Website, field: ContentField, rowIdx: number, colIdx: number, e: Event): void {
    e.stopPropagation();
    // If already editing this cell, let the click pass through to the input
    const ec = this.editCell();
    if (ec?.itemId === item.id && ec?.fieldKey === field.key) return;

    // Commit any pending edit first
    if (ec) this.commitEditByRef();

    // Single-click just focuses the cell (Excel behavior)
    this.focusedCell.set({ rowIdx, colIdx });
  }

  onCellDblClick(item: Website, field: ContentField, e: Event): void {
    e.stopPropagation();
    // Image/reference → open drawer (can't be edited inline)
    if (['image','reference','multi-reference','video','audio','document','multi-document'].includes(field.type)) {
      return; // handled by dedicated cell components
    }
    this.startEdit(item.id, field, item.template?.data?.[field.key], e);
  }

  private commitEditByRef(): void {
    const ec = this.editCell(); if (!ec) return;
    const item = this.items().find(it => it.id === ec.itemId);
    if (item) this.saveEdit(item);
  }

  // Title cell — Open button opens item drawer
  openItemDrawerFromCell(item: Website, e: Event): void {
    e.stopPropagation();
    this.openItemDrawer(item);
  }

  // Boolean cell — direct toggle
  async toggleBool(item: Website, field: ContentField, e: Event): Promise<void> {
    e.stopPropagation();
    e.preventDefault();
    const current = !!item.template?.data?.[field.key];
    item.template.data = { ...(item.template.data ?? {}), [field.key]: !current };
    this.items.set([...this.items()]);
    try { await this.cms.saveItem(item, this.collectionId); } catch {}
  }

  // URL/slug cell — open the link
  openSlugLink(item: Website, field: ContentField, e: Event): void {
    e.stopPropagation();
    const val = item.template?.data?.[field.key];
    if (val) {
      const url = String(val).startsWith('http') ? val : `/items/${val}`;
      window.open(url, '_blank');
    }
  }

  /** Media cell (video/audio/document) — open picker */
  async openMediaCellPicker(item: Website, field: ContentField, e: Event): Promise<void> {
    e.stopPropagation();
    const typeMap: Record<string, string> = { video: 'video', audio: 'audio', document: 'document', 'multi-document': 'document' };
    const mediaType = typeMap[field.type] || 'image';
    const titleMap: Record<string, string> = { video: 'Choose a Video', audio: 'Choose Audio', document: 'Choose a Document' };
    const ref = this.modalSvc.open<any, any, any>(
      MediaPickerModalComponent,
      { size: 'xl', data: { contentTypes: [mediaType], multiple: false, title: titleMap[mediaType] || 'Choose Media' } },
    );
    const selected = await ref.afterClosed();
    if (selected) {
      const val = { url: selected.imageUrl || selected.thumbUrl || selected.url?.defaultUrl || '', id: selected.id, name: selected.name };
      item.template.data = { ...(item.template.data ?? {}), [field.key]: val };
      this.items.set([...this.items()]);
      try { await this.cms.saveItem(item, this.collectionId); } catch {}
    }
  }

  /** Reference cell — value changed from picker */
  async onRefChange(item: Website, field: ContentField, val: any): Promise<void> {
    item.template.data = { ...(item.template.data ?? {}), [field.key]: val };
    this.items.set([...this.items()]);
    try { await this.cms.saveItem(item, this.collectionId); } catch {}
  }

  /** Check if a value is an array of images (for multi-image fields). */
  isImageArray(val: any): boolean {
    return Array.isArray(val) && val.length > 0 && val[0]?.url;
  }

  /** Get list value as array — handles string (legacy) or array */
  getListArray(item: Website, field: ContentField): string[] {
    const val = item.template?.data?.[field.key];
    if (Array.isArray(val)) return val;
    if (typeof val === 'string' && val.length > 0) {
      // Convert legacy comma string to array and save back
      const arr = val.split(',').map((s: string) => s.trim()).filter(Boolean);
      item.template.data = { ...(item.template.data ?? {}), [field.key]: arr };
      return arr;
    }
    return [];
  }

  /** List tag operations for cardinality=many text fields */
  async addListTag(item: Website, field: ContentField, e: Event): Promise<void> {
    e.stopPropagation();
    const val = prompt('Enter value:');
    if (!val?.trim()) return;
    const arr = Array.isArray(item.template?.data?.[field.key]) ? [...item.template.data[field.key]] : [];
    arr.push(val.trim());
    item.template.data = { ...(item.template.data ?? {}), [field.key]: arr };
    this.items.set([...this.items()]);
    try { await this.cms.saveItem(item, this.collectionId); } catch {}
  }
  async removeListTag(item: Website, field: ContentField, idx: number, e: Event): Promise<void> {
    e.stopPropagation();
    const arr = [...(item.template?.data?.[field.key] || [])];
    arr.splice(idx, 1);
    item.template.data = { ...(item.template.data ?? {}), [field.key]: arr };
    this.items.set([...this.items()]);
    try { await this.cms.saveItem(item, this.collectionId); } catch {}
  }

  /** Check if value is a list of strings (not images). */
  isListValue(val: any): boolean {
    return Array.isArray(val) && val.length > 0 && typeof val[0] === 'string';
  }
  /** Get first N tags for display. */
  getListTags(val: any): string[] {
    if (!Array.isArray(val)) return [];
    return val.slice(0, 3).map((v: any) => typeof v === 'string' ? v : String(v));
  }
  /** Get count of extra items beyond 3, or 0 if none. */
  getListExtra(val: any): number {
    if (!Array.isArray(val) || val.length <= 3) return 0;
    return val.length - 3;
  }

  /** Safely display a cell value — handles objects, arrays (list fields) gracefully. */
  displayCellValue(val: any): string {
    if (val == null) return '';
    if (typeof val === 'string') return val;
    if (typeof val === 'number' || typeof val === 'boolean') return String(val);
    // List field (cardinality many) — array of strings or objects
    if (Array.isArray(val)) {
      const strs = val.map((v: any) => {
        if (typeof v === 'string') return v;
        if (v?.name) return v.name;
        if (v?.url) return v.url;
        return String(v);
      }).filter(Boolean);
      if (strs.length === 0) return '';
      if (strs.length <= 3) return strs.join(', ');
      return `${strs.slice(0, 2).join(', ')} +${strs.length - 2} more`;
    }
    // Image field stores { url, id, name } — show the name or URL
    if (typeof val === 'object') {
      if (val.name) return val.name;
      if (val.url) return typeof val.url === 'string' ? val.url : '';
      return '';
    }
    return String(val);
  }

  // Image cell — choose from media library
  async openImagePicker(item: Website, field: ContentField, e: Event): Promise<void> {
    e.stopPropagation();
    const isMany = field.cardinality === 'many';
    const existing = item.template?.data?.[field.key];
    const idSet = new Set<string>();
    if (isMany && Array.isArray(existing)) {
      existing.forEach((e: any) => { if (e?.id) idSet.add(e.id); });
    } else if (existing?.id) {
      idSet.add(existing.id);
    }
    const preSelectedIds = [...idSet];

    const ref = this.modalSvc.open<MediaPickerModalComponent, MediaPickerConfig, any>(
      MediaPickerModalComponent,
      {
        size: 'xl',
        data: {
          contentTypes: ['image'],
          multiple: isMany,
          title: isMany ? 'Choose Images' : 'Choose an Image',
          preSelectedIds,
        },
      },
    );
    const selected = await ref.afterClosed();
    if (!selected) return;

    if (isMany) {
      // Replace with full selection — deduplicate by id
      const items = Array.isArray(selected) ? selected : [selected];
      const seen = new Set<string>();
      const newImages: any[] = [];
      for (const m of items) {
        const id = m.id || '';
        if (id && seen.has(id)) continue;
        if (id) seen.add(id);
        newImages.push({
          url: m.imageUrl || m.thumbUrl || m.url?.defaultUrl || '',
          id: m.id,
          name: m.name,
        });
      }
      item.template.data = { ...(item.template.data ?? {}), [field.key]: newImages };
    } else {
      if (!selected?.url && !selected?.imageUrl) return;
      const url = selected.imageUrl || selected.thumbUrl || '';
      item.template.data = { ...(item.template.data ?? {}), [field.key]: { url, id: selected.id, name: selected.name } };
    }

    this.items.set([...this.items()]);
    try { await this.cms.saveItem(item, this.collectionId); } catch {}
  }

  // Image cell — import from custom URL (fetches + uploads as new media)
  async openImageUrlDialog(item: Website, field: ContentField, e: Event): Promise<void> {
    e.stopPropagation();
    const ref = this.modalSvc.open<ImageUrlModalComponent, void, any>(
      ImageUrlModalComponent,
      { size: 'sm' },
    );
    const media = await ref.afterClosed();
    if (!media) return;
    const url = media.imageUrl || media.thumbUrl || media.url?.defaultUrl || '';
    item.template.data = { ...(item.template.data ?? {}), [field.key]: { url, id: media.id, name: media.name } };
    this.items.set([...this.items()]);
    try { await this.cms.saveItem(item, this.collectionId); } catch {}
  }

  @HostListener('document:keydown', ['$event'])
  onDocumentKeydown(e: KeyboardEvent): void {
    const fc = this.focusedCell();
    if (!fc) return;
    const ec = this.editCell();
    const rows = this.processedItems();
    const cols = this.visibleFields();
    if (rows.length === 0 || cols.length === 0) return;

    // If editing: Enter saves + moves down, Tab saves + moves right, Escape cancels
    if (ec) {
      if (e.key === 'Enter') {
        e.preventDefault();
        const item = rows.find(r => r.id === ec.itemId);
        if (item) this.saveEdit(item);
        const nextRow = Math.min(fc.rowIdx + 1, rows.length - 1);
        this.focusedCell.set({ rowIdx: nextRow, colIdx: fc.colIdx });
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const item = rows.find(r => r.id === ec.itemId);
        if (item) this.saveEdit(item);
        const nextCol = e.shiftKey ? Math.max(fc.colIdx - 1, 0) : Math.min(fc.colIdx + 1, cols.length - 1);
        this.focusedCell.set({ rowIdx: fc.rowIdx, colIdx: nextCol });
      }
      return;
    }

    // Not editing — arrow key navigation
    let handled = true;
    let { rowIdx, colIdx } = fc;
    switch (e.key) {
      case 'ArrowUp':    rowIdx = Math.max(rowIdx - 1, 0); break;
      case 'ArrowDown':  rowIdx = Math.min(rowIdx + 1, rows.length - 1); break;
      case 'ArrowLeft':  colIdx = Math.max(colIdx - 1, 0); break;
      case 'ArrowRight': colIdx = Math.min(colIdx + 1, cols.length - 1); break;
      case 'Tab':
        colIdx = e.shiftKey ? Math.max(colIdx - 1, 0) : Math.min(colIdx + 1, cols.length - 1);
        break;
      case 'Enter':
      case 'F2': {
        const item = rows[rowIdx];
        const field = cols[colIdx];
        if (!item || !field) return;
        // Boolean → toggle directly
        if (field.type === 'boolean') {
          this.toggleBool(item, field, e);
        }
        // Image → open media picker
        else if (field.type === 'image') {
          this.openImagePicker(item, field, e);
        }
        // Reference / Multi-reference — no-op (handled by picker component)
        else if (field.type === 'reference' || field.type === 'multi-reference') {
          // handled by dedicated reference picker component in the cell
        }
        // Title → open drawer on Enter
        else if ((field.id === 'sys-title' || field.key === 'title') && e.key === 'Enter') {
          this.openItemDrawer(item);
        }
        // Everything else → inline edit
        else {
          this.startEdit(item.id, field, item.template?.data?.[field.key], e);
        }
        e.preventDefault();
        return;
      }
      case 'Delete':
      case 'Backspace': {
        // Clear the cell value
        const item = rows[rowIdx];
        const field = cols[colIdx];
        if (item && field && !['image','reference','multi-reference','video','audio','document','multi-document'].includes(field.type)) {
          this.editValue = '';
          this.editCell.set({ itemId: item.id, fieldId: field.id, fieldKey: field.key });
          this.saveEdit(item);
        }
        e.preventDefault();
        return;
      }
      default:
        // If user starts typing a printable character, start editing with that char
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const item = rows[rowIdx];
          const field = cols[colIdx];
          if (item && field && !['image','reference','multi-reference','video','audio','document','multi-document','boolean'].includes(field.type)) {
            this.editCell.set({ itemId: item.id, fieldId: field.id, fieldKey: field.key });
            this.editValue = e.key;
            e.preventDefault();
          }
          return;
        }
        handled = false;
    }
    if (handled) {
      e.preventDefault();
      this.focusedCell.set({ rowIdx, colIdx });
    }
  }
  startEdit(itemId: string, field: ContentField, value: any, e: Event): void {
    e.stopPropagation();
    this.editCell.set({ itemId, fieldId: field.id, fieldKey: field.key });
    this.editValue = String(value ?? '');
  }
  validateInline(field: ContentField): void {
    const f: any = field;
    const val = this.editValue;
    const len = (val || '').length;

    if (f.limitCharCount) {
      if (f.minLength != null && len > 0 && len < f.minLength) {
        this.editError.set(`Min ${f.minLength} characters (${len} entered)`);
        return;
      }
      if (f.maxLength != null && len > f.maxLength) {
        this.editError.set(`Max ${f.maxLength} characters (${len} entered)`);
        return;
      }
    }
    if (f.regex && len > 0) {
      try {
        if (!new RegExp(f.regex).test(val)) {
          this.editError.set('Does not match required pattern');
          return;
        }
      } catch {}
    }
    if (f.limitRange && field.type === 'number' && val !== '') {
      const num = Number(val);
      if (f.rangeMin != null && num < f.rangeMin) { this.editError.set(`Min value is ${f.rangeMin}`); return; }
      if (f.rangeMax != null && num > f.rangeMax) { this.editError.set(`Max value is ${f.rangeMax}`); return; }
    }
    this.editError.set('');
  }
  cancelEdit(): void {
    this.editCell.set(null);
    this.editError.set('');
  }
  async saveEdit(item: Website): Promise<void> {
    const ec = this.editCell(); if (!ec) return;
    const field = this.allFields().find(f => f.id === ec.fieldId);
    // Block save if validation error
    if (field) this.validateInline(field);
    if (this.editError()) return;

    let val: any = this.editValue;
    if (field?.type === 'boolean') val = this.editValue === 'true' || this.editValue === true as any;
    else if (field?.type === 'number') val = this.editValue === '' ? null : Number(this.editValue);
    const ud = { ...item.template.data, [ec.fieldKey]: val };
    item.template.data = ud; item.name = ud['title'] ?? item.name;
    this.items.set([...this.items()]); this.editCell.set(null); this.editError.set('');
    try { await this.cms.saveItem(item, this.collectionId); } catch {}
  }

  // ── Panel ──────────────────────────────────────────────────────────────────
  newItem(): void { this.openItemDrawer(null); }
  selectItem(item: Website): void { this.openItemDrawer(item); }
  onItemSaved(saved: Website): void {
    const exists = this.items().find(i => i.id === saved.id);
    if (exists) this.items.set(this.items().map(i => i.id === saved.id ? saved : i));
    else this.items.set([saved, ...this.items()]);
  }
  async deleteItem(e: Event, item: Website): Promise<void> {
    e.stopPropagation();
    if (!confirm(`Delete "${item.template?.data?.['title'] || item.name}"?`)) return;
    await this.cms.deleteItem(item.id);
    this.items.update(list => list.filter(i => i.id !== item.id));
    if (this.panelItem()?.id === item.id) this.panelItem.set(undefined);
  }

  openItemDrawer(item: Website | null): void {
    if (this.parentModalRef) {
      // Inside a modal — open inline drawer
      let _itemResult: any;
      const fakeModalRef = {
        close: (result: any) => {
          this.inlineDrawerOpen.set(false);
          if (result?.saved) this.onItemSaved(result.saved);
        },
        dismiss: () => {
          this.inlineDrawerOpen.set(false);
          if (_itemResult?.saved) this.onItemSaved(_itemResult.saved);
        },
        setResult: (r: any) => { _itemResult = r; },
        afterClosed: () => Promise.resolve(undefined),
      };
      this.inlineDrawerComp = ItemDetailDrawerComponent;
      this.inlineDrawerInjector = Injector.create({
        parent: this.parentInjector,
        providers: [
          { provide: MODAL_REF, useValue: fakeModalRef },
          { provide: MODAL_DATA, useValue: { item, fields: this.allFields(), collectionId: this.collectionId } as ItemDrawerData },
        ],
      });
      this.inlineDrawerOpen.set(true);
      return;
    }
    const itemId = item?.id || 'new';
    this.router.navigate(['/website/content-library', this.collectionId, 'item', itemId]);
  }

  closeInlineDrawer(): void {
    this.inlineDrawerOpen.set(false);
  }

  exportCsv(): void {
    this.modalSvc.open(ExportCsvModalComponent, {
      size: 'sm', closeOnBackdrop: false,
      data: {
        collectionName: this.collection()?.template?.displayName ?? 'export',
        allFields:      this.allFields(),
        visibleFields:  this.visibleFields(),
        allItems:       this.items(),
        filteredItems:  this.processedItems(),
      } as ExportCsvData,
    });
  }

  importCsv(): void {
    const coll = this.collection(); if (!coll) return;
    const ref = this.modalSvc.open(ImportCsvModalComponent, {
      size: 'lg', closeOnBackdrop: false,
      data: {
        collection: coll,
        fields: this.allFields(),
        collectionId: this.collectionId,
      } as ImportCsvData,
    });
    ref.afterClosed().then((r: any) => { if (r?.imported) this.loadItems(); });
  }

  getImgUrl(item: Website): string | null {
    const f = this.allFields().find((f: ContentField) => f.type === 'image');
    return f ? item.template?.data?.[f.key]?.url ?? null : null;
  }

  fieldIcon(type: string): SafeHtml {
    const map: Record<string,string> = {
      text:             '<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>',
      'long-text':      '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="15" y2="18"/>',
      'rich-text':      '<path d="M4 6h16M4 10h12M4 14h8M4 18h10"/>',
      'rich-content':   '<rect x="3" y="4" width="18" height="16" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="7" y1="14" x2="15" y2="14"/>',
      number:           '<line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/>',
      boolean:          '<rect x="1" y="5" width="22" height="14" rx="7"/><circle cx="16" cy="12" r="3"/>',
      date:             '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
      datetime:         '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><circle cx="16" cy="16" r="3"/><line x1="16" y1="14" x2="16" y2="16"/>',
      time:             '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
      image:            '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
      'media-gallery':  '<rect x="3" y="3" width="18" height="14" rx="2"/><circle cx="8" cy="9" r="1"/><polyline points="19 13 15 9 8 16"/><path d="M7 21h14"/>',
      video:            '<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/>',
      audio:            '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
      document:         '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
      'multi-document': '<path d="M16 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M16 4v4h4"/><path d="M4 8v12a2 2 0 0 0 2 2h10"/>',
      url:              '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
      email:            '<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>',
      tags:             '<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/>',
      color:            '<path d="M12 2C7 8 5 12 5 15a7 7 0 0 0 14 0c0-3-2-7-7-13z"/>',
      choice:           '<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
      'multi-choice':   '<polyline points="9 11 12 14 22 4"/><polyline points="9 17 12 20 22 10"/>',
      reference:        '<rect x="3" y="4" width="7" height="16" rx="1"/><rect x="14" y="4" width="7" height="16" rx="1"/><line x1="10" y1="12" x2="14" y2="12"/>',
      'multi-reference':'<rect x="2" y="5" width="6" height="14" rx="1"/><rect x="9" y="5" width="6" height="14" rx="1"/><rect x="16" y="5" width="6" height="14" rx="1"/>',
      address:          '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
    };
    return this.sanitizer.bypassSecurityTrustHtml(map[type] ?? map['text']);
  }
}
