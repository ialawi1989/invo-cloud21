import '../../account-i18n';
import { Component, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { CompanyService } from '@core/auth/services/company.service';
import { withTranslations } from '@core/i18n/with-translations';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { ToggleComponent } from '@shared/components/toggle/toggle.component';
import { ModalRef, ModalService } from '@shared/modal/services/modal.service';
import { MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { InvoiceOptionsService } from '../../../settings/services/invoice-options.service';
import { CustomFieldsService } from '../../../settings/services/custom-fields.service';
import { CustomField, FIELD_TYPE_CARDS } from '../../../settings/models/custom-field.types';
import { CustomFieldTypeModalComponent } from '../../../../shared/components/custom-field-type-modal/custom-field-type-modal.component';

import { ListSkeletonComponent } from '@shared/components/skeleton/list-skeleton/list-skeleton.component';
interface InvoiceOptionsForm {
  note: string;
  term: string;
  enableWaste: boolean;
  enableVoidReason: boolean;
  isInvoiceOptionGroupVisible: boolean;
}

const newFieldId = () => 'tmp_' + Math.random().toString(36).slice(2, 10);
const slugify = (name: string) => name.trim().toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '').slice(0, 40) || 'field';

/**
 * "Invoice Preferences" drawer, opened from the invoice view's "⋯" menu — a quick-access subset
 * of Settings ➜ Invoice Options (Preferences tab) plus a Fields tab that lets you add, rename,
 * require and remove invoice custom fields right here, without leaving the invoice. Validation
 * rules, options and layout width still need the full manager ("Manage all fields" below the list).
 * "All Preferences" opens the full settings page in a new tab for everything else.
 */
@Component({
  selector: 'app-invoice-preferences-drawer',
  standalone: true,
  imports: [ListSkeletonComponent, CommonModule, FormsModule, TranslateModule, ToggleComponent],
  templateUrl: './invoice-preferences-drawer.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './invoice-preferences-drawer.component.scss',
})
export class InvoicePreferencesDrawerComponent implements OnInit {
  ref = inject<ModalRef<void>>(MODAL_REF);
  private service = inject(InvoiceOptionsService);
  private company = inject(CompanyService);
  private toast = inject(ToastService);
  private customFields = inject(CustomFieldsService);
  private modal = inject(ModalService);

  constructor() {
    // Field-type labels (SETTINGS.CUSTOM_FIELDS.TYPES.*) live in the settings namespace, which is
    // otherwise only loaded on the /settings pages.
    withTranslations('settings');
  }

  tab = signal<'preferences' | 'fields'>('preferences');
  loading = signal(true);
  saving = signal(false);
  form: InvoiceOptionsForm = { note: '', term: '', enableWaste: false, enableVoidReason: false, isInvoiceOptionGroupVisible: false };

  fields = signal<CustomField[]>([]);
  fieldsLoading = signal(false);
  private fieldsLoaded = false;
  editingId = signal<string | null>(null);
  editName = '';
  editRequired = false;

  ngOnInit(): void {
    const opts = this.company.settings()?.invoiceOptions ?? {};
    this.form = {
      note: opts.note ?? '',
      term: opts.term ?? '',
      enableWaste: !!opts.enableWaste,
      enableVoidReason: !!opts.enableVoidReason,
      isInvoiceOptionGroupVisible: !!opts.isInvoiceOptionGroupVisible,
    };
    this.loading.set(false);
  }

  async openFieldsTab(): Promise<void> {
    this.tab.set('fields');
    if (this.fieldsLoaded) return;
    this.fieldsLoading.set(true);
    try {
      const list = await this.customFields.getByType('invoice');
      this.fields.set(list.filter(f => !f.isDeleted));
      this.fieldsLoaded = true;
    } finally {
      this.fieldsLoading.set(false);
    }
  }

  typeLabel(type: string): string {
    return FIELD_TYPE_CARDS.find(c => c.type === type)?.labelKey ?? type;
  }

  startEdit(f: CustomField): void {
    this.editingId.set(f.id);
    this.editName = f.name;
    this.editRequired = f.required;
  }
  cancelEdit(): void { this.editingId.set(null); }

  async commitEdit(): Promise<void> {
    const id = this.editingId();
    if (!id) return;
    const name = this.editName.trim();
    if (!name) { this.toast.error('COMMON.REQUIRED'); return; }
    this.fields.update(list => list.map(f => (f.id === id ? { ...f, name, required: this.editRequired } : f)));
    this.editingId.set(null);
    await this.persistFields();
  }

  async addField(): Promise<void> {
    const type = await this.modal.open<CustomFieldTypeModalComponent, void, any>(CustomFieldTypeModalComponent, { size: 'lg' }).afterClosed();
    if (!type) return;
    const field: CustomField = {
      id: newFieldId(), type, name: '', abbr: slugify(type) + '_' + Date.now().toString(36).slice(-4),
      required: false, gridTemplate: 'col-12', isDeleted: false,
    } as CustomField;
    this.fields.update(list => [...list, field]);
    this.startEdit(field);
  }

  async removeField(f: CustomField): Promise<void> {
    this.fields.update(list => list.filter(x => x.id !== f.id));
    await this.persistFields();
  }

  /** Full field set includes fields not shown here too (deleted / system) — merge instead of overwriting. */
  private async persistFields(): Promise<void> {
    const all = await this.customFields.getByType('invoice');
    const shown = this.fields();
    const shownIds = new Set(shown.map(f => f.id));
    const merged = [...shown, ...all.filter(f => !shownIds.has(f.id))];
    const ok = await this.customFields.save('invoice', merged);
    if (ok) this.toast.success('COMMON.SAVED_OK');
    else this.toast.error('COMMON.SAVE_FAILED');
  }

  async save(): Promise<void> {
    this.saving.set(true);
    try {
      const current = this.company.settings() ?? {};
      const res = await this.service.saveCompany({ ...current, invoiceOptions: { ...current.invoiceOptions, ...this.form } });
      if (res?.success) {
        await this.company.loadSettings(true);
        this.toast.success('COMMON.SAVED_OK');
        this.ref.close();
      } else {
        this.toast.error('COMMON.SAVE_FAILED');
      }
    } finally {
      this.saving.set(false);
    }
  }
}
