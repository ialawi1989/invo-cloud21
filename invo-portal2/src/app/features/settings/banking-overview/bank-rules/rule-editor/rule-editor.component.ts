import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { MynumberPipe } from '@core/pipes/mynumber.pipe';
import { SearchDropdownComponent } from '@shared/components/dropdown/search-dropdown.component';
import { SegmentedToggleComponent, SegmentedToggleOption } from '@shared/components/segmented-toggle/segmented-toggle.component';

import type { AccountOption, TaxOption } from '../../create-entry/models/create-entry.types';
import { BankRule, LIMITS, RuleEntryType, RuleIssue, RuleMode, RuleSide } from '../models/bank-rules.types';
import { parseWords } from '../utils/bank-rules.words';
import { FormField, RuleFormModel, checkForm, emptyForm, fieldOf, formFromRule, issueKey } from '../utils/rule-form';
import { RuleLinesSnapshot } from '../utils/rule-lines';
import { PreviewState, runPreview } from '../utils/rule-preview';

const KEY = 'BANKING_OVERVIEW.BANK_RULES.';

/** How long typing must pause before the preview of the draft starts. */
export const PREVIEW_DELAY_MS = 250;

/**
 * The form of ONE rule (a new one or an edit). It validates with the 3A validator as the user types, previews the draft against the
 * current statement (in slices), and hands the validated input to its parent on Save. It saves nothing itself and creates nothing.
 */
@Component({
  selector: 'app-rule-editor',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, MynumberPipe, SearchDropdownComponent, SegmentedToggleComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './rule-editor.component.html',
  styleUrl: './rule-editor.component.scss',
})
export class RuleEditorComponent {
  /** The rule being edited; null for a new one. */
  readonly rule = input<BankRule | null>(null);
  readonly dp = input.required<number>();
  readonly expenseAccounts = input<AccountOption[]>([]);
  readonly journalAccounts = input<AccountOption[]>([]);
  readonly taxes = input<TaxOption[]>([]);
  readonly lines = input.required<RuleLinesSnapshot>();
  /** The statement's lines changed and `lines` is not yet the new set: the preview must not show its old counts. */
  readonly linesStale = input<boolean>(false);
  /** Problems the store reported for the last save (shown next to the fields). */
  readonly serverIssues = input<RuleIssue[]>([]);
  readonly busy = input<boolean>(false);

  readonly save = output<Record<string, unknown>>();
  readonly cancel = output<void>();

  private destroyRef = inject(DestroyRef);

  constructor() {
    withTranslations('settings/banking-overview');
    effect(() => {
      const r = this.rule();
      untracked(() => this.load(r));
    });
    effect(() => {
      const rule = this.check().rule;
      const lines = this.lines();
      untracked(() => this.schedulePreview(rule, lines));
    });
    this.destroyRef.onDestroy(() => { this.token++; if (this.timer) clearTimeout(this.timer); });
  }

  // ─── Form state ───────────────────────────────────────────────────────
  readonly name = signal('');
  readonly mode = signal<RuleMode>('contains');
  readonly text = signal('');
  /** Phase 4B: the reference condition. */
  readonly refMode = signal<RuleMode>('contains');
  readonly refText = signal('');
  readonly side = signal<RuleSide>('any');
  readonly minText = signal('');
  readonly maxText = signal('');
  readonly type = signal<RuleEntryType>('expense');
  readonly offset = signal<AccountOption | null>(null);
  readonly description = signal('');
  readonly vat = signal<TaxOption | null>(null);
  private enabled = true;

  /** The user changed something (errors are shown from then on) / pressed Save. */
  readonly dirty = signal(false);
  readonly submitted = signal(false);

  readonly modeOptions: SegmentedToggleOption<RuleMode>[] = [
    { value: 'contains', label: KEY + 'FORM.MODE_CONTAINS' },
    { value: 'pattern', label: KEY + 'FORM.MODE_PATTERN' },
  ];
  readonly sideOptions: SegmentedToggleOption<RuleSide>[] = [
    { value: 'any', label: KEY + 'SIDE.ANY' },
    { value: 'statement-debit', label: KEY + 'SIDE.DEBIT' },
    { value: 'statement-credit', label: KEY + 'SIDE.CREDIT' },
  ];
  readonly typeOptions: SegmentedToggleOption<RuleEntryType>[] = [
    { value: 'expense', label: KEY + 'TYPE.EXPENSE' },
    { value: 'journal', label: KEY + 'TYPE.JOURNAL' },
  ];

  /** The name field stops a little past the 80 characters the validator allows, so the validator can say it is too long. */
  nameMaxLength(): number { return LIMITS.NAME + 20; }

  readonly form = computed<RuleFormModel>(() => ({
    name: this.name(), mode: this.mode(), text: this.text(), refMode: this.refMode(), refText: this.refText(), side: this.side(), minText: this.minText(), maxText: this.maxText(),
    type: this.type(), offset: this.offset(), description: this.description(), vat: this.vat(), enabled: this.enabled,
  }));

  readonly check = computed(() => checkForm(this.form(), this.dp()));

  /** The limit on words in one 'contains' condition (read inside the template through this method, never held in a field). */
  maxWords(): number { return LIMITS.MAX_WORDS; }
  /** How many distinct words each 'contains' text holds right now (what the 5-word limit counts). */
  readonly descWords = computed(() => parseWords(this.text()).length);
  readonly refWords = computed(() => parseWords(this.refText()).length);

  /** Errors to show: the validator's (once the user has touched the form) and the store's. */
  readonly shown = computed<RuleIssue[]>(() => [...(this.dirty() || this.submitted() ? this.check().errors : []), ...this.serverIssues()]);
  errorKeys(field: FormField): string[] {
    return [...new Set(this.shown().filter(i => fieldOf(i) === field).map(i => issueKey(i.code)))];
  }

  readonly accountList = computed(() => (this.type() === 'expense' ? this.expenseAccounts() : this.journalAccounts()));
  readonly accountLabel = (a: AccountOption): string => (a.code ? `${a.code} - ${a.name}` : a.name);
  readonly sameAccount = (a: AccountOption, b: AccountOption): boolean => a?.id === b?.id;
  readonly taxLabel = (t: TaxOption): string => t.name;
  readonly sameTax = (a: TaxOption, b: TaxOption): boolean => a?.id === b?.id;
  readonly isNew = computed(() => this.rule() === null);

  private load(r: BankRule | null): void {
    const f = r ? formFromRule(r, this.dp(), [...this.expenseAccounts(), ...this.journalAccounts()], this.taxes()) : emptyForm();
    this.name.set(f.name); this.mode.set(f.mode); this.text.set(f.text); this.refMode.set(f.refMode); this.refText.set(f.refText); this.side.set(f.side);
    this.minText.set(f.minText); this.maxText.set(f.maxText); this.type.set(f.type); this.offset.set(f.offset);
    this.description.set(f.description); this.vat.set(f.vat); this.enabled = f.enabled;
    this.dirty.set(false); this.submitted.set(false);
  }

  touch<T>(sig: { set(v: T): void }, value: T): void {
    sig.set(value);
    this.dirty.set(true);
  }

  /** A new entry type clears what only fitted the old one (the account lists differ and VAT is for expenses). */
  setType(t: RuleEntryType): void {
    if (t === this.type()) return;
    this.type.set(t);
    this.offset.set(null);
    if (t === 'journal') this.vat.set(null);
    this.dirty.set(true);
  }

  setOffset(v: AccountOption | AccountOption[] | null): void {
    this.offset.set(Array.isArray(v) ? v[0] ?? null : v);
    this.dirty.set(true);
  }

  setVat(v: TaxOption | TaxOption[] | null): void {
    this.vat.set(Array.isArray(v) ? v[0] ?? null : v);
    this.dirty.set(true);
  }

  submit(): void {
    this.submitted.set(true);
    const c = this.check();
    if (!c.rule || this.busy()) return;
    this.save.emit(c.input);
  }

  // ─── Live preview of the draft ────────────────────────────────────────
  readonly preview = signal<PreviewState | null>(null);
  readonly previewing = signal(false);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private token = 0;

  private schedulePreview(rule: BankRule | null, lines: RuleLinesSnapshot): void {
    this.token++;
    if (this.timer) clearTimeout(this.timer);
    this.preview.set(null);
    this.previewing.set(false);
    if (!rule || !lines.subjects.length) return;
    const mine = this.token;
    this.previewing.set(true);
    this.timer = setTimeout(() => {
      void runPreview([rule], lines, {
        onProgress: p => { if (mine === this.token) this.preview.set(p); },
        cancelled: () => mine !== this.token,
      }).then(final => {
        if (mine !== this.token) return;
        this.preview.set(final);
        this.previewing.set(false);
      });
    }, PREVIEW_DELAY_MS);
  }

  /** The preview of the draft rule has nothing to compare when no statement lines are loaded. */
  readonly hasLines = computed(() => this.lines().subjects.length > 0);
}
