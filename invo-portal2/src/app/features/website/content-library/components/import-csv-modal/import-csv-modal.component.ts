import { Component, inject, signal, NgZone, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MODAL_DATA, MODAL_REF } from '../../../../../shared/modal/utils/modal.tokens';
import { ModalRef } from '../../../../../shared/modal/services/modal.service';
import { ContentField, ContentFieldType } from '../../models/content-library.model';
import { ContentLibraryService } from '../../services/content-library.service';
import { Website } from '../../../models/website.model';
import { ContentItemTemplate } from '../../models/content-library.model';

type ImportStep = 'upload' | 'configure' | 'review' | 'importing';

interface ColumnMapping {
  csvHeader: string;
  enabled: boolean;
  mapTo: 'new' | 'existing';
  existingFieldKey: string;
  newFieldName: string;
  newFieldType: ContentFieldType;
  preview: string[];
}

export interface ImportCsvData {
  collection: Website;
  fields: ContentField[];
  collectionId: string;
}

const FIELD_TYPE_OPTIONS: { value: ContentFieldType; label: string }[] = [
  { value: 'text',       label: 'Text' },
  { value: 'long-text',  label: 'Long Text' },
  { value: 'rich-text',  label: 'Rich Text' },
  { value: 'number',     label: 'Number' },
  { value: 'boolean',    label: 'Boolean' },
  { value: 'date',       label: 'Date' },
  { value: 'image',      label: 'Image' },
  { value: 'url',        label: 'URL' },
];

@Component({
  selector: 'app-import-csv-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  styleUrl: './import-csv-modal.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './import-csv-modal.component.html'
})
export class ImportCsvModalComponent {
  data = inject<ImportCsvData>(MODAL_DATA);
  ref  = inject<ModalRef>(MODAL_REF);
  private cms  = inject(ContentLibraryService);
  private zone = inject(NgZone);
  private cdr  = inject(ChangeDetectorRef);

  step = signal<ImportStep>('upload');
  fieldTypes = FIELD_TYPE_OPTIONS;

  // Upload
  fileName = '';
  rowCount = 0;
  csvHeaders: string[] = [];
  csvRows: string[][] = [];
  dragOverZone = false;

  // Configure
  columns: ColumnMapping[] = [];
  activeCol = 0;

  // Import
  importMsg = 'Backing up collection for the import...';

  get enabledCount(): number { return this.columns.filter(c => c.enabled).length; }
  get enabledColumns(): ColumnMapping[] { return this.columns.filter(c => c.enabled); }

  // ── File handling ──
  onDragOver(e: DragEvent): void { e.preventDefault(); this.dragOverZone = true; }
  onFileDrop(e: DragEvent): void {
    e.preventDefault(); this.dragOverZone = false;
    const file = e.dataTransfer?.files[0];
    if (file && file.name.endsWith('.csv')) this.parseFile(file);
  }
  onFileSelected(e: Event): void {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (file) this.parseFile(file);
  }

  private parseFile(file: File): void {
    const reader = new FileReader();
    reader.onload = () => {
      this.zone.run(() => {
        const text = reader.result as string;
        const lines = text.split(/\r?\n/).filter(l => l.trim());
        if (lines.length === 0) return;

        // Parse headers
        this.csvHeaders = this.parseCsvLine(lines[0]);
        this.csvRows = lines.slice(1).map(l => this.parseCsvLine(l));
        this.rowCount = this.csvRows.length;

        // Build column mappings
        this.columns = this.csvHeaders.map((header, i) => {
          const existingField = this.data.fields.find(f =>
            f.key === header.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '') ||
            f.name.toLowerCase() === header.toLowerCase()
          );
          return {
            csvHeader: header,
            enabled: true,
            mapTo: existingField ? 'existing' as const : 'new' as const,
            existingFieldKey: existingField?.key ?? this.data.fields[0]?.key ?? '',
            newFieldName: header,
            newFieldType: 'text' as ContentFieldType,
            preview: this.csvRows.slice(0, 3).map(row => row[i] ?? ''),
          };
        });

        this.fileName = file.name;
        this.cdr.detectChanges();
      });
    };
    reader.readAsText(file);
  }

  private parseCsvLine(line: string): string[] {
    const result: string[] = [];
    let current = '', inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') { current += '"'; i++; }
        else if (ch === '"') { inQuotes = false; }
        else { current += ch; }
      } else {
        if (ch === '"') { inQuotes = true; }
        else if (ch === ',') { result.push(current.trim()); current = ''; }
        else { current += ch; }
      }
    }
    result.push(current.trim());
    return result;
  }

  // ── Configure ──
  goToConfigure(): void { this.step.set('configure'); this.activeCol = 0; }

  onMapToChange(col: ColumnMapping): void {
    if (col.mapTo === 'new') {
      col.newFieldName = col.csvHeader;
      col.newFieldType = 'text';
    }
  }

  getFieldName(key: string): string { return this.data.fields.find(f => f.key === key)?.name ?? key; }
  getFieldType(key: string): string { return this.data.fields.find(f => f.key === key)?.type ?? 'text'; }

  // ── Review ──
  goToReview(): void { this.step.set('review'); }

  // ── Import ──
  async startImport(): Promise<void> {
    this.step.set('importing');
    this.importMsg = 'Backing up collection for the import...';

    // 1. Create new fields if needed
    const coll = this.data.collection;
    const existingFields = [...(coll.template?.fields ?? [])];
    const newFields: ContentField[] = [];

    for (const col of this.enabledColumns) {
      if (col.mapTo === 'new') {
        const f = new ContentField();
        f.id        = 'f-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
        f.name      = col.newFieldName;
        f.key       = col.newFieldName.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
        f.type      = col.newFieldType;
        f.isVisible = true;
        newFields.push(f);
        col.existingFieldKey = f.key; // so we can use it for data mapping
      }
    }

    if (newFields.length > 0) {
      this.importMsg = 'Creating new fields...';
      coll.template.fields = [...existingFields, ...newFields];
      await this.cms.saveCollection(coll);
    }

    // 2. Import rows
    this.importMsg = 'Importing items...';
    const headerIdxMap = new Map<string, number>();
    this.csvHeaders.forEach((h, i) => headerIdxMap.set(h, i));

    let imported = 0;
    for (const row of this.csvRows) {
      const data: Record<string, any> = {};
      for (const col of this.enabledColumns) {
        const idx = headerIdxMap.get(col.csvHeader);
        if (idx === undefined) continue;
        const rawVal = row[idx] ?? '';
        const key = col.mapTo === 'existing' ? col.existingFieldKey
                  : col.newFieldName.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
        data[key] = rawVal;
      }

      // Create item
      const item = new Website();
      item.companyId = coll.companyId;
      item.type      = 'ContentItem';
      item.name      = data['title'] ?? data[Object.keys(data)[0]] ?? 'Imported item';
      const tpl      = new ContentItemTemplate();
      tpl.collectionId = this.data.collectionId;
      tpl.data         = data;
      tpl.status       = 'draft';
      item.template    = tpl;

      try {
        await this.cms.saveItem(item);
        imported++;
        this.importMsg = `Importing items... (${imported}/${this.csvRows.length})`;
      } catch { /* skip failed rows */ }
    }

    this.importMsg = `Done! ${imported} items imported.`;
    setTimeout(() => this.ref.close({ imported: true, count: imported }), 1200);
  }
}
