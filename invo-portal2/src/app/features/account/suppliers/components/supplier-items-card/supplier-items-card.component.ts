import { Component, Input, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormGroup, FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { MathUtils } from '@core/math/math-helpers';
import { ModalService } from '@shared/modal/services/modal.service';
import { ConfirmModalComponent, ConfirmModalData } from '@shared/modal/demo/confirm-modal.component';
import { ToastService } from '@shared/components/toast/services/toast.service';

import { Supplier, SupplierItem } from '../../models/supplier.model';
import { SuppliersService } from '../../services/suppliers.service';
import { PickSupplierProductsData, PickSupplierProductsModalComponent } from '../pick-supplier-products-modal/pick-supplier-products-modal.component';
import { SupplierImportResult, SupplierItemsImportModalComponent } from '../supplier-items-import-modal/supplier-items-import-modal.component';

interface Row extends SupplierItem { selected?: boolean }

/**
 * "Supplier items" card of the supplier form (edit mode — legacy `supplierData.id != ''`): the products the
 * supplier sells, paged / searched / sorted on the server (`accounts/getSupplierItems`), with the supplier's
 * own code, minimum order and unit cost editable per row. Edited rows travel with the form's Save
 * (`supplierData.supplierItems`, `modified`); adding (pick products / import file) and deleting items are
 * immediate calls, like legacy. Selection survives paging.
 */
@Component({
  selector: 'app-supplier-items-card',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './supplier-items-card.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './supplier-items-card.component.scss',
})
export class SupplierItemsCardComponent implements OnInit {
  private suppliers = inject(SuppliersService);
  private modal = inject(ModalService);
  private toast = inject(ToastService);

  @Input({ required: true }) supplier!: Supplier;
  @Input({ required: true }) form!: FormGroup;

  rows = signal<Row[]>([]);
  pageCount = signal(1);
  /** Picked rows across pages, by product id. */
  selected = signal<Map<string, Row>>(new Map());

  page = 1;
  limit = 10;
  search = '';
  sortBy: { sortValue?: string; sortDirection?: string } = {};

  ngOnInit(): void { void this.load(); }

  async load(): Promise<void> {
    const res = await this.suppliers.getSupplierItems({
      page: this.page, limit: this.limit, searchTerm: this.search, sortBy: this.sortBy, supplierId: this.supplier.id,
    });
    const list: Row[] = (res?.list ?? []).map((i: any) => { const x = new SupplierItem(); x.ParseJson(i); return x as Row; });
    // Overlay the edits not saved yet (kept in the supplier model, which the form's Save sends).
    for (const row of list) {
      const pending = this.supplier.supplierItems.find(i => i.productId === row.productId);
      if (pending) { row.supplierCode = pending.supplierCode; row.minimumOrder = pending.minimumOrder; row.cost = pending.cost; }
    }
    this.rows.set(list);
    this.pageCount.set(res?.pageCount ?? 1);
  }

  // ── paging / search / sort ─────────────────────────────────────────
  private timer: any;
  onSearch(v: string): void { this.search = v; this.page = 1; clearTimeout(this.timer); this.timer = setTimeout(() => void this.load(), 400); }
  onLimit(v: any): void { this.limit = +v; this.page = 1; void this.load(); }
  go(p: number): void { this.page = p; void this.load(); }
  /** asc → desc → none (legacy). */
  sort(col: string): void {
    const cur = this.sortBy;
    if (cur.sortValue !== col || !cur.sortDirection) this.sortBy = { sortValue: col, sortDirection: 'asc' };
    else if (cur.sortDirection === 'asc') this.sortBy = { sortValue: col, sortDirection: 'desc' };
    else this.sortBy = {};
    void this.load();
  }
  arrow(col: string): string { return this.sortBy.sortValue === col ? (this.sortBy.sortDirection === 'asc' ? 'ui-icon-arrow-up' : 'ui-icon-arrow-down') : ''; }

  // ── selection ──────────────────────────────────────────────────────
  allOnPage = () => this.rows().length > 0 && this.rows().every(r => this.selected().has(r.productId));
  toggle(r: Row): void {
    this.selected.update(m => { const n = new Map(m); n.has(r.productId) ? n.delete(r.productId) : n.set(r.productId, r); return n; });
  }
  toggleAll(): void {
    const all = this.allOnPage();
    this.selected.update(m => { const n = new Map(m); this.rows().forEach(r => (all ? n.delete(r.productId) : n.set(r.productId, r))); return n; });
  }

  // ── inline edits (saved with the form) ─────────────────────────────
  edit(r: Row, field: 'supplierCode' | 'minimumOrder' | 'cost', value: any): void {
    (r as any)[field] = field === 'supplierCode' ? value : MathUtils.setToMinValueIfItsUnder(Number(value) || 0, 0);
    let pending = this.supplier.supplierItems.find(i => i.productId === r.productId);
    if (!pending) { pending = Object.assign(new SupplierItem(), r); this.supplier.supplierItems.push(pending); }
    pending.supplierCode = r.supplierCode;
    pending.minimumOrder = r.minimumOrder;
    pending.cost = r.cost;
    pending.modified = true;
    this.selected.update(m => new Map(m).set(r.productId, r));
    this.form.markAsDirty();
  }

  // ── add / import / delete (immediate, like legacy) ─────────────────
  async pickProducts(): Promise<void> {
    const products = await this.modal.open<PickSupplierProductsModalComponent, PickSupplierProductsData, any[] | null>(
      PickSupplierProductsModalComponent, { size: 'lg', data: { supplierId: this.supplier.id } },
    ).afterClosed();
    if (products?.length) await this.addItems(products.map(p => Object.assign(new SupplierItem(), { productId: p.id, productName: p.name })));
  }

  async importFile(): Promise<void> {
    const res = await this.modal.open<SupplierItemsImportModalComponent, void, SupplierImportResult | null>(SupplierItemsImportModalComponent, { size: 'md' }).afterClosed();
    if (!res) return;
    const items: SupplierItem[] = [];
    const notFound: { row: number; barcode: string }[] = [];
    for (const line of res.lines) {
      const found = await this.suppliers.getPurchaseProductByBarcode({ searchTerm: line.barcode });
      const product = found?.data;
      if (product?.id) {
        items.push(Object.assign(new SupplierItem(), {
          barcode: line.barcode, supplierCode: line.SIC, minimumOrder: line.minimumOrder, cost: line.unitCost,
          id: product.id, productId: product.id, productName: product.name,
        }));
      } else notFound.push({ row: line.row, barcode: line.barcode });
    }
    if (items.length) await this.addItems(items);
    const problems = [
      ...res.errors.map(e => ({ row: e.row, text: `Row ${e.row}: ${e.reason}` })),
      ...notFound.map(n => ({ row: n.row, text: `Row ${n.row}: no product with barcode ${n.barcode}` })),
    ].sort((a, b) => a.row - b.row).map(p => p.text);
    // every row that was not imported, with its reason, in file order
    if (problems.length) this.toast.error(`${problems.length} row(s) not imported`, problems.join('\n'), 15000);
  }

  private async addItems(items: SupplierItem[]): Promise<void> {
    const res: any = await this.suppliers.addSupplierItems({ supplierId: this.supplier.id, items });
    if (res?.success) { this.selected.set(new Map()); await this.load(); }
    else this.toast.error('COMMON.OPS', typeof res === 'string' ? res : (res?.msg ?? ''));
  }

  async deleteSelected(): Promise<void> {
    const ok = await this.modal.open<ConfirmModalComponent, ConfirmModalData, boolean>(ConfirmModalComponent, {
      size: 'sm', data: { title: 'COMMON.DELETE', message: 'SUPPLIERS.ITEMS.CONFIRM_DELETE', danger: true },
    }).afterClosed();
    if (!ok) return;
    const productIds = [...this.selected().keys()];
    const res: any = await this.suppliers.deleteSupplierItem({ supplierId: this.supplier.id, productIds });
    if (res?.success) {
      this.supplier.supplierItems = this.supplier.supplierItems.filter(i => !productIds.includes(i.productId));
      this.selected.set(new Map());
      await this.load();
    } else {
      this.toast.error('COMMON.OPS', typeof res === 'string' ? res : (res?.msg ?? ''));
    }
  }
}
