import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';

import {
  BranchIoBucket,
  BranchIoKind,
  ExportFormat,
  ExportScope,
  columnsFor,
} from './utils/branch-io.config';

export interface BranchExportData {
  kind: BranchIoKind;
  /** Buckets per scope, prepared by the caller (canonical indexes kept). */
  buckets: Record<ExportScope, BranchIoBucket[]>;
  /** Name of the branch behind the `branch` scope. */
  activeBranchName: string;
}

export interface BranchExportResult {
  scope:   ExportScope;
  format:  ExportFormat;
  columns: string[];
}

/**
 * Export side of the branch import/export pair. Picks a scope (this
 * branch / all branches), a format and the columns, then
 * hands the choice back — the section component owns the actual write so
 * the modal stays free of FormArray knowledge.
 */
@Component({
  selector: 'app-branch-export-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './branch-export-modal.component.html',
  styleUrl: './branch-export-modal.component.scss',
})
export class BranchExportModalComponent {
  data = inject<BranchExportData>(MODAL_DATA);
  ref  = inject<ModalRef<BranchExportResult | undefined>>(MODAL_REF);
  private translate = inject(TranslateService);

  readonly kind = this.data.kind;
  readonly allColumns = columnsFor(this.kind);
  /** Always-on columns — the key that identifies the row. */
  readonly required = this.kind === 'serials' ? ['serial'] : ['batch', 'onHand'];

  scope   = signal<ExportScope>('branch');
  format  = signal<ExportFormat>('csv');
  picked  = signal<Set<string>>(new Set(this.allColumns.map(c => c.key)));

  title = computed(() =>
    this.translate.instant(
      this.kind === 'serials'
        ? 'PRODUCTS.FORM.IO_EXPORT_SERIALS'
        : 'PRODUCTS.FORM.IO_EXPORT_BATCHES',
    ),
  );

  scopeOptions = computed(() => {
    const b = this.data.buckets;
    return [
      {
        value: 'branch' as ExportScope,
        label: this.translate.instant('PRODUCTS.FORM.IO_SCOPE_BRANCH', { name: this.data.activeBranchName }),
        count: countRows(b.branch), disabled: false,
      },
      {
        value: 'all' as ExportScope,
        label: this.translate.instant('PRODUCTS.FORM.IO_SCOPE_ALL'),
        count: countRows(b.all), disabled: false,
      },
    ];
  });

  rowCount    = computed(() => countRows(this.data.buckets[this.scope()]));
  branchCount = computed(() => this.data.buckets[this.scope()].length);

  isOn(key: string): boolean {
    return this.required.includes(key) || this.picked().has(key);
  }

  toggle(key: string): void {
    if (this.required.includes(key)) return;
    this.picked.update((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  confirm(): void {
    // Keep schema order so the file always reads the same way.
    const columns = this.allColumns.map(c => c.key).filter(k => this.isOn(k));
    this.ref.close({ scope: this.scope(), format: this.format(), columns });
  }
}

function countRows(buckets: BranchIoBucket[]): number {
  return buckets.reduce((n, b) => n + b.rows.length, 0);
}
