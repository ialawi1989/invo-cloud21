import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import type { ModalRef } from '@shared/modal/services/modal.service';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { DatePickerComponent } from '@shared/components/datepicker/date-picker.component';

export interface QuickAdjustData {
  /** Modal title. */
  title: string;
  /** Which columns to expose. Show both for the bulk "range" flow. */
  showIn:  boolean;
  showOut: boolean;
  /** Seed values (adjusted, or the recorded time) for each shown field. */
  valueIn:  Date | null;
  valueOut: Date | null;
}

export interface QuickAdjustResult {
  /** Picked clock-in date+time (or `null` to clear). */
  in:  Date | null;
  /** Picked clock-out date+time (or `null` to clear). */
  out: Date | null;
}

/**
 * attendance-quick-adjust-modal
 * ─────────────────────────────
 * Adjust attendance times without leaving the list. Shows a single
 * clock-in OR clock-out field (per-row quick edit), or BOTH as a
 * from → to range (bulk edit across selected rows). Returns the picked
 * `Date`s (or `null` to clear); the caller persists them.
 */
@Component({
  selector: 'app-attendance-quick-adjust-modal',
  standalone: true,
  imports: [
    CommonModule,
    TranslateModule,
    ModalHeaderComponent,
    ModalFooterComponent,
    DatePickerComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './attendance-quick-adjust-modal.component.html',
  styleUrl: './attendance-quick-adjust-modal.component.scss',
})
export class AttendanceQuickAdjustModalComponent {
  data = inject<QuickAdjustData>(MODAL_DATA);
  private ref = inject<ModalRef<QuickAdjustResult>>(MODAL_REF);

  inValue  = signal<Date | null>(this.data.valueIn  ?? null);
  outValue = signal<Date | null>(this.data.valueOut ?? null);

  /** In bulk (both) mode at least one field must be set; single mode is
   *  always saveable (empty = clear the adjustment). */
  canSave = computed(() =>
    !(this.data.showIn && this.data.showOut) || this.inValue() != null || this.outValue() != null,
  );

  clearAll(): void { this.inValue.set(null); this.outValue.set(null); }
  save(): void { this.ref.close({ in: this.inValue(), out: this.outValue() }); }
  cancel(): void { this.ref.dismiss(); }
}
