import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { ModalRef } from '../../../modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '../../../modal/utils/modal.tokens';
import { ModalHeaderComponent } from '../../../modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '../../../modal/modal-footer/modal-footer.component';
import { TabType } from '../models/tab-builder.types';
import { TabTypeIconComponent } from '../tab-type-icon/tab-type-icon.component';

export interface AddTabResult {
  name: string;
  type: TabType;
}

interface AddTabData {
  existingAbbrs: string[];
}

@Component({
  selector: 'app-add-tab-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent, TabTypeIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './add-tab-modal.component.html',
  styleUrl: './add-tab-modal.component.scss',
})
export class AddTabModalComponent {
  private modalRef = inject<ModalRef<AddTabResult>>(MODAL_REF);
  private data     = inject<AddTabData>(MODAL_DATA);

  readonly TYPE_OPTIONS: { value: TabType; labelKey: string; descKey: string }[] = [
    { value: 'specs',    labelKey: 'TAB_BUILDER.TYPES.SPECS',    descKey: 'TAB_BUILDER.TYPES.SPECS_DESC' },
    { value: 'records',  labelKey: 'TAB_BUILDER.TYPES.RECORDS',  descKey: 'TAB_BUILDER.TYPES.RECORDS_DESC' },
    { value: 'table',    labelKey: 'TAB_BUILDER.TYPES.TABLE',    descKey: 'TAB_BUILDER.TYPES.TABLE_DESC' },
    { value: 'richtext', labelKey: 'TAB_BUILDER.TYPES.RICHTEXT', descKey: 'TAB_BUILDER.TYPES.RICHTEXT_DESC' },
    { value: 'faq',       labelKey: 'TAB_BUILDER.TYPES.FAQ',       descKey: 'TAB_BUILDER.TYPES.FAQ_DESC' },
    { value: 'review',    labelKey: 'TAB_BUILDER.TYPES.REVIEW',    descKey: 'TAB_BUILDER.TYPES.REVIEW_DESC' },
    { value: 'video',     labelKey: 'TAB_BUILDER.TYPES.VIDEO',     descKey: 'TAB_BUILDER.TYPES.VIDEO_DESC' },
    { value: 'downloads', labelKey: 'TAB_BUILDER.TYPES.DOWNLOADS', descKey: 'TAB_BUILDER.TYPES.DOWNLOADS_DESC' },
    { value: 'custom',    labelKey: 'TAB_BUILDER.TYPES.CUSTOM',    descKey: 'TAB_BUILDER.TYPES.CUSTOM_DESC' },
  ];

  name      = signal('');
  type      = signal<TabType>('specs');
  nameError = signal<string>('');

  /** A tab type is always selected (defaults to `specs`), so the
   *  rule "type without a title → red title field" applies from the
   *  moment the modal opens. Show the empty-name state immediately
   *  whenever the field is blank and there's no other error to
   *  surface (duplicate-slug message takes precedence). */
  showNameError(): boolean {
    return !this.name().trim() && !this.nameError();
  }

  canCreate(): boolean {
    return !this.nameError() && !!this.name().trim();
  }

  pickType(t: TabType): void { this.type.set(t); }

  onNameChange(v: string): void {
    const slug = (v ?? '').toLowerCase().trim().replace(/\s+/g, '_');
    if (!slug) { this.nameError.set(''); return; }
    const existing = this.data?.existingAbbrs ?? [];
    this.nameError.set(existing.includes(slug) ? 'TAB_BUILDER.ERR_DUPLICATE_NAME' : '');
  }

  cancel(): void { this.modalRef.dismiss(); }
  confirm(): void {
    if (!this.canCreate()) return;
    this.modalRef.close({ name: this.name().trim(), type: this.type() });
  }
}
