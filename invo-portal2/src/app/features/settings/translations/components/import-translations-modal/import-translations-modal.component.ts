import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalRef } from '@shared/modal/services/modal.service';

import { ParsedImport } from '../../services/translation-csv';

export interface ImportModalData {
  entityLabel: string;
  parsed: ParsedImport;
}

/**
 * Wix-style import confirmation. Summarises what the CSV will replace,
 * lists validation warnings (unknown / blank ids) and blocks confirmation
 * on fatal errors (missing columns, empty file, nothing matched). Returns
 * `true` on confirm so the grid applies the parsed values.
 */
@Component({
  selector: 'app-import-translations-modal',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './import-translations-modal.component.html',
  styleUrl: './import-translations-modal.component.scss',
})
export class ImportTranslationsModalComponent {
  data = inject<ImportModalData>(MODAL_DATA);
  ref = inject<ModalRef<boolean>>(MODAL_REF);

  hasErrors = computed(() => this.data.parsed.errors.length > 0);

  blankIdCount = computed(
    () => this.data.parsed.warnings.filter(w => w === 'TRANSLATIONS.IMPORT.WARN_BLANK_ID').length,
  );

  /** Warnings that are raw unknown ids (not i18n keys). */
  unknownIds = computed(
    () => this.data.parsed.warnings.filter(w => w !== 'TRANSLATIONS.IMPORT.WARN_BLANK_ID'),
  );

  confirm(): void {
    this.ref.close(true);
  }

  cancel(): void {
    this.ref.dismiss();
  }
}
