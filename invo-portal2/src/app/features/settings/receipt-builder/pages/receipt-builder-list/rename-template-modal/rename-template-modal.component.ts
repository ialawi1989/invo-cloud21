import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';

import { ReceiptBuilderService } from '../../../services/receipt-builder.service';

export interface RenameTemplateModalData {
  /** Server id of the template to rename. Required. */
  id: string;
  /** Current name — pre-fills the input. */
  currentName: string;
}

/**
 * Renames a receipt-builder template without leaving the list page.
 *
 * Why a modal instead of inline edit-on-row:
 *   The full template (with `recieptTemplate[]`) is what `save()` expects
 *   — the list endpoint only returns a summary. So we fetch the full
 *   template here, swap the name, and round-trip through `save()`. A
 *   modal also gives the user an obvious cancel path; an accidental
 *   blur on an inline editor would silently rename.
 */
@Component({
  selector: 'app-rename-template-modal',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    TranslateModule,
    ModalHeaderComponent,
    ModalFooterComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './rename-template-modal.component.html',
  styleUrl: './rename-template-modal.component.scss',
})
export class RenameTemplateModalComponent {
  private service = inject(ReceiptBuilderService);

  data = inject<RenameTemplateModalData>(MODAL_DATA);
  ref  = inject<ModalRef<{ id: string; name: string } | undefined>>(MODAL_REF);

  name  = signal<string>(this.data.currentName ?? '');
  busy  = signal<boolean>(false);
  error = signal<string>('');

  canSave(): boolean {
    const next = this.name().trim();
    return next.length > 0 && next !== (this.data.currentName ?? '').trim();
  }

  async save(): Promise<void> {
    const next = this.name().trim();
    if (!next) {
      this.error.set('Name is required');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      // Fetch the full template (the list endpoint only returns a
      // summary, but `save()` round-trips the entire `recieptTemplate`
      // payload). Swap the name, persist, then close with the new name
      // so the parent list can refresh in place.
      const full = await this.service.getById(this.data.id);
      if (!full) {
        this.error.set('Template not found');
        this.busy.set(false);
        return;
      }
      const result = await this.service.save({ ...full, name: next });
      if (!result.success) {
        this.error.set('Save failed');
        this.busy.set(false);
        return;
      }
      this.ref.close({ id: this.data.id, name: next });
    } catch (err) {
      console.error('Rename failed', err);
      this.error.set('Save failed');
      this.busy.set(false);
    }
  }
}
