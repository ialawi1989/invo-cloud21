import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { DatePickerComponent } from '@shared/components/datepicker/date-picker.component';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import type { ModalRef } from '@shared/modal/services/modal.service';

import '../../transfer-i18n';
import { SalesLookupsService } from '../../../../account/services/sales-lookups.service';
import { TransferLine, TransferSubLine } from '../../models/inventory-transfer.model';

export type TransferUnitsMode = 'serial-out' | 'batch-out' | 'serial-in' | 'batch-in';

export interface TransferUnitsData {
  mode: TransferUnitsMode;
  line: TransferLine;
  branchId: string;
  /** Show unit cost fields (the `showProductCost` privilege). */
  showCost: boolean;
}

/** The serials / batches of the line after the dialog: picked ones, plus saved ones that were un-picked or removed. */
export type TransferUnitsResult = TransferSubLine[];

const ymd = (d: Date | string | null): string | null => {
  if (!d) return null;
  const x = d instanceof Date ? d : new Date(d);
  return isNaN(x.getTime()) ? null : `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const today = () => ymd(new Date())!;
const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return ymd(d)!; };
const toDate = (s: string | null): Date | null => (s ? new Date(s.slice(0, 10) + 'T00:00:00') : null);

/**
 * Serial / batch dialog of a transfer line (legacy `serialize-availablity`, `batch-availability`, `serialize-transfer-in`
 * and `batch-transfer-in` in one). Transfer out picks from what the branch holds - ticking serials, or ticking batches
 * with a quantity up to their on-hand. Transfer in types the new serials / batches (batches carry quantity, cost and
 * production / expiry dates; expiry must be after production).
 */
@Component({
  selector: 'app-transfer-units-modal',
  standalone: true,
  imports: [FormsModule, TranslateModule, DatePickerComponent, ModalHeaderComponent, ModalFooterComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './transfer-units-modal.component.html',
  styleUrl: './transfer-units-modal.component.scss',
})
export class TransferUnitsModalComponent implements OnInit {
  readonly data = inject<TransferUnitsData>(MODAL_DATA);
  readonly ref = inject<ModalRef<TransferUnitsResult | null>>(MODAL_REF);
  private lookups = inject(SalesLookupsService);

  readonly isIn = this.data.mode.endsWith('-in');
  readonly isSerial = this.data.mode.startsWith('serial');

  readonly loading = signal(false);
  readonly term = signal('');
  readonly newName = signal('');
  /** Working copy (never the form's own objects until Done). */
  readonly units = signal<TransferSubLine[]>([]);

  title = () => ({
    'serial-out': 'INVENTORY_TRANSFER.PICK_SERIALS', 'batch-out': 'INVENTORY_TRANSFER.PICK_BATCHES',
    'serial-in': 'INVENTORY_TRANSFER.ENTER_SERIALS', 'batch-in': 'INVENTORY_TRANSFER.ENTER_BATCHES',
  }[this.data.mode]);

  readonly shown = computed(() => {
    const t = this.term().trim().toLowerCase();
    return t ? this.units().filter(u => (this.isSerial ? u.serial : u.batch).toLowerCase().includes(t)) : this.units();
  });

  readonly selectedCount = computed(() => this.units().filter(u => u.isSelected && !u.isDeleted).length);

  private nameOf = (u: TransferSubLine) => (this.isSerial ? u.serial : u.batch).trim().toLowerCase();
  readonly duplicate = computed(() => {
    const n = this.newName().trim().toLowerCase();
    return !!n && this.units().some(u => !u.isDeleted && this.nameOf(u) === n);
  });
  readonly canAdd = computed(() => !!this.newName().trim() && !this.duplicate());

  /** Transfer in: every batch needs a quantity and an expiry after its production date. Transfer out: a ticked batch needs a quantity within its on-hand. */
  readonly valid = computed(() => {
    const live = this.units().filter(u => !u.isDeleted);
    if (this.data.mode === 'batch-in') return live.every(u => Number(u.qty) > 0 && !!u.prodDate && !!u.expireDate && u.expireDate > u.prodDate);
    if (this.data.mode === 'batch-out') return live.filter(u => u.isSelected).every(u => Number(u.qty) > 0 && Number(u.qty) <= u.onHand);
    return true;
  });

  async ngOnInit(): Promise<void> {
    const saved = (this.isSerial ? this.data.line.serials : this.data.line.batches).map(s => ({ ...s }));
    if (this.isIn) { this.units.set(saved); return; }

    this.loading.set(true);
    try {
      const { productId } = this.data.line;
      const rows: any[] = this.isSerial
        ? await this.lookups.getProductSerials(productId, this.data.branchId)
        : await this.lookups.getProductBatches(productId, this.data.branchId);
      const nowStr = today();
      const key = (x: any) => (this.isSerial ? x.serial : x.batch);
      const merged: TransferSubLine[] = rows.map(r => {
        const found = saved.find(s => key(s) === key(r));
        const expired = !this.isSerial && !!r.expireDate && String(r.expireDate).slice(0, 10) < nowStr;
        const onHand = Number(r.onHand) || 0;
        if (found) return { ...found, onHand: this.isSerial ? 1 : onHand || found.onHand, expired, unitCost: found.unitCost };
        return {
          id: '', qty: expired ? onHand : 0, unitCost: Number(r.unitCost) || 0, batch: r.batch ?? '', serial: r.serial ?? '',
          expireDate: r.expireDate ?? null, prodDate: r.prodDate ?? null, onHand, isSelected: expired, expired,
        };
      });
      // Saved units the branch no longer lists (already moved) stay so the backend can drop them if un-ticked.
      saved.filter(s => !rows.some(r => key(r) === key(s))).forEach(s => merged.push({ ...s, isSelected: s.isSelected }));
      this.units.set(merged);
    } finally {
      this.loading.set(false);
    }
  }

  private patch(u: TransferSubLine, change: Partial<TransferSubLine>): void {
    this.units.update(list => list.map(x => (x === u ? { ...x, ...change } : x)));
  }

  toggle(u: TransferSubLine): void {
    const on = !u.isSelected;
    // A batch ticked with no quantity yet starts at everything it holds.
    this.patch(u, { isSelected: on, ...(on && !this.isSerial && !u.qty ? { qty: u.onHand } : {}) });
  }

  setQty(u: TransferSubLine, v: any): void {
    const n = Math.max(0, Number(v) || 0);
    this.patch(u, { qty: this.isIn ? n : Math.min(n, u.onHand) });
  }
  setCost(u: TransferSubLine, v: any): void { this.patch(u, { unitCost: Math.max(0, Number(v) || 0) }); }

  d10 = (s: string | null) => (s ? String(s).slice(0, 10) : '');
  date = (s: string | null) => toDate(s);
  setDate(u: TransferSubLine, field: 'prodDate' | 'expireDate', v: any): void {
    if (!(v instanceof Date)) return;
    const s = ymd(v)!;
    if (field === 'prodDate') {
      // Expiry has to stay after production.
      this.patch(u, { prodDate: s, expireDate: u.expireDate && u.expireDate > s ? u.expireDate : ymd(new Date(v.getTime() + 86400000)) });
    } else {
      this.patch(u, { expireDate: s });
    }
  }

  add(): void {
    if (!this.canAdd()) return;
    const name = this.newName().trim();
    const unit: TransferSubLine = {
      id: '', qty: this.isSerial ? 1 : 0, unitCost: 0, batch: this.isSerial ? '' : name, serial: this.isSerial ? name : '',
      expireDate: this.isSerial ? null : tomorrow(), prodDate: this.isSerial ? null : today(), onHand: 0, isSelected: true,
    };
    this.units.update(l => [...l, unit]);
    this.newName.set('');
  }

  /** A saved unit is marked deleted (the backend removes it); a new one is simply dropped. */
  remove(u: TransferSubLine): void {
    if (u.id) this.patch(u, { isDeleted: true, isSelected: false });
    else this.units.update(l => l.filter(x => x !== u));
  }

  done(): void {
    // Hand back picked units, and saved ones that were un-ticked so the backend deletes them.
    const out = this.units().filter(u => (u.isSelected && !u.isDeleted) || (u.id && (!u.isSelected || u.isDeleted)));
    this.ref.close(out.map(u => (this.isSerial ? { ...u, qty: 1 } : u)));
  }
}
