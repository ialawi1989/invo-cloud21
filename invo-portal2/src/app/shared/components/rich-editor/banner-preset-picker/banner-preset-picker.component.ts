import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ModalRef } from '../../../modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '../../../modal/utils/modal.tokens';

export interface BannerPresetDescriptor {
  id: string;
  name: string;
  description: string;
}

export interface BannerPresetPickerData {
  presets: ReadonlyArray<BannerPresetDescriptor>;
}

@Component({
  selector: 'app-banner-preset-picker',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './banner-preset-picker.component.html',
  styleUrl: './banner-preset-picker.component.scss',
})
export class BannerPresetPickerComponent {
  private modalRef = inject<ModalRef<string>>(MODAL_REF);
  protected data   = inject<BannerPresetPickerData>(MODAL_DATA);

  pick(id: string): void { this.modalRef.close(id); }
}
