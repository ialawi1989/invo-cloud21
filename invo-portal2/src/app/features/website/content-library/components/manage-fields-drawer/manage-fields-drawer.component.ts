import { DragIconComponent } from '@shared/components/drag-icon/drag-icon.component';
import { Component, inject, OnInit, OnDestroy, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { MODAL_DATA, MODAL_REF } from '../../../../../shared/modal/utils/modal.tokens';
import { ModalRef } from '../../../../../shared/modal/services/modal.service';
import { ContentField } from '../../models/content-library.model';
import { ContentLibraryService } from '../../services/content-library.service';
import { Website } from '../../../models/website.model';

export interface ManageFieldsDrawerData {
  collection: Website;
}

@Component({
  selector: 'app-manage-fields-drawer',
  standalone: true,
  imports: [DragIconComponent, CommonModule, FormsModule],
  styleUrl: './manage-fields-drawer.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './manage-fields-drawer.component.html'
})
export class ManageFieldsDrawerComponent implements OnInit, OnDestroy {
  data   = inject<ManageFieldsDrawerData>(MODAL_DATA);
  ref    = inject<ModalRef>(MODAL_REF);
  private cms       = inject(ContentLibraryService);
  private sanitizer = inject(DomSanitizer);

  fields  = signal<ContentField[]>([]);
  ctxIdx  = signal(-1);
  saving  = signal(false);
  dirty   = signal(false);

  dragIdx: number | null = null;
  dragOver: number | null = null;
  private _explicitClose = false;

  ngOnInit(): void {
    this.fields.set([...(this.data.collection.template?.fields ?? [])]);
  }

  ngOnDestroy(): void {
    // Fires when backdrop/X closes the drawer — set result so afterClosed resolves with updated fields
    if (!this._explicitClose) {
      this.ref.setResult({ saved: true, fields: this.fields() });
    }
  }

  // ── Visibility ──────────────────────────────────────────────────────────
  toggleVis(i: number, e: Event): void {
    const checked = (e.target as HTMLInputElement).checked;
    this.fields.update(fs => fs.map((f, idx) => { if (idx !== i) return f; const nf = Object.assign(new ContentField(), f); nf.isVisible = checked; return nf; }));
    this.dirty.set(true);
    this.apply();
  }

  // ── Context menu ────────────────────────────────────────────────────────
  toggleCtx(i: number, e: Event): void {
    e.stopPropagation();
    this.ctxIdx.set(this.ctxIdx() === i ? -1 : i);
  }

  editField(i: number): void {
    this._explicitClose = true;
    this.ctxIdx.set(-1);
    this.ref.close({ action: 'edit', field: this.fields()[i] });
  }

  makePrimary(i: number): void {
    this.fields.update(fs => fs.map((f, idx) => { const nf = Object.assign(new ContentField(), f); nf.id = idx === i ? 'sys-title' : (f.id === 'sys-title' ? 'f-' + f.key : f.id); return nf; }));
    this.ctxIdx.set(-1);
    this.dirty.set(true);
    this.apply();
  }

  duplicate(i: number, withContent = false): void {
    const orig = this.fields()[i];
    const dup = Object.assign(new ContentField(), orig); dup.id = 'f-' + Date.now(); dup.name = orig.name + ' (copy)'; dup.key = orig.key + '_copy'; dup.isSystem = false;
    this.fields.update(fs => { const a = [...fs]; a.splice(i + 1, 0, dup); return a; });
    this.ctxIdx.set(-1);
    this.dirty.set(true);
    this.apply();
  }

  deleteField(i: number): void {
    if (!confirm('Delete this field?')) return;
    this.fields.update(fs => fs.filter((_, idx) => idx !== i));
    this.ctxIdx.set(-1);
    this.dirty.set(true);
    this.apply();
  }

  // ── Drag reorder ────────────────────────────────────────────────────────
  onDragStart(i: number, e: DragEvent): void {
    this.dragIdx = i;
    e.dataTransfer!.effectAllowed = 'move';
  }
  onDragOver(e: DragEvent, i: number): void {
    e.preventDefault();
    this.dragOver = i;
  }
  onDrop(targetIdx: number): void {
    if (this.dragIdx === null || this.dragIdx === targetIdx) return;
    this.fields.update(fs => {
      const arr = [...fs];
      const [removed] = arr.splice(this.dragIdx!, 1);
      arr.splice(targetIdx, 0, removed);
      return arr;
    });
    this.dragIdx = null;
    this.dragOver = null;
    this.dirty.set(true);
    this.apply();
  }
  onDragEnd(): void { this.dragIdx = null; this.dragOver = null; }

  // ── Add Field → close drawer, open manage fields modal ─────────────────
  openAddField(): void {
    this._explicitClose = true;
    this.ref.close({ action: 'addField', saved: true, fields: this.fields() });
  }

  // ── Apply & persist ─────────────────────────────────────────────────────
  async apply(): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    try {
      const coll = this.data.collection;
      coll.template.fields = this.fields();
      await this.cms.saveCollection(coll);
      this.dirty.set(false);
    } catch {}
    finally { this.saving.set(false); }
  }

  fieldIcon(type: string): SafeHtml {
    const map: Record<string, string> = {
      text:             '<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>',
      'long-text':      '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="15" y2="18"/>',
      'rich-text':      '<path d="M4 6h16M4 10h12M4 14h8M4 18h10"/>',
      'rich-content':   '<rect x="3" y="4" width="18" height="16" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="7" y1="14" x2="15" y2="14"/>',
      number:           '<line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/>',
      boolean:          '<rect x="1" y="5" width="22" height="14" rx="7"/><circle cx="16" cy="12" r="3"/>',
      date:             '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
      datetime:         '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><circle cx="16" cy="16" r="3"/><line x1="16" y1="14" x2="16" y2="16"/>',
      time:             '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
      image:            '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
      'media-gallery':  '<rect x="3" y="3" width="18" height="14" rx="2"/><circle cx="8" cy="9" r="1"/><polyline points="19 13 15 9 8 16"/><path d="M7 21h14"/>',
      video:            '<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/>',
      audio:            '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
      document:         '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
      'multi-document': '<path d="M16 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M16 4v4h4"/><path d="M4 8v12a2 2 0 0 0 2 2h10"/>',
      url:              '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
      email:            '<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>',
      tags:             '<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/>',
      color:            '<path d="M12 2C7 8 5 12 5 15a7 7 0 0 0 14 0c0-3-2-7-7-13z"/>',
      choice:           '<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
      'multi-choice':   '<polyline points="9 11 12 14 22 4"/><polyline points="9 17 12 20 22 10"/>',
      reference:        '<rect x="3" y="4" width="7" height="16" rx="1"/><rect x="14" y="4" width="7" height="16" rx="1"/><line x1="10" y1="12" x2="14" y2="12"/>',
      'multi-reference':'<rect x="2" y="5" width="6" height="14" rx="1"/><rect x="9" y="5" width="6" height="14" rx="1"/><rect x="16" y="5" width="6" height="14" rx="1"/>',
      address:          '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
    };
    return this.sanitizer.bypassSecurityTrustHtml(map[type] ?? map['text']);
  }
}
