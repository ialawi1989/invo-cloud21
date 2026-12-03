import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';

export interface BranchOption { value: string; label: string; }

export interface BranchFilterData {
  /** First entry is "All branches" (empty value). */
  options: BranchOption[];
  selected: string;
}

/** Single-choice branch picker - resolves with the chosen branch id ('' = all branches). */
@Component({
  selector: 'app-branch-filter-modal',
  standalone: true,
  imports: [FormsModule, TranslateModule, ModalHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './branch-filter-modal.component.html',
  styleUrl: './branch-filter-modal.component.scss',
})
export class BranchFilterModalComponent {
  data = inject<BranchFilterData>(MODAL_DATA);
  private ref = inject<ModalRef<string>>(MODAL_REF);

  search = signal('');
  filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    return q ? this.data.options.filter(o => o.label.toLowerCase().includes(q)) : this.data.options;
  });

  pick(value: string): void { this.ref.close(value); }
}
