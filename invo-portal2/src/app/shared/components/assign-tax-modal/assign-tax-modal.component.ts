import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, debounceTime } from 'rxjs';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalRef } from '@shared/modal/services/modal.service';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { ApiService } from '@core/http/services/api.service';

import { ListSkeletonComponent } from '@shared/components/skeleton/list-skeleton/list-skeleton.component';
export interface AssignTaxModalData { taxId: string; }

type TabId = 'All' | 'Product' | 'Department' | 'Category' | 'Brand' | 'Type';

const TABS: TabId[] = ['All', 'Product', 'Department', 'Category', 'Brand', 'Type'];

const TYPES = [
  { value: 'inventory',      label: 'Inventory' },
  { value: 'serialized',     label: 'Serialized' },
  { value: 'batch',          label: 'Batched' },
  { value: 'kit',            label: 'Kit' },
  { value: 'service',        label: 'Service' },
  { value: 'package',        label: 'Package' },
  { value: 'menuItem',       label: 'Menu Item' },
  { value: 'menuSelection',  label: 'Menu Selection' },
];

@Component({
  selector: 'app-assign-tax-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ListSkeletonComponent, CommonModule, FormsModule, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './assign-tax-modal.component.html',
  styleUrl: './assign-tax-modal.component.scss'
})
export class AssignTaxModalComponent implements OnInit {
  data    = inject<AssignTaxModalData>(MODAL_DATA);
  ref     = inject<ModalRef<any>>(MODAL_REF);
  private api        = inject(ApiService);
  private destroyRef = inject(DestroyRef);

  readonly tabList  = TABS;
  readonly typeList = TYPES;

  private searchSubject = new Subject<string>();

  activeTab      = signal<TabId>('Product');
  loading        = signal(false);
  loadingMore    = signal(false);
  items          = signal<any[]>([]);
  selectedIds    = signal<string[]>([]);    // product multi-select
  selectedSingleId = signal<string | null>(null); // dept/cat/brand single-select
  selectedTypes  = signal<string[]>([]);

  searchTerm = '';
  private page    = 1;
  private limit   = 20;
  private hasMore = true;

  private get endpoint(): string {
    switch (this.activeTab()) {
      case 'Department': return 'product/getDepartmentList';
      case 'Category':   return 'product/getCategoryList';
      case 'Brand':      return 'product/getBrandList';
      default:           return 'product/getProductsListByType';
    }
  }

  private get isListTab(): boolean {
    const tab = this.activeTab();
    return tab !== 'All' && tab !== 'Type';
  }

  ngOnInit(): void {
    this.searchSubject
      .pipe(debounceTime(400), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.resetAndLoad());

    this.loadItems();
  }

  switchTab(tab: TabId): void {
    if (this.activeTab() === tab) return;
    this.activeTab.set(tab);
    this.searchTerm = '';
    this.resetAndLoad();
  }

  onSearch(): void { this.searchSubject.next(this.searchTerm); }

  clearSearch(): void {
    this.searchTerm = '';
    this.resetAndLoad();
  }

  private resetAndLoad(): void {
    this.page    = 1;
    this.hasMore = true;
    this.items.set([]);
    this.loadItems();
  }

  private async loadItems(append = false): Promise<void> {
    if (!this.isListTab) return;
    if (!this.hasMore && append) return;

    if (append) this.loadingMore.set(true);
    else        this.loading.set(true);

    try {
      const body: any = { page: this.page, limit: this.limit };
      if (this.searchTerm) body.searchTerm = this.searchTerm;

      const res = await this.api.request(this.api.post(this.endpoint, body));
      const raw: any[] = res?.data?.list ?? [];

      const mapped = raw.map((p: any) => ({
        id:           p.id,
        name:         p.name,
        barcode:      p.barcode || p.sku || '',
        qty:          p.qty ?? p.quantity ?? 0,
        thumbnailUrl: p.mediaUrl?.thumbnailUrl || p.thumbnailUrl || '',
      }));

      this.hasMore = mapped.length >= this.limit;
      this.items.update(prev => append ? [...prev, ...mapped] : mapped);
    } catch {
      if (!append) this.items.set([]);
    } finally {
      this.loading.set(false);
      this.loadingMore.set(false);
    }
  }

  onScroll(event: Event): void {
    if (!this.hasMore || this.loadingMore() || this.loading()) return;
    const el = event.target as HTMLElement;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 100) {
      this.page++;
      this.loadItems(true);
    }
  }

  // ── Product selection ──────────────────────────────────────────────────
  isProductSelected(id: string): boolean { return this.selectedIds().includes(id); }

  toggleProduct(id: string): void {
    this.selectedIds.update(ids =>
      ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]
    );
  }

  // ── Single selection (Department / Category / Brand) ───────────────────
  selectSingle(id: string): void {
    this.selectedSingleId.set(this.selectedSingleId() === id ? null : id);
  }

  // ── Type selection ─────────────────────────────────────────────────────
  isTypeChecked(value: string): boolean { return this.selectedTypes().includes(value); }

  toggleType(value: string): void {
    this.selectedTypes.update(types =>
      types.includes(value) ? types.filter(t => t !== value) : [...types, value]
    );
  }

  // ── Summary & submit ───────────────────────────────────────────────────
  selectionSummary(): string {
    switch (this.activeTab()) {
      case 'All':        return 'All products';
      case 'Product':    return `${this.selectedIds().length} selected`;
      case 'Type':       return `${this.selectedTypes().length} selected`;
      default: {
        const id = this.selectedSingleId();
        if (!id) return '0 selected';
        const found = this.items().find(i => i.id === id);
        return found ? found.name : '1 selected';
      }
    }
  }

  canSubmit(): boolean {
    switch (this.activeTab()) {
      case 'All':        return true;
      case 'Product':    return this.selectedIds().length > 0;
      case 'Type':       return this.selectedTypes().length > 0;
      default:           return this.selectedSingleId() !== null;
    }
  }

  submit(): void {
    const tab = this.activeTab();
    const params: any = { taxId: this.data.taxId, filterType: tab };

    switch (tab) {
      case 'Product':    params.productIds    = this.selectedIds();         break;
      case 'Department': params.departmentId  = this.selectedSingleId();    break;
      case 'Category':   params.categoryId    = this.selectedSingleId();    break;
      case 'Brand':      params.brandId       = this.selectedSingleId();    break;
      case 'Type':       params.types         = this.selectedTypes();       break;
    }

    this.ref.close(params);
  }
}
