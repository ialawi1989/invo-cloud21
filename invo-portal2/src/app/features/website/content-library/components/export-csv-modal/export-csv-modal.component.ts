import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MODAL_DATA, MODAL_REF } from '../../../../../shared/modal/utils/modal.tokens';
import { ModalRef } from '../../../../../shared/modal/services/modal.service';
import { ContentField } from '../../models/content-library.model';
import { Website } from '../../../models/website.model';

type ExportStep = 'choose' | 'exporting' | 'ready';
type ExportMode = 'all' | 'filtered' | 'fields';

export interface ExportCsvData {
  collectionName: string;
  allFields: ContentField[];
  visibleFields: ContentField[];
  allItems: Website[];
  filteredItems: Website[];
}

@Component({
  selector: 'app-export-csv-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  styleUrl: './export-csv-modal.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './export-csv-modal.component.html'
})
export class ExportCsvModalComponent {
  data = inject<ExportCsvData>(MODAL_DATA);
  ref  = inject<ModalRef>(MODAL_REF);

  step     = signal<ExportStep>('choose');
  progress = signal(0);
  mode: ExportMode = 'all';

  private csvBlob: Blob | null = null;

  startExport(): void {
    this.step.set('exporting');
    this.progress.set(0);

    // Build CSV content
    const fields = this.mode === 'fields'
      ? this.data.allFields
      : (this.mode === 'all' ? this.data.allFields : this.data.visibleFields);

    const items = this.mode === 'fields'
      ? []
      : (this.mode === 'all' ? this.data.allItems : this.data.filteredItems);

    const header = fields.map(f => `"${f.name}"`).join(',');
    const rows = items.map(item =>
      fields.map(f => {
        const val = item.template?.data?.[f.key];
        const str = val === null || val === undefined ? '' :
                    typeof val === 'object' ? JSON.stringify(val) : String(val);
        return `"${str.replace(/"/g, '""')}"`;
      }).join(',')
    );
    const csv = [header, ...rows].join('\n');
    this.csvBlob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });

    // Simulate progress
    const total = Math.max(rows.length, 1);
    let current = 0;
    const tick = () => {
      current += Math.ceil(total * 0.15) + Math.floor(Math.random() * 5);
      if (current >= total) {
        this.progress.set(100);
        setTimeout(() => this.step.set('ready'), 400);
        return;
      }
      this.progress.set(Math.min(Math.round((current / total) * 100), 99));
      setTimeout(tick, 120 + Math.random() * 200);
    };
    setTimeout(tick, 300);
  }

  downloadFile(): void {
    if (!this.csvBlob) return;
    const url = URL.createObjectURL(this.csvBlob);
    const a   = document.createElement('a');
    a.href     = url;
    a.download = `${this.data.collectionName || 'export'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.ref.close({ exported: true });
  }
}
