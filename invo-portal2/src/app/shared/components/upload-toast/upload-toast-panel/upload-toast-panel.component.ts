import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { UploadToastService } from '../services/upload-toast.service';
import { SpinnerComponent } from '../../spinner';

/**
 * Internal component rendered inside the CDK overlay.
 */
@Component({
  selector: 'app-upload-toast-panel',
  standalone: true,
  imports: [CommonModule, SpinnerComponent],
  templateUrl: './upload-toast-panel.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './upload-toast-panel.component.scss',
})
export class UploadToastPanelComponent {
  svc = inject(UploadToastService);
}
