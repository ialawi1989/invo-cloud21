import '../../../account-i18n';
import { Component, OnInit, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { LanguageService } from '@core/i18n/language.service';
import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { ToastService } from '@shared/components/toast/services/toast.service';

import { Supplier } from '../../models/supplier.model';
import { SuppliersService } from '../../services/suppliers.service';
import { buildSupplierForm } from '../../services/supplier-form.builder';
import { SupplierFormDetailsComponent } from '../supplier-form-details/supplier-form-details.component';

/**
 * Create a supplier without leaving the current screen (supplier pickers of purchase orders, bills, expenses,
 * bill payments …). Legacy opened the whole supplier form as a popup: the same form body, saved through
 * `accounts/saveSupplier`; closes with `{ supplierId, supplierName }` so the caller can select the new supplier.
 */
@Component({
  selector: 'app-supplier-quick-create-modal',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent, SupplierFormDetailsComponent],
  templateUrl: './supplier-quick-create-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './supplier-quick-create-modal.component.scss',
})
export class SupplierQuickCreateModalComponent implements OnInit {
  ref = inject<ModalRef<{ supplierId: string; supplierName: string } | null>>(MODAL_REF);
  private service = inject(SuppliersService);
  private lang = inject(LanguageService);
  private toast = inject(ToastService);

  supplierData = new Supplier();
  supplierForm: FormGroup | null = null;
  saving = false;

  async ngOnInit(): Promise<void> {
    await this.lang.loadFeature('account/suppliers');
    this.supplierForm = buildSupplierForm(this.supplierData, this.service, () => null);
  }

  get canSave(): boolean {
    return !!this.supplierForm?.valid && this.supplierData.is_email_valid && !this.supplierForm?.pending;
  }

  async save(): Promise<void> {
    if (!this.canSave || this.saving) return;
    this.saving = true;
    try {
      const res: any = await this.service.saveSupplier(this.supplierData);
      if (res?.success) this.ref.close({ supplierId: res.data?.id, supplierName: this.supplierData.name });
      else this.toast.error('COMMON.OPS', typeof res === 'string' ? res : (res?.msg ?? ''));
    } catch (e: any) {
      this.toast.error('COMMON.OPS', e?.error?.msg ?? e?.message ?? '');
    } finally {
      this.saving = false;
    }
  }
}
