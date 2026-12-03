import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';

export type RemainingChoice = 'wallet' | 'change' | 'cancel';

/**
 * The tender is larger than what the picked invoices settle: ask where the excess goes —
 * kept as credit on the customer's wallet, or handed back as change (legacy `confirmRemainingAmount`).
 */
@Component({
  selector: 'app-remaining-amount-modal',
  standalone: true,
  imports: [TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './remaining-amount-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './remaining-amount-modal.component.scss',
})
export class RemainingAmountModalComponent {
  data = inject<{ amount: string }>(MODAL_DATA);
  ref = inject<ModalRef<RemainingChoice>>(MODAL_REF);
}
