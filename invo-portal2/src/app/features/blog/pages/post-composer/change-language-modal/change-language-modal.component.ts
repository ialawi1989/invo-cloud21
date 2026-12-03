import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalRef } from '@shared/modal/services/modal.service';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { LanguageService } from '@core/i18n/language.service';

export interface ChangeLanguageModalData {
  /** Current draft language code (e.g. 'en'). */
  current: string;
  /** Codes of languages already activated for this post — those are
   *  not eligible as the *new* default (the user can already switch
   *  to them via the language tabs). */
  active: string[];
  /** Codes the merchant has configured in Blog Settings. */
  supported: string[];
}

/**
 * "Change the draft language" dialog. Lets the editor pick a new
 * default language for the draft when one was set in error or never
 * set at all. Returns the picked language code (or undefined on
 * cancel) via `ref.afterClosed()`.
 */
@Component({
  selector: 'app-change-language-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './change-language-modal.component.html',
  styleUrl: './change-language-modal.component.scss',
})
export class ChangeLanguageModalComponent {
  ref       = inject<ModalRef<string | undefined>>(MODAL_REF);
  data      = inject<ChangeLanguageModalData>(MODAL_DATA);
  private langSvc   = inject(LanguageService);

  picked = signal<string>(this.data.current);

  options = computed(() => {
    // Show every supported language. The user can also switch to a
    // language that doesn't have a translation yet — it just becomes
    // the new default and the existing text moves with them.
    const codes = (this.data.supported?.length ? this.data.supported : ['en']);
    return codes.map(code => ({
      code,
      label: this.labelFor(code),
      flag: this.flagFor(code),
    }));
  });

  currentLabel = computed(() => this.labelFor(this.data.current));

  private labelFor(code: string): string {
    return this.langSvc.available.find(a => a.code === code)?.nativeLabel ?? code.toUpperCase();
  }

  /** Crude code → flag emoji mapper using the language code's
   *  region heuristic. Falls back to a globe. */
  private flagFor(code: string): string {
    const map: Record<string, string> = {
      en: '🇺🇸', ar: '🇧🇭', he: '🇮🇱', fa: '🇮🇷', ur: '🇵🇰',
      es: '🇪🇸', fr: '🇫🇷', de: '🇩🇪', it: '🇮🇹', pt: '🇵🇹',
      tr: '🇹🇷', ru: '🇷🇺', zh: '🇨🇳', ja: '🇯🇵', ko: '🇰🇷',
    };
    return map[code.toLowerCase()] ?? '🌐';
  }

  confirm(): void {
    const v = this.picked();
    if (!v || v === this.data.current) { this.ref.dismiss(); return; }
    this.ref.close(v);
  }
}
