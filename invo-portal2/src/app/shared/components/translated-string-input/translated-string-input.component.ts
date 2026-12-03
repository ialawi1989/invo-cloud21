import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { LanguageService } from '@core/i18n/language.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { TranslateLinkComponent } from '@shared/components/translate-link/translate-link.component';
import {
  TranslationLang,
  TranslationModalComponent,
  TranslationModalData,
} from '@shared/components/translation-modal/translation-modal.component';

import { TranslatedString } from '../../../features/promotions/models/common.model';

/**
 * One text field stored as a per-language map (legacy `TranslatedString`).
 * The input edits the UI-language entry; the "Translation" link opens the
 * shared translation modal for the rest and writes the whole map back —
 * the legacy `[(ngModel)]="x[lang]"` + `loadTranslationModal` pair as one control.
 */
@Component({
  selector: 'app-translated-string-input',
  standalone: true,
  imports: [FormsModule, TranslateModule, TranslateLinkComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './translated-string-input.component.html',
  styleUrl: './translated-string-input.component.scss',
})
export class TranslatedStringInputComponent {
  private lang = inject(LanguageService);
  private modal = inject(ModalService);

  value = input<TranslatedString | null | undefined>({});
  label = input<string>('');
  placeholder = input<string>('');
  required = input<boolean>(false);
  multiline = input<boolean>(false);
  valueChange = output<TranslatedString>();

  private code = computed(() => this.lang.current() || 'en');
  text = computed(() => this.value()?.[this.code()] ?? '');

  setText(text: string): void {
    this.valueChange.emit({ ...(this.value() ?? {}), [this.code()]: text });
  }

  async openTranslation(): Promise<void> {
    const ref = this.modal.open<TranslationModalComponent, TranslationModalData, TranslationLang | null>(
      TranslationModalComponent,
      {
        size: 'sm',
        data: { initial: { ...(this.value() ?? {}) }, multiline: this.multiline() },
        closeOnBackdrop: false,
      },
    );
    const result = await ref.afterClosed();
    if (result) this.valueChange.emit({ ...result });
  }
}
