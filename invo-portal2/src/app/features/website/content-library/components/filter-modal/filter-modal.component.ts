import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { MODAL_DATA, MODAL_REF } from '../../../../../shared/modal/utils/modal.tokens';
import { ModalRef } from '../../../../../shared/modal/services/modal.service';
import { ContentField } from '../../models/content-library.model';

export type FilterCondition = 'is' | 'contains' | 'starts-with' | 'not-empty' | 'empty';

export interface FilterModalData {
  fields:  ContentField[];
  current: { field: string; condition: FilterCondition; value: string } | null;
}
export interface FilterResult {
  field:     string;
  condition: FilterCondition;
  value:     string;
}

const ALL_CONDITIONS: { value: FilterCondition; label: string }[] = [
  { value: 'is',          label: 'Is' },
  { value: 'contains',    label: 'Contains' },
  { value: 'starts-with', label: 'Starts with' },
  { value: 'not-empty',   label: 'Is not empty' },
  { value: 'empty',       label: 'Is empty' },
];

const FIELD_ICONS: Record<string, string> = {
  text:          '<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>',
  'long-text':   '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="15" y2="18"/>',
  'rich-text':   '<path d="M4 6h16M4 10h12M4 14h8M4 18h10"/>',
  number:        '<line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  boolean:       '<rect x="1" y="5" width="22" height="14" rx="7"/><circle cx="16" cy="12" r="3"/>',
  date:          '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  image:         '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
  url:           '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  choice:        '<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  'multi-choice':'<polyline points="9 11 12 14 22 4"/><polyline points="9 17 12 20 22 10"/>',
  reference:     '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
};

@Component({
  selector: 'app-filter-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  styleUrl: './filter-modal.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './filter-modal.component.html'
})
export class FilterModalComponent {
  data = inject<FilterModalData>(MODAL_DATA);
  ref  = inject<ModalRef<FilterResult | null>>(MODAL_REF);
  private sanitizer = inject(DomSanitizer);

  conditions  = ALL_CONDITIONS;
  filterField = this.data.current?.field     ?? this.data.fields[0]?.key ?? '';
  filterCond: FilterCondition = this.data.current?.condition ?? 'is';
  filterValue = this.data.current?.value     ?? '';
  fieldDdOpen = false;

  selectedField(): ContentField {
    return this.data.fields.find(f => f.key === this.filterField) ?? this.data.fields[0];
  }

  selectField(key: string): void {
    this.filterField = key;
    this.fieldDdOpen = false;
  }

  iconHtml(type: string): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(FIELD_ICONS[type] ?? FIELD_ICONS['text']);
  }

  apply(): void {
    this.ref.close({ field: this.filterField, condition: this.filterCond, value: this.filterValue });
  }
}
