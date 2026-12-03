import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { RenderMode } from '../../../services/document-template.types';

/**
 * ModeChooserModalComponent
 * ─────────────────────────
 * Shown the moment the user creates a NEW template — they pick
 * either Classic (structured layout) or Designer (free-form canvas).
 *
 * The choice is locked once the template is saved: the form page
 * never exposes a render-mode switcher in edit mode, because mixing
 * Classic JSON with Designer JSON in a saved template would make
 * the view/print pages flip layouts unpredictably.
 */
@Component({
  selector: 'app-mode-chooser-modal',
  standalone: true,
  imports: [CommonModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './mode-chooser-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './mode-chooser-modal.component.scss',
})
export class ModeChooserModalComponent {
  ref = inject<ModalRef<RenderMode>>(MODAL_REF);

  selected = signal<RenderMode | ''>('classic');

  confirm(): void {
    const mode = this.selected();
    if (mode) this.ref.close(mode);
  }
}
