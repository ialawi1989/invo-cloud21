import '../../../account-i18n';
import { Component, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { DatePickerComponent } from '@shared/components/datepicker/date-picker.component';

import { BillLine } from '../../../models/bill.model';

export interface BillSplitData {
  line: BillLine;
}

/** One editable row; `source` is the saved child it came from (kept so its id survives). */
interface Row {
  source: BillLine | null;
  name: string;
  qty: number;
  unitCost: number;
  prodDate: Date;
  expireDate: Date;
  isDeleted: boolean;
  /** Saved batch: what was already sold from it (qty can't go below). */
  sold: number | null;
  /** Saved serial: only an "Available" one can be removed. */
  removable: boolean;
}

const asDate = (v: any) => (v instanceof Date ? v : new Date(v ?? Date.now()));

/**
 * Serial numbers / batches of a stocked bill line (legacy `SerialInsertComponent` / `BatchInsertComponent`
 * with `isBill`): each serial has its own cost, each batch a quantity, cost and production / expiry date.
 * The line's quantity and unit cost follow from them. Saved rows that are removed stay flagged `isDeleted`
 * (the server deletes them); a batch can't drop below what was already sold, a serial that left stock can't
 * be removed.
 */
@Component({
  selector: 'app-bill-split-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, MycurrencyPipe, ModalHeaderComponent, ModalFooterComponent, DatePickerComponent],
  templateUrl: './bill-split-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './bill-split-modal.component.scss',
})
export class BillSplitModalComponent {
  data = inject<BillSplitData>(MODAL_DATA);
  ref = inject<ModalRef<{ batches: BillLine[]; serials: BillLine[] } | null>>(MODAL_REF);

  serial = this.data.line.selectedItem?.type === 'serialized';
  newName = '';
  rows = signal<Row[]>(this.initialRows());

  private initialRows(): Row[] {
    const line = this.data.line;
    const src = this.serial ? line.serials : line.batches;
    return src.map(s => ({
      source: s,
      name: this.serial ? s.serial : s.batch,
      qty: s.qty,
      unitCost: s.unitCost,
      prodDate: asDate(s.prodDate),
      expireDate: asDate(s.expireDate),
      isDeleted: s.isDeleted,
      sold: s.batchInfo?.soldTotalQty ?? null,
      removable: this.serial ? (s.serialInfo ? s.serialInfo.status === 'Available' : true) : true,
    }));
  }

  private tick = signal(0);
  touch(): void { this.tick.update(n => n + 1); }

  private live = computed(() => { this.tick(); return this.rows().filter(r => !r.isDeleted); });
  totalQty = computed(() => this.live().reduce((s, r) => s + (this.serial ? 1 : r.qty), 0));
  totalCost = computed(() => this.live().reduce((s, r) => s + (this.serial ? r.unitCost : r.unitCost * r.qty), 0));

  duplicate(): boolean { const n = this.newName.trim().toLowerCase(); return !!n && this.rows().some(r => r.name.toLowerCase() === n); }
  canAdd(): boolean { return !!this.newName.trim() && !this.duplicate(); }
  belowSold(r: Row): boolean { return !this.serial && !r.isDeleted && r.sold != null && r.qty < r.sold; }
  valid = computed(() => { this.tick(); return this.rows().every(r => !this.belowSold(r)); });

  add(): void {
    const name = this.newName.trim();
    if (!name || this.duplicate()) return;
    const expire = new Date();
    expire.setDate(expire.getDate() + 30);
    const cost = this.data.line.productDefaultUnitCost || this.data.line.unitCost || 0;
    this.rows.update(l => [...l, {
      source: null, name, qty: 1, unitCost: this.serial ? cost : 0, prodDate: new Date(), expireDate: expire, isDeleted: false, sold: null, removable: true,
    }]);
    this.newName = '';
  }

  remove(r: Row): void {
    if (!r.removable) return;
    if (!r.source?.id) this.rows.update(l => l.filter(x => x !== r));
    else { r.isDeleted = true; this.touch(); }
  }

  setDate(r: Row, key: 'prodDate' | 'expireDate', v: any): void {
    if (v instanceof Date) { r[key] = v; this.touch(); }
  }

  /** Rebuilds the line's children from the rows; saved ones keep their ids. */
  done(): void {
    const line = this.data.line;
    const build = (r: Row): BillLine => {
      const c = r.source ?? new BillLine();
      if (!r.source) { c.isNew = true; c.productId = line.productId; }
      if (this.serial) { c.serial = r.name; c.qty = 1; } else { c.batch = r.name; c.qty = r.qty; }
      c.unitCost = r.unitCost;
      c.prodDate = r.prodDate;
      c.expireDate = r.expireDate;
      c.isDeleted = r.isDeleted;
      return c;
    };
    const children = this.rows().map(build);
    this.ref.close({ batches: this.serial ? [] : children, serials: this.serial ? children : [] });
  }
}
