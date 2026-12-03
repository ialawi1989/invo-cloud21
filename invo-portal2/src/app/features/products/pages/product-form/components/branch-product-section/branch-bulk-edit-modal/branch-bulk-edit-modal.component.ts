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
import { ToggleComponent } from '@shared/components/toggle/toggle.component';
import {
  SegmentedToggleComponent,
  SegmentedToggleOption,
} from '@shared/components/segmented-toggle/segmented-toggle.component';

/** One editable field offered by the bulk editor. The caller decides which
 *  ones exist (visibility + privilege gating lives in the section). */
export interface BulkEditField {
  /** FormGroup control name the value is patched into. */
  key:   string;
  /** i18n key for the row label. */
  label: string;
  type:  'toggle' | 'number';
  /** Value the control starts on when the row is enabled. */
  value: boolean | number;
}

/** A branch the edit can target. `index` is the canonical FormArray index. */
export interface BulkEditBranch {
  index: number;
  name:  string;
}

export interface BulkEditData {
  /** Every branch, in list order — the picker lives in here now. */
  branches: BulkEditBranch[];
  /** Ticked when the modal opens (the branch the user has open). */
  preselected: number[];
  /** Source of the "copy settings from" mode — the active branch. */
  sourceIndex: number;
  sourceName:  string;
  fields: BulkEditField[];
}

export type BulkEditMode = 'fields' | 'copy';

export interface BulkEditResult {
  /** Canonical FormArray indexes to write to. Never empty. */
  targets: number[];
  mode:    BulkEditMode;
  /** Only the rows the user ticked — untouched fields stay untouched.
   *  Absent in `copy` mode, where the source branch supplies the values. */
  patch?:  Record<string, boolean | number>;
}

/**
 * Bulk edit for branches.
 *
 * Both halves of the operation live here: *which* branches to write to
 * (the checkbox list at the top) and *what* to write — either a set of
 * opt-in field values, or a straight copy of the active branch's settings.
 * The list behind the modal has no selection mode at all; the action is
 * always available and self-contained.
 *
 * Every field row is opt-in: a field with its checkbox off is not written
 * at all, so a bulk change can't silently reset something you didn't mean
 * to touch.
 */
@Component({
  selector: 'app-branch-bulk-edit-modal',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    TranslateModule,
    ModalHeaderComponent,
    ModalFooterComponent,
    ToggleComponent,
    SegmentedToggleComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './branch-bulk-edit-modal.component.html',
  styleUrl: './branch-bulk-edit-modal.component.scss',
})
export class BranchBulkEditModalComponent {
  data = inject<BulkEditData>(MODAL_DATA);
  ref  = inject<ModalRef<BulkEditResult | undefined>>(MODAL_REF);
  private translate = inject(TranslateService);

  /** With no editable fields on offer (everything hidden by field options
   *  or privileges) copying is the only thing left to do. */
  mode = signal<BulkEditMode>(this.data.fields.length ? 'fields' : 'copy');

  /** Branch indexes the edit will be written to. */
  private picked = signal<Set<number>>(new Set(this.data.preselected));
  search = signal<string>('');

  /** Control names the user opted into. */
  enabled = signal<Set<string>>(new Set());
  /** Working values, seeded from the field defs. */
  private values = signal<Record<string, boolean | number>>(
    Object.fromEntries(this.data.fields.map(f => [f.key, f.value])),
  );

  modeOptions = computed<SegmentedToggleOption<BulkEditMode>[]>(() => [
    {
      value: 'fields',
      label: 'PRODUCTS.FORM.BULK_EDIT_MODE_FIELDS',
      // `disabled` hides the segment — nothing to set means nothing to show.
      disabled: !this.data.fields.length,
    },
    {
      value: 'copy',
      // The label carries the source branch name, so it's resolved here
      // rather than through the option's own `translate` pipe.
      label: this.translate.instant('PRODUCTS.FORM.BULK_COPY_FROM', { name: this.data.sourceName }),
      translate: false,
    },
  ]);

  /** Copying onto the source branch is a no-op — it isn't offered. */
  private selectableBranches = computed<BulkEditBranch[]>(() =>
    this.mode() === 'copy'
      ? this.data.branches.filter(b => b.index !== this.data.sourceIndex)
      : this.data.branches,
  );

  visibleBranches = computed<BulkEditBranch[]>(() => {
    const term = this.search().trim().toLowerCase();
    const list = this.selectableBranches();
    return term ? list.filter(b => b.name.toLowerCase().includes(term)) : list;
  });

  /** Only branches the current mode can actually write to count as targets. */
  private effectiveTargets = computed<number[]>(() => {
    const picked = this.picked();
    return this.selectableBranches().filter(b => picked.has(b.index)).map(b => b.index);
  });

  targetCount = computed<number>(() => this.effectiveTargets().length);

  /** "Select all" applies to what's on screen — the filtered list. */
  allPicked = computed<boolean>(() => {
    const vis = this.visibleBranches();
    if (!vis.length) return false;
    const picked = this.picked();
    return vis.every(b => picked.has(b.index));
  });

  /** ngx-translate has no plural rules — one key per form. */
  applyLabelKey = computed<string>(() => {
    const one = this.targetCount() === 1;
    if (this.mode() === 'copy') {
      return one ? 'PRODUCTS.FORM.BULK_COPY_APPLY_ONE' : 'PRODUCTS.FORM.BULK_COPY_APPLY';
    }
    return one ? 'PRODUCTS.FORM.BULK_EDIT_APPLY_ONE' : 'PRODUCTS.FORM.BULK_EDIT_APPLY';
  });

  canApply = computed<boolean>(() =>
    this.targetCount() > 0 && (this.mode() === 'copy' || this.enabled().size > 0),
  );

  setMode(mode: BulkEditMode): void { this.mode.set(mode); }

  isPicked(index: number): boolean { return this.picked().has(index); }

  togglePick(index: number): void {
    this.picked.update((s) => {
      const next = new Set(s);
      if (next.has(index)) next.delete(index); else next.add(index);
      return next;
    });
  }

  toggleAll(): void {
    const vis = this.visibleBranches();
    const clear = this.allPicked();
    this.picked.update((s) => {
      const next = new Set(s);
      vis.forEach(b => clear ? next.delete(b.index) : next.add(b.index));
      return next;
    });
  }

  isOn(key: string): boolean { return this.enabled().has(key); }
  valueOf(key: string): boolean | number { return this.values()[key]; }

  toggleField(key: string): void {
    this.enabled.update((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  setValue(key: string, value: boolean | string): void {
    const field = this.data.fields.find(f => f.key === key);
    const parsed = field?.type === 'number' ? Number(value) : !!value;
    this.values.update(v => ({ ...v, [key]: parsed as boolean | number }));
    // Touching a control implies you want it applied.
    if (!this.isOn(key)) this.toggleField(key);
  }

  apply(): void {
    const targets = this.effectiveTargets();
    if (!targets.length) return;

    if (this.mode() === 'copy') {
      this.ref.close({ targets, mode: 'copy' });
      return;
    }

    const patch: Record<string, boolean | number> = {};
    for (const key of this.enabled()) {
      const value = this.values()[key];
      const field = this.data.fields.find(f => f.key === key);
      // A blank / non-numeric number field would patch NaN — skip it.
      if (field?.type === 'number' && !Number.isFinite(Number(value))) continue;
      patch[key] = value;
    }
    this.ref.close(Object.keys(patch).length ? { targets, mode: 'fields', patch } : undefined);
  }
}
