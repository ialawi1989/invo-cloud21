import '../../../features/account/account-i18n';
import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import * as XLSX from 'xlsx';

import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { DropdownMenuBtnComponent, DropdownMenuBtnItem } from '@shared/components/dropdown-menu-btn/dropdown-menu-btn.component';
import { LanguageService } from '@core/i18n/language.service';
import { parseNumberField } from '../../../features/account/services/document-line-editor';

export interface ImportedLine { barcode: string; productName: string; qty: number; price: number | null; discountTotal: number; }
export interface ImportLinesResult { lines: ImportedLine[]; skipDuplicate: boolean; }

const TEMPLATE = [
  ['ProductName', 'Barcode', 'Quantity', 'Price', 'DiscountTotal'],
  ['Product A', 'BARCODE123', 1, 10.5, 0],
  ['Product B', 'BARCODE456', 2, 25, 0],
  ['Product C', 'BARCODE789', 5, 15.75, 2.5],
];

/**
 * "Import" of a document's lines from a CSV / XLSX file (columns: ProductName, Barcode, Quantity,
 * Price, DiscountTotal — first row is the header). Only rows with a barcode are kept; the caller
 * matches them to products and reports the barcodes it could not find.
 */
/**
 * Rows of the file (without the header, so the first is file row 2) → lines, plus one message per row that
 * cannot be used: no barcode, or a quantity / price / discount that is filled in but not a number (it would
 * otherwise silently become the default), or a negative quantity or price.
 */
export function parseImportLineRows(
  data: any[][], t: (key: string, params?: any) => string,
): { ok: ImportedLine[]; bad: string[] } {
  const ok: ImportedLine[] = [];
  const bad: string[] = [];
  data.forEach((r, i) => {
    const row = i + 2;
    const name = String(r[0] ?? '').trim();
    const barcode = String(r[1] ?? '').trim();
    if (!name && !barcode && (r[2] ?? '') === '' && (r[3] ?? '') === '') return;
    if (!barcode) { bad.push(t('DOC_IMPORT.ROW_NO_BARCODE', { row, name })); return; }
    const fields: [string, any, boolean][] = [['qty', r[2], true], ['price', r[3], true], ['discount', r[4], false]];
    for (const [field, raw, nonNegative] of fields) {
      const s = String(raw ?? '').trim();
      if (s === '') continue;
      const n = Number(s);
      if (!Number.isFinite(n)) { bad.push(t('DOC_IMPORT.ROW_BAD_NUMBER', { row, field, name })); return; }
      if (nonNegative && n < 0) { bad.push(t('DOC_IMPORT.ROW_NEGATIVE', { row, field, name })); return; }
    }
    ok.push({
      barcode, productName: name,
      qty: parseNumberField(r[2], 1) as number,
      price: parseNumberField(r[3], null),
      discountTotal: parseNumberField(r[4], 0) as number,
    });
  });
  return { ok, bad };
}

@Component({
  selector: 'app-doc-import-lines-modal',
  standalone: true,
  imports: [TranslateModule, ModalHeaderComponent, ModalFooterComponent, DropdownMenuBtnComponent],
  templateUrl: './doc-import-lines-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './doc-import-lines-modal.component.scss',
})
export class DocImportLinesModalComponent {
  ref = inject<ModalRef<ImportLinesResult | null>>(MODAL_REF);
  private lang = inject(LanguageService);

  rows = signal<ImportedLine[]>([]);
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
    XLSX.writeFile(wb, `lines-template.${type}`, { bookType: type });
  }

  async onFile(ev: Event): Promise<void> {
    const file = (ev.target as HTMLInputElement).files?.[0];
    this.rows.set([]);
    this.skipped.set([]);
    this.fileError.set(false);
    if (!file) return;
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const data: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });
      const { ok, bad } = parseImportLineRows(data.slice(1), (k, p) => this.lang.instant(k, p));
      this.rows.set(ok);
      this.skipped.set(bad);
    } catch {
      this.fileError.set(true);
    }
  }

  apply(): void { this.ref.close({ lines: this.rows(), skipDuplicate: this.skipDuplicate() }); }
}
