import '../../account-i18n';
import { Component, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';

export interface SerialBatchOption { value: string; hint?: string; disabled: boolean; }
export interface SerialBatchData {
  kind: 'serial' | 'batch';
  options: SerialBatchOption[];
  selected: string;
}

/**
 * Picker for a serialized / batch line (legacy SerialListComponent + BatchListComponent in one):
 * one value per line; values already taken by another line are shown disabled.
 */
@Component({
  selector: 'app-doc-serial-batch-modal',
  standalone: true,
  imports: [TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './doc-serial-batch-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './doc-serial-batch-modal.component.scss',
})
export class DocSerialBatchModalComponent {
  data = inject<SerialBatchData>(MODAL_DATA);
  ref = inject<ModalRef<string | null>>(MODAL_REF);

  term = signal('');
  picked = signal(this.data.selected || '');
  shown = computed(() => {
    const t = this.term().trim().toLowerCase();
    return t ? this.data.options.filter(o => o.value.toLowerCase().includes(t)) : this.data.options;
  });
}
