import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { SearchDropdownComponent } from '@shared/components/dropdown/search-dropdown.component';
import { SegmentedToggleComponent, SegmentedToggleOption } from '@shared/components/segmented-toggle/segmented-toggle.component';

import { ParsedCsv } from '../pages/file-reconciliation/utils/file-reconciliation-csv';
import { REFERENCE_PRESETS, PickRule } from '../pages/file-reconciliation/utils/reference-extraction';
import {
  DEFAULT_CONFIG, DEFAULT_KEYWORDS, EXTRACTED_COLUMN, ExtractConfig, ExtractMode, applyExtraction, guessTextColumn, planExtraction, previewRows,
} from '../pages/file-reconciliation/utils/reference-extraction-plan';

/** What the panel hands to the screen after "Apply": the file copy with the new column, and which column is the reference. */
export interface ExtractionApplied { file: ParsedCsv; referenceCol: string }
/** What it hands back on "Restore": the file and reference column exactly as they were before the first Apply. */
export interface ExtractionRestored { file: ParsedCsv; referenceCol: string | null }

interface Option { id: string | null; label: string }

/**
 * "Extract reference from description": for statements whose Reference column is empty and whose reference sits inside the free
 * text. Four modes (bank profile, after a keyword, custom pattern, opt-in guess), a preview of the first lines with the hit rate, and
 * Apply / Restore. Applying never changes the original cells: it adds a column "Reference (extracted)" to a copy and the screen
 * points its reference mapping at it. Session only: nothing is stored.
 */
@Component({
  selector: 'app-extract-reference-panel',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, SearchDropdownComponent, SegmentedToggleComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './extract-reference-panel.component.html',
  styleUrl: './extract-reference-panel.component.scss',
})
export class ExtractReferencePanelComponent {
  /** The file as the screen holds it now (the original, or the copy this panel produced). */
  file = input<ParsedCsv | null>(null);
  /** The screen's current reference column. */
  referenceCol = input<string | null>(null);
  /** Set to true to open the panel (for example from the "reference column is empty" warning). */
  open = input<boolean>(false);

  extracted = output<ExtractionApplied>();
  restored = output<ExtractionRestored>();

  expanded = signal<boolean>(false);

  // ─── The choices (session only) ───────────────────────────────────────
  mode = signal<ExtractMode>('preset');
  presetId = signal<string>('');
  keyword = signal<string>(DEFAULT_KEYWORDS);
  pattern = signal<string>('');
  pick = signal<PickRule>('first');
  override = signal<boolean>(false);
  source = signal<string | null>(null);

  /** The file and reference column before the first Apply; every Apply starts from here, so applying twice is the same as once. */
  private original = signal<{ file: ParsedCsv; refCol: string | null } | null>(null);
  private produced: ParsedCsv | null = null;

  readonly applied = computed(() => !!this.original());
  private base = computed(() => this.original()?.file ?? this.file());
  private baseRefCol = computed(() => (this.original() ? this.original()!.refCol : this.referenceCol()));

  readonly modeOptions: SegmentedToggleOption<ExtractMode>[] = [
    { value: 'preset', label: 'BANKING_OVERVIEW.EXTRACT_REFERENCE.MODE_PRESET' },
    { value: 'keyword', label: 'BANKING_OVERVIEW.EXTRACT_REFERENCE.MODE_KEYWORD' },
    { value: 'regex', label: 'BANKING_OVERVIEW.EXTRACT_REFERENCE.MODE_REGEX' },
    { value: 'heuristic', label: 'BANKING_OVERVIEW.EXTRACT_REFERENCE.MODE_HEURISTIC' },
  ];
  readonly pickOptions: SegmentedToggleOption<PickRule>[] = [
    { value: 'first', label: 'BANKING_OVERVIEW.EXTRACT_REFERENCE.PICK_FIRST' },
    { value: 'last', label: 'BANKING_OVERVIEW.EXTRACT_REFERENCE.PICK_LAST' },
    { value: 'longest', label: 'BANKING_OVERVIEW.EXTRACT_REFERENCE.PICK_LONGEST' },
  ];

  readonly sourceItems = computed<Option[]>(() => [{ id: null, label: '—' }, ...(this.base()?.headers ?? []).map(h => ({ id: h, label: h }))]);
  readonly presetItems: Option[] = [{ id: '', label: '—' }, ...REFERENCE_PRESETS.map(p => ({ id: p.id, label: p.label }))];
  readonly sourceValue = computed(() => this.sourceItems().find(o => o.id === this.source()) ?? this.sourceItems()[0]);
  readonly presetValue = computed(() => this.presetItems.find(o => o.id === this.presetId()) ?? this.presetItems[0]);

  readonly config = computed<ExtractConfig>(() => ({
    ...DEFAULT_CONFIG,
    mode: this.mode(), presetId: this.presetId(), keyword: this.keyword(), pattern: this.pattern(), pick: this.pick(),
    override: this.override(), source: this.source(), accountNumber: this.base()?.account ?? null,
  }));
  readonly plan = computed(() => {
    const f = this.base();
    return f ? planExtraction(f, this.baseRefCol(), this.config()) : null;
  });
  readonly preview = computed(() => (this.plan() ? previewRows(this.plan()!) : []));
  readonly canApply = computed(() => !!this.plan() && !this.plan()!.patternError && this.plan()!.filled > 0);
  readonly extractedColumn = EXTRACTED_COLUMN;

  constructor() {
    withTranslations('settings/banking-overview');

    effect(() => { if (this.open()) this.expanded.set(true); });

    // A different file was loaded (not the copy this panel made): forget the old original and pick the text column again.
    effect(() => {
      const f = this.file();
      untracked(() => {
        if (f !== this.produced && f !== this.original()?.file) {
          this.original.set(null);
          this.produced = null;
          this.source.set(f ? guessTextColumn(f.headers) : null);
        }
      });
    });
  }

  sameOption = (a: Option, b: Option) => a?.id === b?.id;
  sourceLabel = (o: Option) => o.label;

  onSource(o: Option | null): void { this.source.set(o?.id ?? null); }
  onPreset(o: Option | null): void { this.presetId.set(o?.id ?? ''); }

  apply(): void {
    const f = this.base();
    const plan = this.plan();
    if (!f || !plan || !this.canApply()) return;
    if (!this.original()) this.original.set({ file: this.file()!, refCol: this.referenceCol() });
    const out = applyExtraction(f, plan);
    this.produced = out;
    this.extracted.emit({ file: out, referenceCol: EXTRACTED_COLUMN });
  }

  restore(): void {
    const o = this.original();
    if (!o) return;
    this.original.set(null);
    this.produced = null;
    this.restored.emit({ file: o.file, referenceCol: o.refCol });
  }
}
