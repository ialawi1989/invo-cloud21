import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ModalRef } from '../services/modal.service'
import { MODAL_DATA, MODAL_REF } from '../utils/modal.tokens';
import { ModalHeaderComponent } from '../modal-header/modal-header.component';
import { ModalFooterComponent } from '../modal-footer/modal-footer.component';

export interface ConfirmModalData {
  title:    string;
  message:  string;
  /** Optional callout rendered below the message (e.g. a warning about side-effects). */
  note?:    string;
  confirm?: string;  // button label, default 'Confirm'
  cancel?:  string;  // cancel button label, default 'Cancel'
  danger?:  boolean; // red confirm button
}

/**
 * Generic confirm dialog.
 * Usage:
 *   const ref = modalService.open(ConfirmModalComponent, {
 *     data: { title: 'Delete invoice', message: 'This cannot be undone.', danger: true }
 *   });
 *   const confirmed = await ref.afterClosed();  // true | undefined
 */
@Component({
  selector: 'app-confirm-modal',
  standalone: true,
  imports: [CommonModule, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './confirm-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './confirm-modal.component.scss'
})
export class ConfirmModalComponent {
  data = inject<ConfirmModalData>(MODAL_DATA);
  ref  = inject<ModalRef<boolean>>(MODAL_REF);
}
