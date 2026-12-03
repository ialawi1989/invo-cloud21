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

import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalRef } from '@shared/modal/services/modal.service';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { SearchDropdownComponent } from '@shared/components/dropdown/search-dropdown.component';

import { PaymentAccount } from '../../services/payment-method.types';

/**
 * "Per-branch GL account" override modal — legacy name "Advance".
 *
 * Each row is a branch with a single GL-account picker; the user
 * can override the method's default account on a per-branch basis.
 * Branches without a row in the map fall back to the method's
 * main `accountId` at posting time (the backend handles that
 * fallback; the modal only edits the map).
 *
 * The modal returns the updated map `{ branchId → accountId }` on
 * Save; empty values are dropped so the wire payload stays small.
 * Returns `undefined` on dismiss so the caller can no-op.
 */
export interface BranchAdvanceBranch {
  id:   string;
  name: string;
}

export interface BranchAdvanceModalData {
  branches: BranchAdvanceBranch[];
  accounts: PaymentAccount[];
  /** Current map. Pass `undefined` or `{}` for a fresh edit. */
  branchesAccounts?: Record<string, string>;
}

export type BranchAdvanceResult = Record<string, string>;

@Component({
  selector: 'app-branch-advance-modal',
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
  templateUrl: './branch-advance-modal.component.html',
  styleUrl: './branch-advance-modal.component.scss',
})
export class BranchAdvanceModalComponent {
  data = inject<BranchAdvanceModalData>(MODAL_DATA);
  ref  = inject<ModalRef<BranchAdvanceResult>>(MODAL_REF);

  readonly branches = this.data?.branches ?? [];
  readonly accounts = this.data?.accounts ?? [];

  /** Live draft — keyed by branchId. Cleared values delete the
   *  entry on save so the wire payload only carries real overrides. */
  private map = signal<Record<string, string>>({ ...(this.data?.branchesAccounts ?? {}) });

  // ─── Dropdown adapters ───────────────────────────────────────────
  accountDisplay = (a: PaymentAccount | null) => a?.name ?? '';
  accountCompare = (a: PaymentAccount | null, b: PaymentAccount | null) => (a?.id ?? '') === (b?.id ?? '');
  accountToValue = (a: PaymentAccount | null) => a?.id ?? '';

  selectedAccountFor(branchId: string): PaymentAccount | null {
    const id = this.map()[branchId];
    if (!id) return null;
    return this.accounts.find(a => a.id === id) ?? { id, name: id };
  }

  setForBranch(branchId: string, value: PaymentAccount | PaymentAccount[] | null): void {
    const picked = Array.isArray(value) ? value[0] ?? null : value;
    this.map.update(prev => {
      const next = { ...prev };
      if (picked?.id) {
        next[branchId] = picked.id;
      } else {
        delete next[branchId];
      }
      return next;
    });
  }

  save(): void {
    // Strip any stale empty entries before returning.
    const clean: Record<string, string> = {};
    for (const [bid, aid] of Object.entries(this.map())) {
      if (aid) clean[bid] = aid;
    }
    this.ref.close(clean);
  }
}
