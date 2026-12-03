import '../../account-i18n';
import { Component, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { ToastService } from '@shared/components/toast/services/toast.service';

import {
  DEFAULT_PREFIX_MAP, PrefixMap, PrefixModule, PrefixSettingsService, buildPreview,
} from '../../../settings/services/prefix-settings.service';

export type NumberMode = 'auto' | 'manual';

export interface DocumentNumberData {
  module: PrefixModule;
  /** i18n key of the document name in the title ("Invoice"). */
  nameKey: string;
  mode: NumberMode;
}

/** Closes with the chosen mode and whether the prefix settings changed (caller re-reads the next number). */
export interface DocumentNumberResult { mode: NumberMode; prefixChanged: boolean; }

/**
 * "Configure <Document> Number Preferences": auto-generate from the company prefix, or type numbers
 * manually. Edits the same `company/setPrefixSettings` entry as Settings → Prefix Settings, but only
 * for this one document type.
 */
@Component({
  selector: 'app-document-number-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './document-number-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './document-number-modal.component.scss',
})
export class DocumentNumberModalComponent implements OnInit {
  data = inject<DocumentNumberData>(MODAL_DATA);
  ref = inject<ModalRef<DocumentNumberResult | null>>(MODAL_REF);
  private prefixes = inject(PrefixSettingsService);
  private toast = inject(ToastService);

  mode = signal<NumberMode>(this.data.mode);
  prefix = signal('');
  width = signal(4);
  saving = signal(false);
  private all: PrefixMap = {};
  private original = { prefix: '', width: 4 };

  preview = computed(() => buildPreview({ prefix: this.prefix(), width: this.width() }));

  prefixError = computed(() => {
    if (this.mode() !== 'auto') return '';
    const p = this.prefix().trim();
    if (!p) return 'DOC_NUMBER.ERR_PREFIX_REQUIRED';
    const clash = Object.entries(this.all).some(([m, e]) => m !== this.data.module && (e?.prefix ?? '').trim().toLowerCase() === p.toLowerCase());
    return clash ? 'DOC_NUMBER.ERR_PREFIX_DUPLICATE' : '';
  });
  widthError = computed(() => this.mode() === 'auto' && !(this.width() >= 1 && this.width() <= 10));
  valid = computed(() => !this.prefixError() && !this.widthError());

  async ngOnInit(): Promise<void> {
    this.all = await this.prefixes.getAll();
    const cur = this.all[this.data.module] ?? DEFAULT_PREFIX_MAP[this.data.module];
    this.original = { prefix: cur.prefix, width: cur.width };
    this.prefix.set(cur.prefix);
    this.width.set(cur.width);
  }

  async save(): Promise<void> {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true);
    try {
      let changed = false;
      if (this.mode() === 'auto') {
        const next = { prefix: this.prefix().trim(), width: this.width() };
        changed = next.prefix !== this.original.prefix || next.width !== this.original.width;
        if (changed && !(await this.prefixes.save({ ...this.all, [this.data.module]: next }))) {
          this.toast.error('COMMON.OPS');
          return;
        }
      }
      this.ref.close({ mode: this.mode(), prefixChanged: changed });
    } catch (e: any) {
      this.toast.error('COMMON.OPS', e?.error?.msg ?? e?.message ?? '');
    } finally {
      this.saving.set(false);
    }
  }
}
