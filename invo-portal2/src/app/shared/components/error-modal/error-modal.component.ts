import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { ApiError } from '@core/http/services/api.service';

export interface ErrorModalData {
  title: string;
  errors: ApiError[];
}

/**
 * Error display modal showing all error types in a structured format.
 * - Validation errors grouped by field
 * - Business logic errors
 * - Server/auth errors
 * - General error messages
 *
 * Usage:
 *   errorService.showError('Failed to save', errors);
 */
@Component({
  selector: 'app-error-modal',
  standalone: true,
  imports: [CommonModule, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './error-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './error-modal.component.scss'
})
export class ErrorModalComponent {
  data = inject<ErrorModalData>(MODAL_DATA);
  ref = inject<ModalRef<void>>(MODAL_REF);

  grouped = this.groupErrors(this.data.errors);

  private groupErrors(errors: ApiError[]) {
    return {
      validation: errors.filter(e => e.type === 'validation'),
      business: errors.filter(e => e.type === 'business'),
      auth: errors.filter(e => e.type === 'auth'),
      server: errors.filter(e => e.type === 'server'),
      general: errors.filter(e => e.type === 'general'),
    };
  }
}
