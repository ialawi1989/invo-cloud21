import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { EmployeeLite } from '../../models/appointment.types';
import { employeeColor } from '../../utils/employee-color';

export interface StaffFilterData {
  employees: EmployeeLite[];
  /** Ids currently hidden from the calendar. */
  hiddenIds: string[];
}

/** Resolves with the new list of hidden ids, or nothing when dismissed. */
@Component({
  selector: 'app-staff-filter-modal',
  standalone: true,
  imports: [FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './staff-filter-modal.component.html',
  styleUrl: './staff-filter-modal.component.scss',
})
export class StaffFilterModalComponent {
  private data = inject<StaffFilterData>(MODAL_DATA);
  ref = inject<ModalRef<string[]>>(MODAL_REF);

  search = signal('');
  hidden = signal<Set<string>>(new Set(this.data.hiddenIds));

  filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    return q ? this.data.employees.filter(e => e.name.toLowerCase().includes(q)) : this.data.employees;
  });

  color(id: string): string { return employeeColor(id); }

  toggle(id: string): void {
    this.hidden.update(set => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  /** Applies to whoever the search currently shows. */
  setAll(visible: boolean): void {
    this.hidden.update(set => {
      const next = new Set(set);
      for (const e of this.filtered()) { if (visible) next.delete(e.id); else next.add(e.id); }
      return next;
    });
  }

  apply(): void { this.ref.close(Array.from(this.hidden())); }
}
