import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalRef } from '@shared/modal/services/modal.service';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';

export type TablePreset = 'plain' | 'header' | 'striped' | 'minimal' | 'borderless';
export interface AddTableResult { cols: number; rows: number; preset: TablePreset; }

const MAX_COLS = 10;
const MAX_ROWS = 8;

/** "Add a table" dialog — Columns / Rows steppers kept in sync with a
 *  hover-to-size visual grid (Wix-style). Returns { cols, rows }. */
@Component({
  selector: 'app-add-table-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './add-table-modal.component.html',
  styleUrl: './add-table-modal.component.scss',
})
export class AddTableModalComponent {
  ref = inject<ModalRef<AddTableResult | undefined>>(MODAL_REF);

  readonly maxCols = MAX_COLS;
  readonly maxRows = MAX_ROWS;
  readonly colsArr = Array.from({ length: MAX_COLS }, (_, i) => i + 1);
  readonly rowsArr = Array.from({ length: MAX_ROWS }, (_, i) => i + 1);

  cols  = signal(4);
  rows  = signal(4);
  preset = signal<TablePreset>('plain');
  /** Hovered cell (1-based) — drives the live grid preview. */
  hover = signal<{ r: number; c: number } | null>(null);

  readonly presets: { id: TablePreset; name: string }[] = [
    { id: 'plain',      name: 'Plain' },
    { id: 'header',     name: 'Header' },
    { id: 'striped',    name: 'Striped' },
    { id: 'minimal',    name: 'Lines' },
    { id: 'borderless', name: 'Clean' },
  ];

  /** Effective highlighted size: the hover preview when hovering, else
   *  the committed cols/rows. */
  private size = computed(() => {
    const h = this.hover();
    return h ? { c: h.c, r: h.r } : { c: this.cols(), r: this.rows() };
  });

  isOn(r: number, c: number): boolean {
    const s = this.size();
    return r <= s.r && c <= s.c;
  }

  setCols(v: number): void { this.cols.set(this.clamp(v, MAX_COLS)); }
  setRows(v: number): void { this.rows.set(this.clamp(v, MAX_ROWS)); }

  commit(r: number, c: number): void {
    this.cols.set(c);
    this.rows.set(r);
    this.add();
  }

  add(): void { this.ref.close({ cols: this.cols(), rows: this.rows(), preset: this.preset() }); }

  private clamp(v: number, max: number): number {
    const n = Math.round(Number(v) || 1);
    return Math.max(1, Math.min(max, n));
  }
}
