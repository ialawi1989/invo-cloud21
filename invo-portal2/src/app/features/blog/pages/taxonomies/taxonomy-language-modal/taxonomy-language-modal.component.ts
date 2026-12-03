import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalRef } from '@shared/modal/services/modal.service';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';

export interface TaxonomyLanguageModalData {
  /** 'category' | 'tag' — drives the title/labels. */
  kind: 'category' | 'tag';
  /** Languages to choose from. */
  languages: { code: string; label: string; flag: string }[];
}

/**
 * "Create category / Create tag" language picker — the small dialog Wix
 * shows before the editor: choose which language the new taxonomy is
 * authored in. Returns the chosen language code (or undefined on cancel).
 */
@Component({
  selector: 'app-taxonomy-language-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './taxonomy-language-modal.component.html',
  styleUrl: './taxonomy-language-modal.component.scss',
})
export class TaxonomyLanguageModalComponent {
  data = inject<TaxonomyLanguageModalData>(MODAL_DATA);
  ref  = inject<ModalRef<string | undefined>>(MODAL_REF);
  private router = inject(Router);

  lang = signal<string>(this.data.languages.find(l => l.code === 'en')?.code ?? this.data.languages[0]?.code ?? 'en');

  addLanguage(): void {
    this.ref.dismiss();
    void this.router.navigate(['/blog/settings']);
  }
}
