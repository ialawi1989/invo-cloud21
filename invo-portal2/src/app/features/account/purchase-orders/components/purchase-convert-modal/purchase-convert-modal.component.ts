import '../../../account-i18n';
import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';

/** Partly converted purchase order -> bill: bill the full quantities again, or only what is left. */
@Component({
  selector: 'app-purchase-convert-modal',
  standalone: true,
  imports: [TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './purchase-convert-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './purchase-convert-modal.component.scss',
})
export class PurchaseConvertModalComponent {
  ref = inject<ModalRef<'full' | 'partial' | null>>(MODAL_REF);
  choice = signal<'full' | 'partial'>('partial');
}
