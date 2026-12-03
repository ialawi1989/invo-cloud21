import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import type { ModalRef } from '@shared/modal/services/modal.service';
import { SearchDropdownComponent } from '@shared/components/dropdown/search-dropdown.component';

export interface BranchChoice { id: string; name: string; }

export interface BulkAvailabilityData {
  branches: BranchChoice[];
  /** How many options the change will hit — shown for reassurance. */
  count: number;
}

export interface BulkAvailabilityResult {
  /** Branch ids to stamp. Never empty — Apply is blocked on an empty pick. */
  branchIds: string[];
  available: boolean;
}

/**
 * "Perform change" — the legacy bulk-availability panel, as a modal.
 *
 * Picks branches and an available/unavailable state, then hands the choice
 * back; applying it to the selected rows is the caller's job.
 *
 * Multi-select rather than the legacy single-branch-or-all: it covers both of
 * those (one branch, or all of them) and the case they couldn't — a subset —
 * which otherwise meant repeating the whole flow once per branch. Defaults to
 * every branch selected, so the common "all branches" case stays one click.
 */
@Component({
  selector: 'app-bulk-availability-modal',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    TranslateModule,
    ModalHeaderComponent,
    ModalFooterComponent,
    SearchDropdownComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './bulk-availability-modal.component.html',
  styleUrl: './bulk-availability-modal.component.scss',
})
export class BulkAvailabilityModalComponent {
  private translate = inject(TranslateService);
  private modalRef = inject<ModalRef<BulkAvailabilityResult>>(MODAL_REF);
  data = inject<BulkAvailabilityData>(MODAL_DATA);

  available = signal(true);
  /** Every branch by default — the legacy default was "All branches". */
  picked = signal<BranchChoice[]>([...this.data.branches]);

  readonly allPicked = computed(() => this.picked().length === this.data.branches.length);

  display = (b: BranchChoice) => b?.name ?? '';
  compare = (a: BranchChoice, b: BranchChoice) => a?.id === b?.id;

  onBranch(value: BranchChoice | BranchChoice[] | null): void {
    this.picked.set(Array.isArray(value) ? value : (value ? [value] : []));
  }

  toggleAll(): void {
    this.picked.set(this.allPicked() ? [] : [...this.data.branches]);
  }

  apply(): void {
    this.modalRef.close({
      branchIds: this.picked().map((b) => b.id),
      available: this.available(),
    });
  }

  cancel(): void { this.modalRef.close(undefined); }
}
