import { Component, Input, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ModalRef } from '../services/modal.service';

/**
 * Optional convenience header for modal content components.
 * Usage: <app-modal-header title="Edit Invoice" />
 */
@Component({
  selector: 'app-modal-header',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './modal-header.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './modal-header.component.scss'
})
export class ModalHeaderComponent {
  @Input() title    = '';
  @Input() subtitle = '';
  @Input() icon     = '';   // raw SVG path string e.g. "<path d='...'/>"
}
