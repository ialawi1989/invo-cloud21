import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { saveAs } from 'file-saver';

import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import type { ModalRef } from '@shared/modal/services/modal.service';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import {
  SegmentedToggleComponent, SegmentedToggleOption,
} from '@shared/components/segmented-toggle/segmented-toggle.component';
import { LoadingOverlayComponent } from '@shared/components/spinner/loading-overlay/loading-overlay.component';
import { parseCsv, CsvColumn } from '@shared/components/import-wizard/utils/csv-parser';
import { readXlsx } from '@shared/components/import-wizard/utils/xlsx-reader';
import { buildXlsxBlob } from '@shared/components/import-wizard/utils/xlsx-writer';

import {
  OpeningBalancesService, FileType, ImportError,
  InventoryImportRow, PartyImportRow,
} from '../../../services/opening-balances.service';

export interface ImportExportData { branchId: string; }
export interface ImportExportResult { reload: boolean; }

type TabKey = 'inventory' | 'supplier' | 'customer';

interface TabConfig {
  key:        TabKey;
  labelKey:   string;
  exportKind: 'inventory' | 'suppliers' | 'customers';
  fileBase:   string;
  /** Column order for template + parsing (label = template header). */
  columns:    CsvColumn[];
  /** One example row for the template. */
  example:    string[];
}

const TABS: TabConfig[] = [
  {
    key: 'inventory', labelKey: 'OPENING_BALANCES.IE.INVENTORY', exportKind: 'inventory', fileBase: 'products',
    columns: [
      { key: 'barcode', label: 'Barcode' }, { key: 'name', label: 'Product Name' },
      { key: 'openingBalance', label: 'Opening Balance' }, { key: 'openingBalanceCost', label: 'Unit Cost' },
    ],
    example: ['1234567890', 'Sample Product', '100', '5.500'],
  },
  {
    key: 'supplier', labelKey: 'OPENING_BALANCES.IE.SUPPLIER', exportKind: 'suppliers', fileBase: 'suppliers',
    columns: [{ key: 'name', label: 'Supplier Name' }, { key: 'phone', label: 'Phone' }, { key: 'openingBalance', label: 'Opening Balance' }],
    example: ['Sample Supplier', '+97300000000', '250.000'],
  },
  {
    key: 'customer', labelKey: 'OPENING_BALANCES.IE.CUSTOMER', exportKind: 'customers', fileBase: 'customers',
    columns: [{ key: 'name', label: 'Customer Name' }, { key: 'phone', label: 'Phone' }, { key: 'openingBalance', label: 'Opening Balance' }],
    example: ['Sample Customer', '+97300000000', '150.000'],
  },
];

/**
 * import-export-modal
 * ───────────────────
 * Bulk import/export opening balances for Inventory Assets, Suppliers and
 * Customers. Per tab: download a CSV/XLSX template, import a filled file, or
 * export the current balances. Imports are parsed client-side (CSV or XLSX)
 * and posted via {@link OpeningBalancesService}; any per-row errors the
 * backend returns are surfaced inline.
 */
@Component({
  selector: 'app-opening-balances-import-export',
  standalone: true,
  imports: [CommonModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent, SegmentedToggleComponent, LoadingOverlayComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './import-export-modal.component.html',
  styleUrl: './import-export-modal.component.scss',
})
export class ImportExportModalComponent {
  private data    = inject<ImportExportData>(MODAL_DATA);
  private ref     = inject<ModalRef<ImportExportResult>>(MODAL_REF);
  private service = inject(OpeningBalancesService);

  readonly tabOptions: SegmentedToggleOption[] = TABS.map((t) => ({ value: t.key, label: t.labelKey }));

  tab      = signal<TabKey>('inventory');
  fileName = signal<string>('');
  rows     = signal<Array<Record<string, string>>>([]);
  errors   = signal<ImportError[]>([]);
  busy     = signal<boolean>(false);
  /** Inline success/error banner (toasts render behind the modal overlay). */
  notice   = signal<{ kind: 'ok' | 'err'; text: string } | null>(null);
  /** Set once any import succeeds, so the parent reloads on close. */
  private didImport = false;

  private cfg = computed(() => TABS.find((t) => t.key === this.tab())!);

  onTab(v: string): void {
    this.tab.set((v as TabKey) ?? 'inventory');
    this.fileName.set(''); this.rows.set([]); this.errors.set([]); this.notice.set(null);
  }

  async onFile(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.fileName.set(file.name);
    this.errors.set([]); this.notice.set(null);
    try {
      const cols = this.cfg().columns;
      let records: Array<Record<string, string>>;
      if (/\.xlsx$/i.test(file.name)) {
        const grid = await readXlsx(file);
        records = grid.slice(1).map((cells) => {   // skip header row
          const r: Record<string, string> = {};
          cols.forEach((c, i) => (r[c.key] = String(cells[i] ?? '').trim()));
          return r;
        });
      } else {
        records = parseCsv(await file.text(), cols);
      }
      // Keep rows that carry a name / barcode.
      const keyField = this.cfg().key === 'inventory' ? 'barcode' : 'name';
      this.rows.set(records.filter((r) => (r[keyField] || r['name'] || '').trim().length > 0));
      if (!this.rows().length) this.notice.set({ kind: 'err', text: 'OPENING_BALANCES.IE.EMPTY_FILE' });
    } catch {
      this.rows.set([]);
      this.notice.set({ kind: 'err', text: 'OPENING_BALANCES.IE.PARSE_FAILED' });
    } finally {
      input.value = ''; // allow re-picking the same file
    }
  }

  downloadTemplate(type: FileType): void {
    const cfg = this.cfg();
    const rows: string[][] = [cfg.columns.map((c) => c.label), cfg.example];
    if (type === 'csv') {
      const csv = rows.map((r) => r.map((c) => /[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c).join(',')).join('\r\n');
      saveAs(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${cfg.fileBase}_template.csv`);
    } else {
      saveAs(buildXlsxBlob(rows), `${cfg.fileBase}_template.xlsx`);
    }
  }

  async doExport(type: FileType): Promise<void> {
    this.busy.set(true);
    this.notice.set(null);
    try {
      await this.service.exportFile(this.cfg().exportKind, this.data.branchId, type);
    } catch {
      this.notice.set({ kind: 'err', text: 'COMMON.SAVE_FAILED' });
    } finally {
      this.busy.set(false);
    }
  }

  async doImport(): Promise<void> {
    const cfg = this.cfg();
    const raw = this.rows();
    if (!raw.length) return;
    this.busy.set(true);
    this.errors.set([]);
    try {
      const num = (v: string) => Math.max(0, parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0);
      let res;
      if (cfg.key === 'inventory') {
        const products: InventoryImportRow[] = raw.map((r) => ({
          barcode: (r['barcode'] || '').trim(), name: (r['name'] || '').trim(),
          openingBalance: num(r['openingBalance']), openingBalanceCost: num(r['openingBalanceCost']),
        }));
        res = await this.service.importInventory(this.data.branchId, products);
      } else {
        const party: PartyImportRow[] = raw.map((r) => ({
          name: (r['name'] || '').trim(), phone: (r['phone'] || '').trim(), openingBalance: num(r['openingBalance']),
        }));
        res = cfg.key === 'supplier'
          ? await this.service.importSuppliers(this.data.branchId, party)
          : await this.service.importCustomers(this.data.branchId, party);
      }

      this.errors.set(res.errors);
      if (res.success) {
        this.didImport = true;
        this.notice.set({ kind: 'ok', text: 'OPENING_BALANCES.IE.IMPORTED' });
        this.fileName.set(''); this.rows.set([]);
      } else if (!res.errors.length) {
        this.notice.set({ kind: 'err', text: res.msg || 'COMMON.SAVE_FAILED' });
      }
    } catch {
      this.notice.set({ kind: 'err', text: 'COMMON.SAVE_FAILED' });
    } finally {
      this.busy.set(false);
    }
  }

  close(): void { this.ref.close({ reload: this.didImport }); }
}
