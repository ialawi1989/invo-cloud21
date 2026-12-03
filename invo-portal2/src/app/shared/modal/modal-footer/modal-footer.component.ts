import { Component, ChangeDetectionStrategy } from '@angular/core';

/**
 * Sticky footer bar for modal action buttons.
 * Usage: wrap your buttons inside <app-modal-footer>
 */
@Component({
  selector: 'app-modal-footer',
  standalone: true,
  templateUrl: './modal-footer.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './modal-footer.component.scss'
})
export class ModalFooterComponent {}
