import { Component, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { SearchDropdownComponent } from '@shared/components/dropdown/search-dropdown.component';

import { SuppliersService } from '../../services/suppliers.service';

export interface PickSupplierProductsData { supplierId: string }

interface Opt { value: string; label: string }
const PAGE = 30;

/**
 * "Pick products" of a supplier (legacy `PickProductModalSupplierComponent`): search + department /
 * category / type filters over `product/getProductsListForSupplier`, multi-select across pages (products the
 * supplier already sells are disabled) and "select all matching". Closes with the picked product objects.
 */
@Component({
  selector: 'app-pick-supplier-products-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent, SearchDropdownComponent],
  templateUrl: './pick-supplier-products-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './pick-supplier-products-modal.component.scss',
})
export class PickSupplierProductsModalComponent implements OnInit {
  data = inject<PickSupplierProductsData>(MODAL_DATA);
  ref = inject<ModalRef<any[] | null>>(MODAL_REF);
  private suppliers = inject(SuppliersService);

  items = signal<any[]>([]);
  total = signal(0);
  page = signal(1);
  pageCount = signal(1);
  loading = signal(false);
  selectingAll = signal(false);
  search = signal('');
  department = signal<Opt | null>(null);
  category = signal<Opt | null>(null);
  type = signal('all');
  /** Every product picked so far (across pages / reloads), by id. */
  picked = signal<Map<string, any>>(new Map());

  types: Opt[] = [
    ['all', 'All Types'], ['inventory', 'Inventory'], ['serialized', 'Serialized'], ['batch', 'Batched'], ['kit', 'Kit'],
    ['service', 'Service'], ['package', 'Package'], ['menuItem', 'Menu Item'], ['menuSelection', 'Menu Selection'], ['tailoring', 'Tailoring'],
  ].map(([value, label]) => ({ value, label }));
  typeOpt = computed(() => this.types.find(t => t.value === this.type()) ?? this.types[0]);

  hasMore = computed(() => this.page() < this.pageCount());
  allLoadedPicked = computed(() => {
    const open = this.items().filter(p => !p.disabled);
    return open.length > 0 && open.every(p => this.picked().has(p.id));
  });

  label = (o: Opt) => o?.label ?? '';
  same = (a: Opt, b: Opt) => a?.value === b?.value;

  async ngOnInit(): Promise<void> { await this.reload(); }

  private params(page: number, limit: number): any {
    const filter: any = {};
    if (this.department()) filter.departments = [this.department()!.value];
    if (this.category()) filter.categories = [this.category()!.value];
    const p: any = { filter, page, limit, supplierId: this.data.supplierId };
    if (this.search()) p.searchTerm = this.search();
    if (this.type() !== 'all') p.types = [this.type()];
    return p;
  }

  async reload(): Promise<void> {
    this.page.set(1);
    this.items.set([]);
    await this.fetch(1);
  }

  async loadMore(): Promise<void> { await this.fetch(this.page() + 1); }

  private async fetch(page: number): Promise<void> {
    this.loading.set(true);
    try {
      const res = await this.suppliers.getProductsListForSupplier(this.params(page, PAGE));
      this.page.set(page);
      this.total.set(res?.count ?? 0);
      this.pageCount.set(res?.pageCount ?? 1);
      this.items.update(l => [...l, ...(res?.list ?? [])]);
    } finally {
      this.loading.set(false);
    }
  }

  private timer: any;
  onSearch(v: string): void {
    this.search.set(v);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.reload(), 300);
  }

  toggle(p: any): void {
    this.picked.update(m => { const n = new Map(m); n.has(p.id) ? n.delete(p.id) : n.set(p.id, p); return n; });
  }

  toggleLoaded(): void {
    const open = this.items().filter(p => !p.disabled);
    const all = this.allLoadedPicked();
    this.picked.update(m => { const n = new Map(m); open.forEach(p => (all ? n.delete(p.id) : n.set(p.id, p))); return n; });
  }

  /** "Select all matching": every product of the current search / filters, not only the pages loaded. */
  async selectAllMatching(): Promise<void> {
    this.selectingAll.set(true);
    try {
      const res = await this.suppliers.getProductsListForSupplier(this.params(1, Math.max(this.total(), PAGE)));
      this.picked.update(m => { const n = new Map(m); (res?.list ?? []).filter((p: any) => !p.disabled).forEach((p: any) => n.set(p.id, p)); return n; });
    } finally {
      this.selectingAll.set(false);
    }
  }

  clear(): void { this.picked.set(new Map()); }
  pick(): void { this.ref.close([...this.picked().values()]); }

  // ── filter sources ─────────────────────────────────────────────────
  loadDepartments = async (p: { page: number; pageSize: number; search: string }) => {
    const res = await this.suppliers.getDepartments({ page: p.page, limit: p.pageSize, searchTerm: p.search, sortBy: {} });
    return { items: (res?.list ?? []).map((d: any) => ({ value: d.id, label: d.name })), hasMore: p.page < (res?.pageCount ?? 1) };
  };
  loadCategories = async (p: { page: number; pageSize: number; search: string }) => {
    const res = await this.suppliers.getCategories({ page: p.page, limit: p.pageSize, searchTerm: p.search, sortBy: {} });
    return { items: (res?.list ?? []).map((c: any) => ({ value: c.id, label: c.name })), hasMore: p.page < (res?.pageCount ?? 1) };
  };
}
