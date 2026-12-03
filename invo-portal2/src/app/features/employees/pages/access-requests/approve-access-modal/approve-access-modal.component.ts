import { Component, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { SegmentedToggleComponent } from '@shared/components/segmented-toggle/segmented-toggle.component';
import { DatePickerComponent } from '@shared/components/datepicker';

export interface ApproveAccessData {
  employeeName: string;
  page: string;
}

/** Result: `grantedUntil` is an ISO string, or null for "no end date". */
export interface ApproveAccessResult {
  grantedUntil: string | null;
}

type Period = '1d' | '7d' | '30d' | 'custom' | 'none';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Approve an access request and choose how long the access lasts. */
@Component({
  selector: 'app-approve-access-modal',
  standalone: true,
  imports: [CommonModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent, SegmentedToggleComponent, DatePickerComponent],
  templateUrl: './approve-access-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './approve-access-modal.component.scss',
})
export class ApproveAccessModalComponent {
  readonly data = inject<ApproveAccessData>(MODAL_DATA);
  readonly ref  = inject<{ close(r?: ApproveAccessResult): void; dismiss(): void }>(MODAL_REF);

  readonly options = [
    { value: '1d',     label: 'EMPLOYEES.ACCESS_REQUESTS.P_1D' },
    { value: '7d',     label: 'EMPLOYEES.ACCESS_REQUESTS.P_7D' },
    { value: '30d',    label: 'EMPLOYEES.ACCESS_REQUESTS.P_30D' },
    { value: 'custom', label: 'EMPLOYEES.ACCESS_REQUESTS.P_CUSTOM' },
    { value: 'none',   label: 'EMPLOYEES.ACCESS_REQUESTS.P_NONE' },
  ];

  readonly period = signal<Period>('7d');
  readonly customDate = signal<Date | null>(null);
  /** Earliest pickable day: today (a later time today is still valid). */
  readonly today = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; })();

  /** End instant for the chosen period; null when open-ended or not yet picked. */
  readonly until = computed<Date | null>(() => {
    switch (this.period()) {
      case '1d':     return new Date(Date.now() + DAY_MS);
      case '7d':     return new Date(Date.now() + 7 * DAY_MS);
      case '30d':    return new Date(Date.now() + 30 * DAY_MS);
      case 'custom': return this.customDate();
      default:       return null;
    }
  });

  /** A custom date is chosen but is not in the future. */
  readonly pastCustom = computed(() => this.period() === 'custom' && !!this.customDate() && !this.valid());

  readonly valid = computed(() => this.period() === 'none' || (this.until()?.getTime() ?? 0) > Date.now());

  submit(): void {
    if (!this.valid()) return;
    this.ref.close({ grantedUntil: this.until()?.toISOString() ?? null });
  }
}
