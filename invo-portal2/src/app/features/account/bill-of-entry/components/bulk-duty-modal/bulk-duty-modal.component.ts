import '../../../account-i18n';
import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';

/** "Update Custom Duty": one duty amount to set on every ticked line of a bill of entry. */
@Component({
  selector: 'app-bulk-duty-modal',
  standalone: true,
  imports: [FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './bulk-duty-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './bulk-duty-modal.component.scss',
})
export class BulkDutyModalComponent {
  ref = inject<ModalRef<number | null>>(MODAL_REF);
  duty = signal<number | null>(null);
}
