import { Component, inject, signal, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MODAL_DATA, MODAL_REF } from '../../../../../shared/modal/utils/modal.tokens';
import { ModalRef, ModalService } from '../../../../../shared/modal/services/modal.service';
import { ContentField, ContentItemTemplate } from '../../models/content-library.model';
import { ContentLibraryService } from '../../services/content-library.service';
import { Website } from '../../../models/website.model';
import { MediaPickerModalComponent, MediaPickerConfig } from '../../../../../shared/components/media-picker';
import { ReferencePickerComponent, RefItem } from '../reference-picker/reference-picker.component';

export interface ItemDrawerData {
  item:         Website | null;   // null = new item
  fields:       ContentField[];
  collectionId: string;
}

export interface ItemDrawerResult {
  saved: Website;
}

@Component({
  selector: 'app-item-detail-drawer',
  standalone: true,
  imports: [CommonModule, FormsModule, ReferencePickerComponent],
  styleUrl: './item-detail-panel.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './item-detail-panel.component.html'
})
export class ItemDetailDrawerComponent implements OnInit {
  data       = inject<ItemDrawerData>(MODAL_DATA);
  ref        = inject<ModalRef<ItemDrawerResult | { action: string }>>(MODAL_REF);
  private cms      = inject(ContentLibraryService);
  private modalSvc = inject(ModalService);

  saving   = signal(false);
  formData: Record<string, any> = {};

  ngOnInit(): void {
    this.formData = { ...(this.data.item?.template?.data ?? {}) };
    if (!this.data.item) {
      this.data.fields.filter(f => f.type === 'boolean').forEach(f => this.formData[f.key] = false);
    }
  }

  onTitleChange(value: string): void {
    const slug = this.data.fields.find(f => f.type === 'url');
    if (slug) {
      this.formData[slug.key] = '/' + value.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
    }
  }

  /** Returns an error string for the field, or '' if valid. */
  getFieldError(field: ContentField): string {
    const f: any = field;
    const val = this.formData[field.key];
    const str = typeof val === 'string' ? val : '';
    const len = str.length;

    // Character limits (text types)
    if (f.limitCharCount) {
      if (f.minLength != null && len > 0 && len < f.minLength) {
        return `Minimum ${f.minLength} characters required (${len} entered)`;
      }
      if (f.maxLength != null && len > f.maxLength) {
        return `Maximum ${f.maxLength} characters allowed (${len} entered)`;
      }
    }

    // Regex (text types)
    if (f.regex && str.length > 0) {
      try {
        if (!new RegExp(f.regex).test(str)) {
          return `Value does not match the required pattern`;
        }
      } catch { /* invalid regex, skip */ }
    }

    // Number range
    if (f.limitRange && field.type === 'number' && val != null && val !== '') {
      const num = Number(val);
      if (f.rangeMin != null && num < f.rangeMin) return `Minimum value is ${f.rangeMin}`;
      if (f.rangeMax != null && num > f.rangeMax) return `Maximum value is ${f.rangeMax}`;
    }

    // Item count (list fields)
    if (field.cardinality === 'many' && Array.isArray(val)) {
      if (f.minItems != null && val.length < f.minItems) {
        return `At least ${f.minItems} item(s) required (${val.length} added)`;
      }
      if (f.maxItems != null && val.length > f.maxItems) {
        return `Maximum ${f.maxItems} item(s) allowed (${val.length} added)`;
      }
    }

    // Required
    if (field.required) {
      if (val == null || val === '' || (Array.isArray(val) && val.length === 0)) {
        return `${field.name} is required`;
      }
    }

    return '';
  }

  /** Returns true if any field has a validation error. */
  hasErrors(): boolean {
    return this.data.fields.some(f => !!this.getFieldError(f));
  }

  async save(): Promise<void> {
    if (this.hasErrors()) return;
    this.saving.set(true);
    try {
      // Ensure template is a proper ContentItemTemplate instance
      const website = this.data.item ?? this.cms.buildNewItem(this.data.collectionId, {});
      if (!(website.template instanceof ContentItemTemplate)) {
        const tpl = new ContentItemTemplate();
        tpl.ParseJson(website.template ?? {});
        website.template = tpl;
      }
      website.template.data         = { ...this.formData };
      website.template.collectionId = this.data.collectionId;
      website.template.status       = website.template.status || 'draft';
      website.name                  = this.formData['title'] ?? 'Untitled';

      const res = await this.cms.saveItem(website);
      if (!this.data.item && res?.data?.id) website.id = res.data.id;

      this.ref.close({ saved: website } as ItemDrawerResult);
    } finally {
      this.saving.set(false);
    }
  }

  async openMediaPicker(fieldKey: string): Promise<void> {
    const pickerRef = this.modalSvc.open<MediaPickerModalComponent, MediaPickerConfig, any>(
      MediaPickerModalComponent,
      {
        size: 'xl',
        data: { contentTypes: ['image'], multiple: false, title: 'Choose an Image' },
      },
    );
    const selected = await pickerRef.afterClosed();
    if (selected?.url) {
      this.formData[fieldKey] = {
        url: selected.imageUrl || selected.thumbUrl || '',
        id: selected.id,
        name: selected.name,
      };
    }
  }
}
