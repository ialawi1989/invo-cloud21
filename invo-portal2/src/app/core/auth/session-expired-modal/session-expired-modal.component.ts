import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ModalRef } from '../../../shared/modal/services/modal.service';
import { MODAL_REF } from '../../../shared/modal/utils/modal.tokens';

/**
 * Replaces the native browser `alert()` for the "Your session has expired"
 * notification. Single OK button — no header close, no backdrop dismiss
 * (the modal is opened with `closeable: false, closeOnBackdrop: false`).
 */
@Component({
  selector: 'app-session-expired-modal',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './session-expired-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './session-expired-modal.component.scss',
})
export class SessionExpiredModalComponent {
  ref = inject<ModalRef<void>>(MODAL_REF);
}
