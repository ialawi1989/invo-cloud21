import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import type { ModalRef } from '@shared/modal/services/modal.service';

import '../../physical-count-i18n';
import { CountBatch, CountLine, CountSerial, r3 } from '../../models/physical-count.model';

export interface CountUnitsData {
  line: CountLine;
  /** Counted lines of a calculated count are read-only. */
  readOnly: boolean;
}

/** What the dialog hands back: the serials or the batches of the line, as edited. */
export interface CountUnitsResult { serials: CountSerial[]; batches: CountBatch[] }

/**
 * Serial / batch dialog of a count line (legacy `serialize-availablity` and `batch-availability`, in physical-count mode).
 * A serialized product is counted by ticking the serials found; a batch product by typing the quantity found of each batch.
 */
@Component({
  selector: 'app-physical-count-units-modal',
  standalone: true,
  imports: [FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './physical-count-units-modal.component.html',
  styleUrl: './physical-count-units-modal.component.scss',
})
export class PhysicalCountUnitsModalComponent {
  readonly data = inject<CountUnitsData>(MODAL_DATA);
  readonly ref = inject<ModalRef<CountUnitsResult | null>>(MODAL_REF);

  readonly isSerial = this.data.line.productType === 'serialized';
  readonly term = signal('');
  // Edited on copies: cancelling must leave the line untouched.
  readonly serials = signal<CountSerial[]>(this.data.line.serials.map(s => ({ ...s })));
  readonly batches = signal<CountBatch[]>(this.data.line.batches.map(b => ({ ...b })));

  readonly shownSerials = computed(() => {
    const q = this.term().trim().toLowerCase();
    return q ? this.serials().filter(s => s.serial.toLowerCase().includes(q)) : this.serials();
  });
  readonly counted = computed(() => this.isSerial
    ? this.serials().filter(s => s.isAvailable).length
    : r3(this.batches().reduce((t, b) => t + (Number(b.enteredQty) || 0), 0)));
  readonly system = computed(() => this.isSerial
    ? this.serials().length
    : r3(this.batches().reduce((t, b) => t + (Number(b.expectedQty) || 0), 0)));

  diff = (b: CountBatch): number => r3((Number(b.enteredQty) || 0) - (Number(b.expectedQty) || 0));

  toggle(s: CountSerial): void {
    if (this.data.readOnly) return;
    s.isAvailable = !s.isAvailable;
    this.serials.update(l => [...l]);
  }

  tickAll(on: boolean): void {
    const q = this.term().trim().toLowerCase();
    this.serials.update(l => l.map(s => (!q || s.serial.toLowerCase().includes(q)) ? { ...s, isAvailable: on } : s));
  }

  setQty(b: CountBatch, v: unknown): void {
    b.enteredQty = Math.max(0, Number(v) || 0);
    this.batches.update(l => [...l]);
  }

  apply(): void { this.ref.close({ serials: this.serials(), batches: this.batches() }); }
}
