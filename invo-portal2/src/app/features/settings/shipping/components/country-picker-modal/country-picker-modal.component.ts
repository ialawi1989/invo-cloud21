import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';

export interface CountryPickerModalData {
  /** Names of countries already selected for THIS zone — pre-tick. */
  selected:  string[];
  /** Names already taken by OTHER zones — show as disabled rows so
   *  the user can see what's unavailable + why. */
  takenByOthers: string[];
  /** All country names available to pick from (already loaded by
   *  the caller; the modal doesn't fetch). */
  countries: string[];
  /** Modal title. */
  title:     string;
}

export type CountryPickerModalResult = string[] | undefined;

/**
 * Multi-country picker — checkbox list with search + select-all-
 * filtered, used by the shipping page when the user adds a zone
 * or edits an existing zone's country set.
 */
@Component({
  selector: 'app-country-picker-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './country-picker-modal.component.html',
  styleUrl: './country-picker-modal.component.scss',
})
export class CountryPickerModalComponent {
  data = inject<CountryPickerModalData>(MODAL_DATA);
  private ref = inject<ModalRef<CountryPickerModalResult>>(MODAL_REF);

  search = signal<string>('');
  selectedSet = signal<Set<string>>(new Set(this.data.selected));
  takenSet    = signal<Set<string>>(new Set(this.data.takenByOthers));

  filtered = computed<string[]>(() => {
    const q = this.search().trim().toLowerCase();
    if (!q) return this.data.countries;
    return this.data.countries.filter(c => c.toLowerCase().includes(q));
  });

  toggle(country: string): void {
    this.selectedSet.update(set => {
      const next = new Set(set);
      next.has(country) ? next.delete(country) : next.add(country);
      return next;
    });
  }

  /** Select-all targets only the currently-filtered list — and
   *  skips any country already taken by another zone, since
   *  those are disabled in the row. */
  selectAllFiltered(): void {
    this.selectedSet.update(set => {
      const next = new Set(set);
      for (const c of this.filtered()) {
        if (!this.takenSet().has(c) || next.has(c)) next.add(c);
      }
      return next;
    });
  }

  clearAll(): void {
    this.selectedSet.set(new Set());
  }

  apply(): void {
    this.ref.close(Array.from(this.selectedSet()));
  }
  cancel(): void {
    this.ref.dismiss();
  }
}
