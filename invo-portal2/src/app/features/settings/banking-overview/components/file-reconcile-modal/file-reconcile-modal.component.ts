import { ChangeDetectionStrategy, Component, Injector, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { withTranslations } from '@core/i18n/with-translations';
import { MathUtils } from '@core/math/math-helpers';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { MynumberPipe } from '@core/pipes/mynumber.pipe';
import { ModalRef, ModalService } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { SearchDropdownComponent } from '@shared/components/dropdown/search-dropdown.component';
import { SegmentedToggleComponent, SegmentedToggleOption } from '@shared/components/segmented-toggle/segmented-toggle.component';
import { ToastService } from '@shared/components/toast/services/toast.service';

import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { CreateEntryBarComponent } from '../../create-entry/bar/create-entry-bar.component';
import { CreateEntryCellComponent } from '../../create-entry/cell/create-entry-cell.component';
import { PaymentEntryCellComponent } from '../../create-entry/payments/payment-entry-cell/payment-entry-cell.component';
import { CreateEntryFlow } from '../../create-entry/utils/create-entry-flow';
import { entryPrivileges } from '../../create-entry/utils/create-entry-privileges';
import { lineFromModalRow } from '../../create-entry/utils/create-entry-rules';
import { DateOrderModel } from '../../date-order/models/date-order.model';
import { DateOrderControlComponent } from '../../date-order/date-order-control.component';
import { MatchOverlay } from '../../match-overlay/utils/match-overlay';
import { ledgerLines, modalStatementLines } from '../../match-overlay/utils/match-overlay.adapters';
import { MatchOverlayBarComponent } from '../../match-overlay/match-overlay-bar/match-overlay-bar.component';
import { MatchSuggestionsComponent } from '../../match-overlay/match-suggestions/match-suggestions.component';
import { MatchExportComponent } from '../../match-overlay/match-export/match-export.component';
import { DuplicateWarningComponent } from '../../duplicate-warning/duplicate-warning.component';
import { DuplicateWatch } from '../../duplicate-warning/utils/duplicate-watch';
import { statementRange } from '../../duplicate-warning/utils/duplicate-warning.rules';
import { BankRulesButtonComponent } from '../../bank-rules/rules-button/bank-rules-button.component';
import { createRulesStore } from '../../bank-rules/utils/create-rules-store';
import { companyDp, keepRulesInSync, rulesScopeFrom } from '../../bank-rules/utils/bank-rules-scope';
import { RuleLinesSnapshot, collectRuleLines } from '../../bank-rules/utils/rule-lines';
import { RuleOffers } from '../../bank-rules/utils/rule-offers';
import { RuleCellComponent } from '../../bank-rules/rule-cell/rule-cell.component';
import { RuleBulkMenuComponent } from '../../bank-rules/rule-menu/rule-bulk-menu.component';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { ExportMeta } from '../../match-overlay/utils/match-overlay.export';
import { MatchRowActionComponent } from '../../match-overlay/match-row-action/match-row-action.component';
import type { OverlayInput } from '../../match-overlay/models/match-overlay.types';
import type { FeeRow } from '../../match-overlay/utils/match-overlay.fee';
import { TooltipDirective } from '@shared/directives/tooltip.directive';
import { ExtractReferencePanelComponent, ExtractionApplied, ExtractionRestored } from '../../extract-reference/extract-reference-panel.component';
import { CreateEntryService } from '../../create-entry/services/create-entry.service';
import { ParsedCsv, RECONCILIATION_FILE_ACCEPT, parseReconciliationFile } from '../../pages/file-reconciliation/utils/file-reconciliation-csv';
import { MT940_COLUMNS } from '../../pages/file-reconciliation/utils/file-reconciliation-mt940';
import {
  ColumnMapping,
  CsvRow,
  MatchMethod,
  MatchedPair,
  ReconciliationResult,
  normalizeAmount,
  normalizeDate,
  reconcile,
} from '../../pages/file-reconciliation/utils/file-reconciliation-engine';

export interface FileReconcileModalData {
  /** The sheet's own rows (the reconciliation form's grid) — the statement is compared against these. */
  transactions: ReconciliationTransaction[];
  /** "Create entry" is offered only when the form says which account it is reconciling. */
  accountId?: string;
  /** The form's period (`yyyy-MM-dd`): a created entry must be dated inside it. */
  from?: string;
  to?: string;
  /** Called with the REAL ledger row as soon as an entry is created (the form appends and ticks it). */
  onEntryCreated?: (row: ReconciliationTransaction) => void;
}

type ResultTab = 'matched' | 'notInBooks' | 'outstanding';
type AmountMode = 'single' | 'split';

/** Both sides are converted to these columns so one engine call compares them. */
const COMMON: ColumnMapping = { referenceCol: 'Reference', amountCol: 'Amount', dateCol: 'Date' };
const ID_KEY = '__id';

const REFERENCE_HINTS = ['reference', 'ref', 'rrn', 'retrieval', 'receipt', 'invoice', 'transaction id', 'txn id', 'trx id', 'auth code', 'approval code'];
const AMOUNT_HINTS = ['amount', 'amt', 'total', 'value', 'sum'];
const DATE_HINTS = ['date', 'datetime', 'timestamp', 'time'];
const DESCRIPTION_HINTS = ['description', 'details', 'narration', 'narrative', 'memo', 'particulars', 'remarks', 'payee', 'name'];
const DEBIT_HINTS = ['debit', 'withdrawal', 'paid out', 'payment'];
const CREDIT_HINTS = ['credit', 'deposit', 'paid in', 'received'];

function headerWords(header: string): string[] {
  return header.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

/** First header (whole-word hint match, hint order = priority). By default the column must hold at least one value —
 *  a correctly named but empty column is rarely the right default — except where the name alone is decisive
 *  (`requireValues = false`: a statement with no withdrawals still has a "Withdrawal" column). */
function guessColumn(headers: string[], rows: CsvRow[], hints: string[], exclude: (string | null)[] = [], requireValues = true): string | null {
  const candidates = headers
    .filter(h => !exclude.includes(h) && (!requireValues || rows.some(r => (r[h] ?? '').trim())))
    .map(h => ({ header: h, words: ` ${headerWords(h).join(' ')} ` }));
  for (const hint of hints) {
    const match = candidates.find(c => c.words.includes(` ${hint} `));
    if (match) return match.header;
  }
  return null;
}

/** A reference that is really just a placeholder ("—", "-", "n/a") counts as empty. */
function cleanReference(v: string | undefined): string {
  const s = (v ?? '').trim();
  return /^[-–—.\s]*$/.test(s) || /^n\/?a$/i.test(s) ? '' : s;
}

/**
 * "Reconcile by file" as a modal over the reconciliation form. The statement is compared with the sheet's rows and
 * the outcome is laid out the way an accountant reads a bank reconciliation:
 *   - matched            → ticked here (you can untick any)
 *   - on the statement, not in the books → missing entries (bank charges, interest …)
 *   - in the books, not on the statement → outstanding items (uncleared cheques / deposits)
 * Matching is live (no "run" button): change a column, the method or a tolerance and the result updates.
 * Nothing is saved here — "Tick N matched" closes the modal and the form ticks those rows.
 */
@Component({
  selector: 'app-file-reconcile-modal',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslateModule, MycurrencyPipe,
    ModalHeaderComponent, ModalFooterComponent, SearchDropdownComponent, SegmentedToggleComponent,
    CreateEntryBarComponent, CreateEntryCellComponent, PaymentEntryCellComponent, ExtractReferencePanelComponent, DateOrderControlComponent,
    BankRulesButtonComponent,
    RuleCellComponent, RuleBulkMenuComponent,
    MatchOverlayBarComponent, MatchSuggestionsComponent, MatchExportComponent, DuplicateWarningComponent, MatchRowActionComponent, MynumberPipe, TooltipDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './file-reconcile-modal.component.html',
  styleUrl: './file-reconcile-modal.component.scss',
})
export class FileReconcileModalComponent {
  data  = inject<FileReconcileModalData>(MODAL_DATA);
  ref   = inject<ModalRef<string[]>>(MODAL_REF);
  private toast = inject(ToastService);
  private injector = inject(Injector);

  /**
   * "Create entry" for the Not in books tab. Built only when the form passed an account, and from the injector (not
   * as constructor injections), so a host that does not use it needs none of its services.
   */
  readonly flow: CreateEntryFlow<CsvRow> | null = this.createFlow();

  /** Ledger ids on screen: a "Check ledger" look-up never counts them as the new entry. */
  private knownIds = new Set<string>(this.data.transactions.map(t => t.id));

  /** The shared "Date order" decision of the statement's date column (see date-order/): matching, Create entry and Record payment all read it. */
  readonly dateModel = new DateOrderModel(() => this.file(), () => this.dateCol());
  private dateOrder = computed(() => this.dateModel.info().order);

  private createFlow(): CreateEntryFlow<CsvRow> | null {
    const accountId = this.data.accountId;
    if (!accountId) return null;
    const privileges = entryPrivileges(this.injector.get(PrivilegeService));
    if (!privileges.expense && !privileges.journal && !privileges.customerPayment && !privileges.supplierPayment) return null;
    const period = this.data.from && this.data.to ? { from: this.data.from, to: this.data.to } : null;
    return new CreateEntryFlow<CsvRow>({
      rows: () => this.result()?.unmatchedFile1 ?? [],
      toLine: row => lineFromModalRow(row, this.prepared().signed, this.dateOrder()),
      base: () => ({ accountId, privileges, period, knownIds: this.knownIds }),
      onCreated: row => { this.knownIds.add(row.id); this.data.onEntryCreated?.(row); },
    }, {
      modal: this.injector.get(ModalService), service: this.injector.get(CreateEntryService),
      toast: this.toast, translate: this.injector.get(TranslateService),
    });
  }

  readonly fileAccept = RECONCILIATION_FILE_ACCEPT;

  // ─── Statement + column mapping ───────────────────────────────────────
  file     = signal<ParsedCsv | null>(null);
  fileName = signal<string>('');
  parsing  = signal<boolean>(false);

  dateCol   = signal<string | null>(null);
  refCol    = signal<string | null>(null);
  descCol   = signal<string | null>(null);
  amountMode = signal<AmountMode>('single');
  amountCol = signal<string | null>(null);
  debitCol  = signal<string | null>(null);
  creditCol = signal<string | null>(null);

  /** An MT940 statement has fixed columns: the mapping is pre-filled and locked. */
  isMt940 = computed(() => this.file()?.source === 'mt940');
  parseWarnings = computed(() => this.file()?.warnings ?? []);

  amountModeOptions: SegmentedToggleOption<AmountMode>[] = [
    { value: 'single', label: 'BANKING_OVERVIEW.FILE_RECONCILIATION.AMOUNT_SINGLE' },
    { value: 'split',  label: 'BANKING_OVERVIEW.FILE_RECONCILIATION.AMOUNT_SPLIT' },
  ];

  // ─── Matching rules ───────────────────────────────────────────────────
  /** Reference first, then amount + date for what is left — the most matches with the fewest false ones. */
  method     = signal<MatchMethod>('both');
  amountTol  = signal<number>(0);
  /** Banks usually post a day or two after the books. */
  dateWindow = signal<number>(2);
  /** Duplicate statement warning (read only here: the modal saves no period). The service is looked up when first needed. */
  readonly dup = new DuplicateWatch({
    service: { getReconciliationList: p => this.injector.get(BankingOverviewService).getReconciliationList(p) },
    accountId: () => this.data.accountId ?? '',
    hasFile: () => !!this.file(),
    range: () => (this.file() && !this.dateModel.blocked()
      ? statementRange(this.dateModel.fix().rows.map(r => r[this.dateCol() ?? '']))
      : null),
  });
  /** Bank rules: the saved rules of this company, employee and bank account. They only suggest; nothing is created from them here. */
  readonly rulesStore = createRulesStore({ scope: rulesScopeFrom(() => this.data.accountId), dp: companyDp });
  /** Keeps the store on the rules of the current company, employee and bank account. */
  private readonly rulesSync = keepRulesInSync(this.rulesStore, () => this.data.accountId);
  /** The current statement's lines for the rules manager's preview, read through Create entry's own row-to-line function. */
  readonly ruleLines = (): RuleLinesSnapshot => collectRuleLines({
    result: this.result(),
    notInBooksRows: new Set((this.flow?.view() ?? []).filter(v => !v.state).map(v => v.row)),
    toLine: row => lineFromModalRow(row, this.prepared().signed, this.dateOrder()),
    dp: companyDp(),
  });

  /** Which saved rule (if any) applies to each "Not in books" line: matched once per change of the rules or of the lines. */
  readonly ruleOffers = new RuleOffers({ rules: () => this.rulesStore.rules(), rows: () => this.flow?.view() ?? [], dp: companyDp });

  /** What the export writes into its Summary and its file name. */
  exportMeta = computed<ExportMeta>(() => ({
    fileName: this.fileName(), accountName: '', from: this.data.from ?? '', to: this.data.to ?? '',
    method: this.method(), tolerance: this.amountTol(), dateWindow: this.dateWindow(),
  }));
  methodOptions: SegmentedToggleOption<MatchMethod>[] = [
    { value: 'both',        label: 'BANKING_OVERVIEW.FILE_RECONCILIATION.METHOD_BOTH' },
    { value: 'reference',   label: 'BANKING_OVERVIEW.FILE_RECONCILIATION.METHOD_REFERENCE' },
    { value: 'amount-date', label: 'BANKING_OVERVIEW.FILE_RECONCILIATION.METHOD_AMOUNT_DATE' },
  ];
  usesAmountDate = computed(() => this.method() !== 'reference');

  // ─── Statement → comparable lines ─────────────────────────────────────
  private hasAmount = computed(() =>
    this.amountMode() === 'single' ? !!this.amountCol() : !!(this.debitCol() || this.creditCol()));

  /** Whether the amount mapping is usable for the chosen method (reference matching needs no amount). */
  canMatch = computed(() => {
    if (!this.file()?.rows.length) return false;
    const m = this.method();
    const refOk = !!this.refCol();
    const amtOk = this.hasAmount() && !!this.dateCol() && !this.dateModel.blocked();
    return m === 'reference' ? refOk : m === 'amount-date' ? amtOk : refOk || amtOk;
  });

  /**
   * Statement lines in the common shape. `signed`: a statement credit is +, a statement debit is − (two-column statements, or a single
   * column that carries negatives) so a deposit can never match a withdrawal of the same size; otherwise amounts are
   * compared without direction. Rows with no amount and no reference (headings, totals) are skipped.
   */
  prepared = computed(() => {
    const f = this.file();
    if (!f) return { lines: [] as CsvRow[], skipped: 0, signed: false };
    const split = this.amountMode() === 'split';
    const raw = this.dateModel.fix().rows.map(r => {
      let amount = 0;
      if (split) {
        const debit = this.debitCol() ? Math.abs(normalizeAmount(r[this.debitCol()!])) : 0;
        const credit = this.creditCol() ? Math.abs(normalizeAmount(r[this.creditCol()!])) : 0;
        amount = credit - debit; // statement credit = money in, statement debit = money out
      } else if (this.amountCol()) {
        amount = normalizeAmount(r[this.amountCol()!]);
      }
      return { r, amount, ref: this.refCol() ? cleanReference(r[this.refCol()!]) : '' };
    });
    const kept = raw.filter(x => x.amount !== 0 || x.ref);
    const signed = split || kept.some(x => x.amount < 0);
    const lines = kept.map(x => ({
      Reference:   x.ref,
      Amount:      String(signed ? x.amount : Math.abs(x.amount)),
      Date:        this.dateCol() ? normalizeDate(x.r[this.dateCol()!]) : '',
      RawDate:     this.dateCol() ? (x.r[this.dateCol()!] ?? '') : '',   // the date as written, for "Create entry" (matching uses Date)
      Description: this.descCol() ? (x.r[this.descCol()!] ?? '') : '',
    }));
    return { lines, skipped: raw.length - kept.length, signed };
  });

  /** The sheet's rows in the same shape (books Debit = money in, books Credit = money out). */
  private books = computed<CsvRow[]>(() => {
    const signed = this.prepared().signed;
    return this.data.transactions.map(t => {
      const net = (t.Debit || 0) - (t.Credit || 0);
      return {
        Reference:   t.referenceNumber || '',
        Amount:      String(signed ? net : Math.abs(net)),
        Date:        t.date ? normalizeDate(String(t.date)) : '',
        Description: [t.reference, t.transactionDetails].filter(Boolean).join(' · '),
        [ID_KEY]:    t.id,
      };
    });
  });

  /** Share of statement lines with no reference — when nearly all are empty, reference matching can't work. */
  refBlankShare = computed(() => {
    const lines = this.prepared().lines;
    if (!this.refCol() || !lines.length) return 0;
    return lines.filter(l => !l['Reference']).length / lines.length;
  });
  refWarning = computed(() => !!this.refCol() && this.method() !== 'amount-date' && this.refBlankShare() >= 0.9);

  // ─── Result (live) ────────────────────────────────────────────────────
  /** Manual match / unmatch on top of the engine's result (the form's apply-to-form reads the final one). */
  readonly overlay = new MatchOverlay();

  private overlayInput(mapping1: ColumnMapping, method: MatchMethod): OverlayInput {
    const afterDecimal = MathUtils.afterDecimal;
    const prepared = this.prepared();
    return {
      scope: this.file() ?? this, idle: this.dateModel.blocked(), afterDecimal,
      dateWindow: this.dateWindow(),
      amountTolerance: this.amountTol(),
      statement: modalStatementLines(prepared.lines, prepared.signed, afterDecimal),
      ledger: ledgerLines(this.books(), ID_KEY, this.data.transactions, afterDecimal),
      rerun: (s, l) => reconcile(s, l, mapping1, COMMON, method, this.amountTol(), this.dateWindow()),
    };
  }

  /** "Create fee entry" on a bank-fee group: a second Create entry flow over synthetic fee rows (null when the user may not create expenses). */
  readonly feeFlow = this.overlay.attachFeeFlow(this.createFeeFlow());

  private createFeeFlow(): CreateEntryFlow<FeeRow> | null {
    const accountId = this.data.accountId;
    if (!accountId) return null;
    const privileges = entryPrivileges(this.injector.get(PrivilegeService));
    if (!privileges.expense && !privileges.journal) return null;
    const translate = this.injector.get(TranslateService);
    const period = this.data.from && this.data.to ? { from: this.data.from, to: this.data.to } : null;
    return new CreateEntryFlow<FeeRow>({
      rows: () => this.overlay.feeRows(this.result(), translate.instant('BANKING_OVERVIEW.MATCH_OVERLAY.FEE_DESCRIPTION')),
      toLine: row => row.line,
      base: () => ({ accountId, privileges, period, knownIds: this.knownIds }),
      onCreated: row => { this.knownIds.add(row.id); this.data.onEntryCreated?.(row); },
    }, {
      modal: this.injector.get(ModalService), service: this.injector.get(CreateEntryService),
      toast: this.toast, translate,
    });
  }

  result = computed<ReconciliationResult | null>(() => {
    if (!this.canMatch()) return null;
    const mapping1: ColumnMapping = { ...COMMON, referenceCol: this.refCol() ? 'Reference' : null };
    const method = this.method();
    // Without an amount/date mapping only reference matching is possible, whatever was chosen.
    const effective: MatchMethod = this.hasAmount() && this.dateCol() && !this.dateModel.blocked() ? method : 'reference';
    return this.overlay.apply(reconcile(this.prepared().lines, this.books(), mapping1, COMMON, effective, this.amountTol(), this.dateWindow()), this.overlayInput(mapping1, effective));
  });

  resultTab = signal<ResultTab>('matched');

  /** The mapping + rules fold into a one-line summary once they give a result; they stay open while incomplete. */
  setupOpen = signal<boolean>(false);
  showSetup = computed(() => this.setupOpen() || !this.result());
  methodKey = computed(() => this.methodOptions.find(o => o.value === this.method())!.label);
  amountSummary = computed(() =>
    this.amountMode() === 'single'
      ? (this.amountCol() || '—')
      : [this.debitCol(), this.creditCol()].filter(Boolean).join(' / ') || '—');

  private sum = (rows: CsvRow[]) => rows.reduce((s, r) => s + Math.abs(Number(r['Amount']) || 0), 0);
  tiles = computed(() => {
    const r = this.result();
    return {
      matched:     { count: r?.matched.length ?? 0,        total: r ? this.sum(r.matched.map(p => p.file1)) : 0 },
      notInBooks:  { count: r?.unmatchedFile1.length ?? 0, total: r ? this.sum(r.unmatchedFile1) : 0 },
      outstanding: { count: r?.unmatchedFile2.length ?? 0, total: r ? this.sum(r.unmatchedFile2) : 0 },
    };
  });

  // ─── Which matches to apply ───────────────────────────────────────────
  /** Matched ids the user has unticked (everything matched starts ticked). */
  excluded = signal<ReadonlySet<string>>(new Set());
  matchedIds = computed<string[]>(() => (this.result()?.matched ?? []).map(p => p.file2[ID_KEY]).filter(Boolean));
  checkedIds = computed<string[]>(() => this.matchedIds().filter(id => !this.excluded().has(id)));
  allChecked  = computed(() => this.matchedIds().length > 0 && this.checkedIds().length === this.matchedIds().length);
  someChecked = computed(() => this.checkedIds().length > 0 && !this.allChecked());

  isChecked(id: string): boolean { return !this.excluded().has(id); }
  toggle(id: string): void {
    this.excluded.update(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }
  toggleAll(on: boolean): void { this.excluded.set(on ? new Set() : new Set(this.matchedIds())); }
  idOf(row: CsvRow): string { return row[ID_KEY] ?? ''; }

  apply(): void { this.ref.close(this.checkedIds()); }

  // ─── File handling ────────────────────────────────────────────────────
  constructor() { withTranslations('settings/banking-overview'); }

  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    await this.load(file);
    input.value = '';
  }

  async onDrop(event: DragEvent): Promise<void> {
    event.preventDefault();
    const file = event.dataTransfer?.files?.[0];
    if (file) await this.load(file);
  }

  private async load(file: File): Promise<void> {
    this.parsing.set(true);
    try {
      const parsed = await parseReconciliationFile(file);
      if (!parsed.headers.length) {
        this.toast.error('BANKING_OVERVIEW.FILE_RECONCILIATION.ERROR_EMPTY_FILE');
        return;
      }
      this.applyFile(parsed, file.name);
      this.dup.setFile(file);
    } catch (e) {
      console.error('[file-reconcile-modal] parse failed', e);
      this.toast.error('BANKING_OVERVIEW.FILE_RECONCILIATION.ERROR_PARSE_FAILED');
    } finally {
      this.parsing.set(false);
    }
  }

  /** Sets the statement and pre-fills the column pickers from the header names (all editable). */
  applyFile(parsed: ParsedCsv, name: string): void {
    this.file.set(parsed);
    this.fileName.set(name);
    this.excluded.set(new Set());
    if (parsed.source === 'mt940') {
      this.dateCol.set(MT940_COLUMNS.transactionDate);
      this.refCol.set(MT940_COLUMNS.reference);
      this.descCol.set(MT940_COLUMNS.description);
      this.amountMode.set('split');
      this.debitCol.set(MT940_COLUMNS.debit);
      this.creditCol.set(MT940_COLUMNS.credit);
      this.amountCol.set(null);
      this.method.set('both');          // reference first, then amount + date (± window)
      this.resultTab.set('matched');
      this.setupOpen.set(false);
      return;
    }
    const { headers, rows } = parsed;
    const date = guessColumn(headers, rows, DATE_HINTS);
    const ref  = guessColumn(headers, rows, REFERENCE_HINTS, [date]);
    const amt  = guessColumn(headers, rows, AMOUNT_HINTS, [date, ref]);
    const debit  = guessColumn(headers, rows, DEBIT_HINTS, [date, ref], false);
    const credit  = guessColumn(headers, rows, CREDIT_HINTS, [date, ref, debit], false);
    this.dateCol.set(date);
    this.refCol.set(ref);
    this.descCol.set(guessColumn(headers, rows, DESCRIPTION_HINTS, [date, ref]));
    // Separate money-in / money-out columns beat a single "amount" guess.
    if (debit && credit && !amt) {
      this.amountMode.set('split'); this.debitCol.set(debit); this.creditCol.set(credit); this.amountCol.set(null);
    } else {
      this.amountMode.set('single'); this.amountCol.set(amt ?? debit ?? credit); this.debitCol.set(debit); this.creditCol.set(credit);
    }
    this.resultTab.set('matched');
    this.setupOpen.set(false);
  }

  clearFile(): void {
    this.file.set(null); this.fileName.set('');
    this.dup.setFile(null);
    this.dateCol.set(null); this.refCol.set(null); this.descCol.set(null);
    this.amountCol.set(null); this.debitCol.set(null); this.creditCol.set(null);
    this.excluded.set(new Set());
  }

  private single(v: string | string[] | null): string | null { return Array.isArray(v) ? (v[0] ?? null) : v; }
  setDate(v: string | string[] | null): void   { this.dateCol.set(this.single(v)); }
  setRef(v: string | string[] | null): void    { this.refCol.set(this.single(v)); }

  /** "Extract reference from description": the reference mapping follows the column the panel added (or the original one on Restore). */
  extractOpen = signal<boolean>(false);
  onExtracted(e: ExtractionApplied): void { this.file.set(e.file); this.setRef(e.referenceCol); }
  onExtractionRestored(e: ExtractionRestored): void { this.file.set(e.file); this.setRef(e.referenceCol); }
  setDesc(v: string | string[] | null): void   { this.descCol.set(this.single(v)); }
  setAmount(v: string | string[] | null): void { this.amountCol.set(this.single(v)); }
  setDebit(v: string | string[] | null): void  { this.debitCol.set(this.single(v)); }
  setCredit(v: string | string[] | null): void { this.creditCol.set(this.single(v)); }

  private nonNegative(v: string): number { const n = parseFloat(v); return Number.isFinite(n) && n >= 0 ? n : 0; }
  onAmountTol(v: string): void  { this.amountTol.set(this.nonNegative(v)); }
  onDateWindow(v: string): void { this.dateWindow.set(Math.min(30, Math.floor(this.nonNegative(v)))); }

  // ─── Template helpers ─────────────────────────────────────────────────
  num(row: CsvRow): number { return Number(row['Amount']) || 0; }
  /** Statement amount minus books amount of a matched pair (0 when they agree). */
  diff(p: MatchedPair): number { return Math.round((this.num(p.file1) - this.num(p.file2)) * 1000) / 1000; }
}
