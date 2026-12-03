import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { FormsModule } from '@angular/forms';
import { MODAL_DATA, MODAL_REF } from '../../../../../shared/modal/utils/modal.tokens';
import { ModalRef } from '../../../../../shared/modal/services/modal.service';
import { ModalHeaderComponent } from '../../../../../shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '../../../../../shared/modal/modal-footer/modal-footer.component';
import { ContentField } from '../../models/content-library.model';

export interface SortModalData {
  fields:  ContentField[];
  current: { field: string; dir: 'asc' | 'desc' } | null;
}
export interface SortResult {
  field: string;
  dir:   'asc' | 'desc';
}

@Component({
  selector: 'app-sort-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, ModalHeaderComponent, ModalFooterComponent],
  styleUrl: './sort-modal.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './sort-modal.component.html'
})
export class SortModalComponent {
  data      = inject<SortModalData>(MODAL_DATA);
  ref       = inject<ModalRef<SortResult | null>>(MODAL_REF);
  private sanitizer = inject(DomSanitizer);

  sortField = this.data.current?.field ?? this.data.fields[0]?.key ?? '';
  sortDir: 'asc' | 'desc' = this.data.current?.dir ?? 'asc';

  apply(): void { this.ref.close({ field: this.sortField, dir: this.sortDir }); }

  fieldIcon(type: string): SafeHtml {
    const map: Record<string,string> = {
      text:'<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>',
      'long-text':'<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="15" y2="18"/>',
      number:'<line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
      boolean:'<rect x="1" y="5" width="22" height="14" rx="7"/><circle cx="16" cy="12" r="3"/>',
      date:'<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
      image:'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
      url:'<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    };
    return this.sanitizer.bypassSecurityTrustHtml(map[type] ?? map['text']);
  }
}
