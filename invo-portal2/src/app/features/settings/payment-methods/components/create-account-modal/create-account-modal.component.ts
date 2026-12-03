import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalRef } from '@shared/modal/services/modal.service';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { ToastService } from '@shared/components/toast/services/toast.service';

import { AccountService } from '../../../chart-of-accounts/services/account.service';
import { Account, emptyAccount } from '../../../chart-of-accounts/services/account.types';
import { AccountFormFieldsComponent } from '../../../chart-of-accounts/components/account-form-fields/account-form-fields.component';
import { findAccountType } from '../../../chart-of-accounts/utils/account-types';

import { PaymentAccount } from '../../services/payment-method.types';

/**
 * Inline "Create new GL account" modal for the payment-methods flow.
 *
 * Renders the same fields the standalone Chart-of-Accounts form
 * page uses (`<app-account-form-fields>` in full mode — name,
 * type, code, description, parent) so users get one consistent
 * surface across the modal and the dedicated
 * `/account/chart-of-accounts` page. Page chrome (breadcrumbs /
 * title / sticky save-bar) is omitted because the modal owns its
 * own header + footer.
 *
 * Saves through the chart-of-accounts service. Returns the saved
 * account as a `PaymentAccount` so the payment-methods form can
 * append it to its in-memory accounts list and pre-select it —
 * same flow as the legacy popup.
 */
export interface CreateAccountModalData {
  /** Optional seed name — pre-fills the field if the user typed
   *  something in the dropdown search before clicking Create. */
  initialName?: string;
}

@Component({
  selector: 'app-create-account-modal',
  standalone: true,
  imports: [
    CommonModule,
    TranslateModule,
    ModalHeaderComponent,
    ModalFooterComponent,
    AccountFormFieldsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './create-account-modal.component.html',
  styleUrl: './create-account-modal.component.scss',
})
export class CreateAccountModalComponent {
  private service = inject(AccountService);
  private toast   = inject(ToastService);
  data            = inject<CreateAccountModalData>(MODAL_DATA);
  ref             = inject<ModalRef<PaymentAccount>>(MODAL_REF);

  /** Pre-seed the account with the typed-in name (if any) and a
   *  sensible default type ("Bank" is by far the most common pick
   *  for payment-method flows). */
  account = signal<Account>({
    ...emptyAccount(),
    name:       this.data?.initialName ?? '',
    type:       'Bank',
    parentType: findAccountType('Bank')?.parentType ?? 'Current Assets',
  });
  saving = signal<boolean>(false);

  canSave = computed<boolean>(() => {
    const a = this.account();
    return !!a.name.trim() && !!a.type && !this.saving();
  });

  onValueChange(a: Account): void { this.account.set(a); }

  async save(): Promise<void> {
    if (!this.canSave()) return;
    this.saving.set(true);
    try {
      const res = await this.service.save(this.account());
      if (!res?.id) {
        this.toast.error('COMMON.SAVE_FAILED');
        return;
      }
      // Return the row in the `PaymentAccount` shape the caller
      // expects so it can append + select without a re-fetch.
      const a = this.account();
      this.ref.close({
        id:   res.id,
        name: a.name.trim(),
        code: a.code || undefined,
      });
    } catch (err: any) {
      this.toast.error('COMMON.SAVE_FAILED', err?.message);
    } finally {
      this.saving.set(false);
    }
  }
}
