import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';

export interface WastePopupData {
  /** The company asks for a reason with every waste. */
  enableVoidReason: boolean;
  /** A reason already typed on the line. */
  voidReason?: string;
}

/** What the dialog hands back when the user confirms: the line is waste, with the reason they gave. */
export interface WastePopupResult { isWaste: true; wasteReason: string; }

/**
 * "Waste" question shown after a saved invoice line is removed (legacy `WastePopupComponent`): was the removed item
 * wasted? Yes marks the line as waste with an optional - or, when the company requires it, mandatory - void reason.
 */
@Component({
  selector: 'app-waste-popup',
  standalone: true,
  imports: [FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './waste-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './waste-popup.component.scss',
})
export class WastePopupComponent {
  data = inject<WastePopupData>(MODAL_DATA);
  ref = inject<ModalRef<WastePopupResult | null>>(MODAL_REF);

  reason = signal(this.data.voidReason ?? '');
  missing = () => this.data.enableVoidReason && !this.reason().trim();

  yes(): void { this.ref.close({ isWaste: true, wasteReason: this.reason().trim() }); }
}
