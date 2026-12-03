import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';

export interface CancelReasonResult {
  confirmed: boolean;
  reason?: string;
}

@Component({
  selector: 'app-cancel-reason-modal',
  standalone: true,
  imports: [FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './cancel-reason-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './cancel-reason-modal.component.scss',
})
export class CancelReasonModalComponent {
  data = inject(MODAL_DATA, { optional: true });
  ref = inject<ModalRef<CancelReasonResult>>(MODAL_REF);

  reason = signal('');
}
