import '../../../account-i18n';
import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import * as XLSX from 'xlsx';

import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { DropdownMenuBtnComponent, DropdownMenuBtnItem } from '@shared/components/dropdown-menu-btn/dropdown-menu-btn.component';
import { LanguageService } from '@core/i18n/language.service';

export interface PurchaseImportRow { barcode: string; productName: string; SIC: string; qty: number; unitCost: number; }
export interface PurchaseImportResult { lines: PurchaseImportRow[]; skipDuplicate: boolean; }

const TEMPLATE = [
  ['ProductName', 'Barcode', 'Quantity', 'UnitCost', 'SIC'],
  ['Example Product', 'BARCODE123', 5, 100, 'SIC001'],
];

const norm = (h: unknown) => (h ? String(h).trim().toLowerCase().replace(/[\s_]+/g, '') : '');

/**
 * "Import" of a purchase document's lines from a CSV / XLSX file (legacy `ExportImportLinesComponent`):
 * columns ProductName, Barcode, Quantity, UnitCost, SIC - found by header name (with the usual aliases) and
 * falling back to that order. A row needs a barcode or a product name; the caller matches them to products
 * and turns what it can't match into note lines.
 */
@Component({
  selector: 'app-purchase-import-lines-modal',
  standalone: true,
  imports: [TranslateModule, ModalHeaderComponent, ModalFooterComponent, DropdownMenuBtnComponent],
  templateUrl: './purchase-import-lines-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './purchase-import-lines-modal.component.scss',
})
export class PurchaseImportLinesModalComponent {
  ref = inject<ModalRef<PurchaseImportResult | null>>(MODAL_REF);
  private lang = inject(LanguageService);

  rows = signal<PurchaseImportRow[]>([]);
  skipped = signal<string[]>([]);
  fileError = signal(false);
  skipDuplicate = signal(true);

  templateMenu = (): DropdownMenuBtnItem[] => [
    { label: 'CSV', click: () => this.downloadTemplate('csv'), disabled: false, danger: false },
    { label: 'XLSX', click: () => this.downloadTemplate('xlsx'), disabled: false, danger: false },
  ];

  downloadTemplate(type: 'csv' | 'xlsx'): void {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(TEMPLATE), 'Lines');
    XLSX.writeFile(wb, `purchase-order-lines-template.${type}`, { bookType: type });
  }

  /** Column positions from the header row (by name, with aliases) - the template order when a name isn't found. */
  private detectColumns(header: unknown[]): { productName: number; barcode: number; quantity: number; unitCost: number; sic: number } {
    const d = { productName: 0, barcode: 1, quantity: 2, unitCost: 3, sic: 4 };
    if (!Array.isArray(header) || !header.length) return d;
    const h = header.map(norm);
    const find = (aliases: string[]) => h.findIndex(x => aliases.includes(x));
    const barcode = find(['barcode', 'bar_code', 'sku', 'itemcode']);
    const name = find(['productname', 'product', 'name', 'itemname', 'description']);
    const qty = find(['quantity', 'qty', 'count']);
    const cost = find(['unitcost', 'cost', 'price', 'unitprice']);
    const sic = find(['sic', 'supplieritemcode', 'suppliercode']);
    return {
      barcode: barcode >= 0 ? barcode : d.barcode,
      productName: name >= 0 ? name : (barcode === 0 ? -1 : d.productName),
      quantity: qty >= 0 ? qty : d.quantity,
      unitCost: cost >= 0 ? cost : d.unitCost,
      sic: sic >= 0 ? sic : d.sic,
    };
  }

  async onFile(ev: Event): Promise<void> {
    const file = (ev.target as HTMLInputElement).files?.[0];
    this.rows.set([]);
    this.skipped.set([]);
    this.fileError.set(false);
    if (!file) return;
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const data: any[][] = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: true });
      const col = this.detectColumns(data[0]);
      const cell = (r: any[], i: number) => (i >= 0 && r[i] !== '' && r[i] != null ? String(r[i]).trim() : '');
      const ok: PurchaseImportRow[] = [];
      const bad: string[] = [];

      data.slice(1).forEach((r, i) => {
        const productName = cell(r, col.productName);
        const barcode = cell(r, col.barcode);
        const sic = cell(r, col.sic);
        const qty = Number(r[col.quantity]) || 0;
        const unitCost = Number(r[col.unitCost]) || 0;
        if (!productName && !barcode && !qty && !unitCost && !sic) return;

        const row = i + 2;
        const id = barcode || productName;
        if (!barcode && !productName) { bad.push(this.lang.instant('PURCHASE_ORDERS.IMPORT.ERR_IDENTIFIER', { row })); return; }
        if (qty < 0) { bad.push(this.lang.instant('PURCHASE_ORDERS.IMPORT.ERR_QTY', { row, name: id })); return; }
        if (unitCost < 0) { bad.push(this.lang.instant('PURCHASE_ORDERS.IMPORT.ERR_COST', { row, name: id })); return; }
        ok.push({ barcode, productName, SIC: sic, qty: qty > 0 ? qty : 1, unitCost: unitCost > 0 ? unitCost : 0 });
      });
      this.rows.set(ok);
      this.skipped.set(bad);
    } catch {
      this.fileError.set(true);
    }
  }

  apply(): void { this.ref.close({ lines: this.rows(), skipDuplicate: this.skipDuplicate() }); }
}
