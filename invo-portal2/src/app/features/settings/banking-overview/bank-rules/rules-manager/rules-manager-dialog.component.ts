import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { MynumberPipe } from '@core/pipes/mynumber.pipe';
import { SearchDropdownComponent } from '@shared/components/dropdown/search-dropdown.component';
import { SegmentedToggleComponent, SegmentedToggleOption } from '@shared/components/segmented-toggle/segmented-toggle.component';
import { TooltipDirective } from '@shared/directives/tooltip.directive';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';

import { CreateEntryService } from '../../create-entry/services/create-entry.service';
import type { AccountOption, TaxOption } from '../../create-entry/models/create-entry.types';
import { downloadBlob } from '../../match-overlay/match-export/match-export.component';
import { fromMinor } from '../../match-overlay/utils/match-overlay.money';
import { ImportMode, ImportReport, applyImport, exportRules, parseImport } from '../utils/bank-rules.io';
import { StoreResult } from '../utils/bank-rules.store';
import type { RulesStore } from '../models/rules-store.types';
import { RulesServerStatusComponent } from '../rules-server-status/rules-server-status.component';
import { ServerRulesStore } from '../utils/server-rules-store';
import { BankRule, LIMITS, RuleIssue } from '../models/bank-rules.types';
import { RuleEditorComponent } from '../rule-editor/rule-editor.component';
import { inputFromRule, issueKey, listFor, newRuleId, rulesFileName, suggestAccount } from '../utils/rule-form';
import { ShownCondition, conditionsOf } from '../utils/rule-conditions';
import { RuleLinesSnapshot, sameSnapshot } from '../utils/rule-lines';
import { PreviewState, runPreview } from '../utils/rule-preview';

const KEY = 'BANKING_OVERVIEW.BANK_RULES.';

/** How long the statement's lines must stay unchanged before the preview runs again. */
export const LINES_DEBOUNCE_MS = 300;

/** What the host hands over: the rules store (the host owns it), the statement's lines (read when the dialog opens) and the company's decimals. */
export interface RulesManagerData {
  store: RulesStore;
  lines: () => RuleLinesSnapshot;
  accountName?: string;
  dp: number;
}

export interface Notice { tone: 'info' | 'warn'; key: string; params?: Record<string, unknown> }

/** Reads a File as text (jsdom and old browsers lack File.text). */
export function readFileText(file: Blob): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result ?? ''));
    fr.onerror = () => reject(fr.error);
    fr.readAsText(file);
  });
}

/**
 * The manager of the saved rules: the list in priority order (enable, edit, delete with a confirm, move), a preview against the current
 * statement, the editor, export and import (with a report and an explicit confirm) and the re-linking of accounts that are no longer in
 * the chart. It only edits the rules in the store: a rule never creates anything.
 */
@Component({
  selector: 'app-rules-manager-dialog',
  standalone: true,
  imports: [
    CommonModule, TranslateModule, MycurrencyPipe, MynumberPipe, SearchDropdownComponent, SegmentedToggleComponent, TooltipDirective,
    ModalHeaderComponent, ModalFooterComponent, RuleEditorComponent, RulesServerStatusComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './rules-manager-dialog.component.html',
  styleUrl: './rules-manager-dialog.component.scss',
})
export class RulesManagerDialogComponent {
  readonly data = inject<RulesManagerData>(MODAL_DATA);
  readonly ref = inject<ModalRef<void>>(MODAL_REF);
  private service = inject(CreateEntryService);
  private destroyRef = inject(DestroyRef);

  readonly store = this.data.store;
  readonly dp = this.data.dp;
  /** The statement's lines the previews are computed from. */
  readonly snapshot = signal<RuleLinesSnapshot>(this.data.lines());
  /** The host's lines as they are NOW (the host's function reads signals, so this follows them). */
  private readonly liveLines = computed(() => this.data.lines(), { equal: sameSnapshot });
  /** The lines changed and the previews have not been restarted yet: their counts are old and must not be shown. */
  readonly stale = signal(false);
  private linesTimer: ReturnType<typeof setTimeout> | null = null;

  readonly view = signal<'list' | 'edit' | 'import'>('list');
  /** The rule being edited (null with view 'edit' = a new rule). */
  readonly editingId = signal<string | null>(null);
  /** Server rules: the rule as it was when the editor opened, so a reload after a conflict does not throw the typed draft away. */
  private readonly frozen = signal<BankRule | null>(null);
  readonly editing = computed(() => this.server ? this.frozen() : this.store.rules().find(r => r.id === this.editingId()) ?? null);
  readonly serverIssues = signal<RuleIssue[]>([]);
  readonly notice = signal<Notice | null>(null);
  readonly confirmDeleteId = signal<string | null>(null);

  /** The same store when the rules live on the server, else null. */
  readonly server: ServerRulesStore | null = this.data.store instanceof ServerRulesStore ? this.data.store : null;
  readonly readOnly = computed(() => !!this.server?.readOnly());

  readonly rows = computed(() => this.store.rules().map((rule, index) => ({ rule, index })));
  readonly atLimit = computed(() => this.store.rules().length >= LIMITS.MAX_RULES);

  constructor() {
    withTranslations('settings/banking-overview');
    void this.loadAccounts();
    effect(() => {
      const rules = this.store.rules();
      const lines = this.snapshot();
      untracked(() => this.startListPreview(rules, lines));
    });
    effect(() => {
      const next = this.liveLines();
      untracked(() => this.onLines(next));
    });
    // Another tab changed the rules: the store reloads and says so.
    const onStorage = (e: StorageEvent) => {
      if (this.store.handleStorageEvent(e)) this.setNotice('warn', 'NOTICE.OTHER_TAB');
    };
    window.addEventListener('storage', onStorage);
    this.destroyRef.onDestroy(() => { window.removeEventListener('storage', onStorage); this.previewToken++; this.clearLinesTimer(); });
  }

  /** Waits for the lines to settle, then hands the previews the new ones. Lines that went back to what was previewed need nothing. */
  private onLines(next: RuleLinesSnapshot): void {
    this.clearLinesTimer();
    if (sameSnapshot(next, this.snapshot())) { this.stale.set(false); return; }
    this.stale.set(true);
    this.linesTimer = setTimeout(() => {
      this.linesTimer = null;
      this.previewToken++;                 // an older run must not write after this
      this.listPreview.set(null);
      this.snapshot.set(this.liveLines());
      this.stale.set(false);
    }, LINES_DEBOUNCE_MS);
  }

  private clearLinesTimer(): void {
    if (this.linesTimer) clearTimeout(this.linesTimer);
    this.linesTimer = null;
  }

  // ─── Accounts and taxes: the lists the Create entry dialog uses ───────
  readonly expenseAccounts = signal<AccountOption[]>([]);
  readonly journalAccounts = signal<AccountOption[]>([]);
  readonly taxes = signal<TaxOption[]>([]);
  readonly accountsLoaded = signal(false);
  readonly lookupFailed = signal(false);
  private taxesRequested = false;

  private async loadAccounts(): Promise<void> {
    try {
      const [expense, journal] = await Promise.all([this.service.getAccounts('expense'), this.service.getAccounts('journal')]);
      this.expenseAccounts.set(expense);
      this.journalAccounts.set(journal);
      this.accountsLoaded.set(true);
    } catch {
      this.lookupFailed.set(true);
    }
  }

  private loadTaxes(): void {
    if (this.taxesRequested) return;
    this.taxesRequested = true;
    void this.service.getTaxes().then(t => this.taxes.set(t)).catch(() => this.taxes.set([]));
  }

  /** The rule's account is not in this company's chart (only judged once the lists are loaded). */
  accountMissing(rule: BankRule): boolean {
    if (!this.accountsLoaded()) return false;
    return !listFor(rule.action.type, this.expenseAccounts(), this.journalAccounts()).some(a => a.id === rule.action.offsetAccount.id);
  }

  // ─── Preview of the whole list (sliced) ───────────────────────────────
  readonly listPreview = signal<PreviewState | null>(null);
  private previewToken = 0;

  private startListPreview(rules: readonly BankRule[], lines: RuleLinesSnapshot): void {
    const mine = ++this.previewToken;
    this.listPreview.set(null);
    if (!rules.length || !lines.subjects.length) return;
    void runPreview(rules, lines, {
      onProgress: p => { if (mine === this.previewToken) this.listPreview.set(p); },
      cancelled: () => mine !== this.previewToken,
    }).then(final => { if (mine === this.previewToken) this.listPreview.set(final); });
  }

  /** The preview facts of the rule at `index` (null until the first slice is done). */
  facts(index: number) {
    const p = this.listPreview();
    if (this.stale()) return null;
    if (!p || index >= p.matches.length) return null;
    return {
      matches: p.matches[index], wins: p.wins[index], notInBooks: p.winsNotInBooks[index], alsoLater: p.alsoLater[index],
      samples: p.samples[index], skipped: p.skipped.includes(index), invalid: p.invalid.includes(index),
      /** Matches lines but an earlier rule takes every one of them. */
      shadowed: p.matches[index] > 0 && p.wins[index] === 0,
      /** Complete counts only: the preview finished and the rule was not paused. */
      complete: p.done && !p.skipped.includes(index),
    };
  }

  major(minor: number): number { return fromMinor(minor, this.dp); }

  /** The conditions of a rule as the list shows them (description, then reference). */
  conditions(rule: BankRule): ShownCondition[] { return conditionsOf(rule); }

  // ─── Notices ─────────────────────────────────────────────────────────
  private setNotice(tone: Notice['tone'], key: string, params?: Record<string, unknown>): void {
    this.notice.set({ tone, key: KEY + key, params });
  }

  /** Turns a store answer into the right message. Returns true when the change was applied (even if the browser could not save it). */
  private handle(res: StoreResult): boolean {
    if (res.ok) return true;
    if (res.reason === 'CONFLICT' && this.server) { this.setNotice('warn', 'NOTICE.CONFLICT_SERVER'); return false; }   // someone else, not another tab
    switch (res.reason) {
      case 'NOT_SAVED': this.setNotice('warn', 'NOTICE.NOT_SAVED'); return true;
      case 'CONFLICT': this.setNotice('warn', 'NOTICE.CONFLICT'); return false;
      case 'SCOPE_CHANGED': this.setNotice('warn', 'NOTICE.SCOPE_CHANGED'); return false;
      case 'CAP': this.setNotice('warn', 'NOTICE.CAP'); return false;
      case 'UNSUPPORTED_VERSION': this.setNotice('warn', 'NOTICE.UNSUPPORTED'); return false;
      case 'INERT': this.setNotice('warn', 'NOTICE.INERT'); return false;
      case 'NOT_FOUND': this.setNotice('warn', 'NOTICE.NOT_FOUND'); return false;
      case 'READ_ONLY': this.setNotice('warn', 'NOTICE.READ_ONLY'); return false;
      case 'REFUSED': this.setNotice('warn', 'NOTICE.SERVER_REFUSED'); return false;
      case 'SERVER_INVALID': this.setNotice('warn', 'NOTICE.SERVER_INVALID'); return false;
      case 'UNREACHABLE': this.setNotice('warn', 'NOTICE.SERVER_UNREACHABLE'); return false;
      case 'UNKNOWN': this.setNotice('warn', 'NOTICE.SERVER_UNKNOWN'); return false;
      default: return false;
    }
  }

  /** Runs `then` with the answer of a write: at once for the browser store, when it arrives for the server store. */
  private when(res: StoreResult | Promise<StoreResult>, then: (r: StoreResult) => void): void {
    if (res instanceof Promise) void res.then(then);
    else then(res);
  }

  // ─── List actions ────────────────────────────────────────────────────
  toggle(rule: BankRule): void { this.when(this.store.setEnabled(rule.id, !rule.enabled), r => this.handle(r)); }
  move(rule: BankRule, delta: -1 | 1): void { this.when(this.store.move(rule.id, delta), r => this.handle(r)); }

  askDelete(rule: BankRule): void { this.confirmDeleteId.set(rule.id); }
  cancelDelete(): void { this.confirmDeleteId.set(null); }
  confirmDelete(rule: BankRule): void {
    this.confirmDeleteId.set(null);
    this.when(this.store.remove(rule.id), r => this.handle(r));
  }

  // ─── Add / edit ──────────────────────────────────────────────────────
  openEditor(rule: BankRule | null): void {
    if (!rule && this.atLimit()) { this.setNotice('warn', 'NOTICE.CAP'); return; }
    this.notice.set(null);
    this.serverIssues.set([]);
    this.editingId.set(rule?.id ?? null);
    this.frozen.set(rule);
    this.loadTaxes();
    this.view.set('edit');
  }

  closeEditor(): void {
    this.view.set('list');
    this.editingId.set(null);
    this.serverIssues.set([]);
  }

  onSave(input: Record<string, unknown>): void {
    const id = this.editingId();
    this.when(id ? this.store.update(id, input) : this.store.add(input), res => {
      if (!res.ok && res.reason === 'INVALID') { this.serverIssues.set(res.issues ?? []); return; }
      if (!res.ok && res.reason === 'CAP') { this.setNotice('warn', 'NOTICE.CAP'); return; }
      if (!res.ok && res.reason === 'CONFLICT' && this.server) { this.keepDraft(id); return; }
      const applied = this.handle(res);
      if (res.ok) {
        if (res.warnings.some(w => w.code === 'DUPLICATE')) this.setNotice('warn', 'NOTICE.DUPLICATE');
        else this.setNotice('info', id ? 'NOTICE.UPDATED' : 'NOTICE.ADDED');
      }
      if (applied || (!res.ok && (res.reason === 'CONFLICT' || res.reason === 'SCOPE_CHANGED'))) this.closeEditor();
    });
  }

  /**
   * Someone else saved first: the current rules are loaded and the editor stays open with what the user typed. Nothing is sent again by
   * itself. If the rule being edited is gone, saving adds the draft as a new rule, and the notice says so.
   */
  private keepDraft(id: string | null): void {
    const gone = !!id && !this.store.rules().some(r => r.id === id);
    if (gone) this.editingId.set(null);
    this.setNotice('warn', gone ? 'NOTICE.CONFLICT_GONE' : 'NOTICE.CONFLICT_KEPT');
  }

  // ─── Re-linking an account that is not in the chart ──────────────────
  readonly relinkId = signal<string | null>(null);
  readonly relinkChoice = signal<AccountOption | null>(null);

  startRelink(rule: BankRule): void {
    this.relinkId.set(rule.id);
    this.relinkChoice.set(null);
  }
  cancelRelink(): void { this.relinkId.set(null); this.relinkChoice.set(null); }

  accountsFor(rule: BankRule): AccountOption[] {
    return [...listFor(rule.action.type, this.expenseAccounts(), this.journalAccounts())];
  }
  suggestionFor(rule: BankRule): AccountOption | null {
    return suggestAccount(rule, this.accountsFor(rule));
  }
  readonly accountLabel = (a: AccountOption): string => (a.code ? `${a.code} - ${a.name}` : a.name);
  readonly sameAccount = (a: AccountOption, b: AccountOption): boolean => a?.id === b?.id;
  pickRelink(v: AccountOption | AccountOption[] | null): void { this.relinkChoice.set(Array.isArray(v) ? v[0] ?? null : v); }

  /** Only ever from the user's click: points the rule at the chosen account. */
  confirmRelink(rule: BankRule, account: AccountOption): void {
    const res = this.store.update(rule.id, inputFromRule(rule, { offsetAccount: { id: account.id, name: account.name, ...(account.code ? { code: account.code } : {}) } }));
    this.when(res, r => { if (this.handle(r)) this.setNotice('info', 'NOTICE.RELINKED'); });
    this.cancelRelink();
  }

  // ─── Export / import ────────────────────────────────────────────────
  exportFile(): void {
    const now = new Date();
    const json = exportRules({ dp: this.dp, rules: this.store.rules() }, now.toISOString());
    downloadBlob(new Blob([json], { type: 'application/json' }), rulesFileName(this.data.accountName ?? '', now));
  }

  readonly importReport = signal<ImportReport | null>(null);
  readonly importMode = signal<ImportMode>('merge');
  readonly replaceAck = signal(false);
  readonly importModeOptions: SegmentedToggleOption<ImportMode>[] = [
    { value: 'merge', label: KEY + 'IMPORT.MODE_MERGE' },
    { value: 'replace', label: KEY + 'IMPORT.MODE_REPLACE' },
  ];
  /** What applying the import would give (nothing is applied until the user confirms). */
  readonly importPlan = computed(() => {
    const r = this.importReport();
    return r && !r.fileError ? applyImport(this.store.rules(), r.accepted, this.importMode()) : null;
  });
  readonly canApplyImport = computed(() => {
    const r = this.importReport();
    if (!r || r.fileError || !r.accepted.length) return false;
    return this.importMode() === 'merge' || this.replaceAck();
  });

  openImport(): void {
    this.notice.set(null);
    this.importReport.set(null);
    this.importMode.set('merge');
    this.replaceAck.set(false);
    this.view.set('import');
  }

  async onImportFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const text = await readFileText(file);
      this.importReport.set(parseImport(text, { dp: this.dp, now: new Date().toISOString(), newId: newRuleId }));
    } catch {
      this.importReport.set({ fileError: 'NOT_JSON', accepted: [], rejected: [], rescaled: false });
    }
    this.replaceAck.set(false);
    input.value = '';
  }

  setImportMode(mode: ImportMode): void { this.importMode.set(mode); this.replaceAck.set(false); }

  /** The user's confirmation: only now are the imported rules written. */
  applyImportNow(): void {
    const plan = this.importPlan();
    if (!plan || !this.canApplyImport()) return;
    this.when(this.store.replaceAll(plan.rules), res => {
      if (!res.ok && res.reason === 'INVALID') { this.setNotice('warn', 'NOTICE.IMPORT_INVALID'); return; }
      if (this.handle(res)) {
        this.setNotice('info', 'IMPORT.DONE', { count: this.importReport()?.accepted.length ?? 0 });
        this.view.set('list');
        this.importReport.set(null);
      }
    });
  }

  cancelImport(): void { this.view.set('list'); this.importReport.set(null); }

  // ─── Texts ──────────────────────────────────────────────────────────
  reasonKey(issues: readonly RuleIssue[]): string { return issues.length ? issueKey(issues[0].code) : ''; }
  fileErrorKey(e: ImportReport['fileError']): string { return e ? KEY + 'IMPORT.FILE_ERROR.' + e : ''; }

  close(): void { this.ref.close(); }
}
