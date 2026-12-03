import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  HostListener,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { withTranslations } from '@core/i18n/with-translations';
import { MathUtils } from '@core/math/math-helpers';
import { MynumberPipe } from '@core/pipes/mynumber.pipe';
import type { BreadcrumbItem } from '@shared/components/breadcrumbs/models/breadcrumbs.types';
import { SegmentedToggleComponent, SegmentedToggleOption } from '@shared/components/segmented-toggle/segmented-toggle.component';
import { SearchDropdownComponent } from '@shared/components/dropdown/search-dropdown.component';
import { DatePickerComponent } from '@shared/components/datepicker/date-picker.component';
import type { DateRange } from '@shared/components/datepicker/models/date-picker.types';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { ModalService } from '@shared/modal/services/modal.service';

import { CreateEntryBarComponent } from '../../create-entry/bar/create-entry-bar.component';
import { CreateEntryCellComponent } from '../../create-entry/cell/create-entry-cell.component';
import { PaymentEntryCellComponent } from '../../create-entry/payments/payment-entry-cell/payment-entry-cell.component';
import { CreateEntryFlow } from '../../create-entry/utils/create-entry-flow';
import { entryPrivileges } from '../../create-entry/utils/create-entry-privileges';
import { lineFromPageRow, outsideRange, toIsoDate as isoDate } from '../../create-entry/utils/create-entry-rules';
import { parseStatementDate, serverDateToIso } from '../../create-entry/utils/statement-date';
import { DateOrderModel } from '../../date-order/models/date-order.model';
import { DateOrderControlComponent } from '../../date-order/date-order-control.component';
import { LatestPeriod, ReconcileByFileEntry, entryRoute, reconcileByFileEntry } from '../../reconcile-entry/utils/reconcile-by-file-entry';
import { loadLatestPeriod } from '../../reconcile-entry/utils/latest-periods';
import { ExtractReferencePanelComponent, ExtractionApplied, ExtractionRestored } from '../../extract-reference/extract-reference-panel.component';
import { lookupValues } from './utils/reference-extraction-plan';
import { lastStatementDate, matchedLedgerRows } from '../../reconcile-entry/utils/save-period';
import type { SavePeriodDialogData, SavePeriodResult } from '../../reconcile-entry/save-dialog/save-period-dialog.component';
import { CreateEntryService } from '../../create-entry/services/create-entry.service';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { ParsedCsv, RECONCILIATION_FILE_ACCEPT, parseReconciliationFile } from './utils/file-reconciliation-csv';
import { MT940_COLUMNS } from './utils/file-reconciliation-mt940';
import {
  ColumnMapping,
  CsvRow,
  normalizeAmount,
  MatchMethod,
  ReconciliationResult,
  reconcile,
} from './utils/file-reconciliation-engine';
import { hasNegativeAmounts, withAbsoluteAmount } from './utils/page-match-amount';
import type { CanLeaveComponent } from '@core/guards/unsaved-changes.guard';
import { FileUploads } from '../../reconciliation-files/utils/file-uploads';
import { ReconciliationFilesPanelComponent } from '../../reconciliation-files/reconciliation-files-panel.component';
import { ReconciliationFilesService } from '../../reconciliation-files/services/reconciliation-files.service';
import { MatchOverlay } from '../../match-overlay/utils/match-overlay';
import { ledgerLines, pageStatementLines } from '../../match-overlay/utils/match-overlay.adapters';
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
import { ExportMeta, isoDay } from '../../match-overlay/utils/match-overlay.export';
import { MatchRowActionComponent } from '../../match-overlay/match-row-action/match-row-action.component';
import type { OverlayInput } from '../../match-overlay/models/match-overlay.types';
import type { FeeRow } from '../../match-overlay/utils/match-overlay.fee';
import { TooltipDirective } from '@shared/directives/tooltip.directive';

type ResultTab = 'matched' | 'unmatchedFile1' | 'unmatchedFile2';

const EMPTY_MAPPING: ColumnMapping = { referenceCol: null, amountCol: null, dateCol: null };

/** Fixed generic-row shape the account's own transactions are converted
 *  into so they can feed the same `reconcile()` engine as the uploaded
 *  CSV — see `toOurDataRows()`. Column names are ours to pick since we
 *  control the field mapping directly (no user-facing column pickers
 *  are needed for this side). */
const OUR_DATA_HEADERS = ['Reference', 'Amount', 'Date'];
const OUR_DATA_MAPPING: ColumnMapping = { referenceCol: 'Reference', amountCol: 'Amount', dateCol: 'Date' };

/** Best-effort header-name matching so the uploaded file's column
 *  pickers start pre-filled when the header names are recognizable —
 *  the user can always override via the dropdowns. */
const REFERENCE_HINTS = ['reference', 'ref', 'rrn', 'retrieval', 'receipt', 'invoice', 'transaction id', 'txn id', 'trx id', 'auth code', 'approval code'];
const AMOUNT_HINTS = ['amount', 'amt', 'total', 'value', 'sum'];
const DEBIT_HINTS = ['debit', 'withdrawal', 'paid out', 'payment'];
const CREDIT_HINTS = ['credit', 'deposit', 'paid in', 'received'];

type AmountMode = 'single' | 'split';
/** Synthetic column holding |debit − credit| when the file has separate Debit / Credit columns. */
const SPLIT_AMOUNT_COL = '__amount';
const DATE_HINTS = ['date', 'datetime', 'timestamp', 'time'];

/** Hints are matched on whole words of the header (split on spaces,
 *  `_`, `-`, punctuation and camelCase), so `ref` hits "Ref No" but
 *  not "Referral Partner". Columns with no values at all are skipped —
 *  a correctly-named but empty column is never the right default. */
function guessColumn(headers: string[], rows: CsvRow[], hints: string[], exclude: (string | null)[] = []): string | null {
  const candidates = headers
    .filter(h => !exclude.includes(h) && rows.some(r => (r[h] ?? '').trim()))
    .map(h => ({ header: h, words: ` ${headerWords(h).join(' ')} ` }));

  for (const hint of hints) {
    const match = candidates.find(c => c.words.includes(` ${hint} `));
    if (match) return match.header;
  }
  return null;
}

function headerWords(header: string): string[] {
  return header
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * File Reconciliation — one uploaded bank-statement CSV compared against
 * THIS account's own transaction history for a chosen date range.
 *
 * Scoped to `:accountId` (see `banking-overview.routes.ts`): "our data"
 * is fetched live from `BankingOverviewService.getTransactions()` (the
 * same large-limit, single-page trick `reconciliation-form` uses to pull
 * a whole date range at once) and converted into the same generic
 * `{headers, rows}` shape the CSV parser produces for the uploaded file,
 * so the matching engine (`file-reconciliation-engine.ts`) doesn't need
 * to know or care which side came from a file and which came from the
 * API. Matching still runs entirely client-side and nothing is
 * saved/written back — only the "our data" side is now a live fetch
 * instead of a second upload.
 */
@Component({
  selector: 'app-file-reconciliation',
  standalone: true,
  imports: [PageHeaderComponent, 
    CommonModule,
    FormsModule,
    RouterModule,
    TranslateModule,
    SegmentedToggleComponent,
    SearchDropdownComponent,
    DatePickerComponent,
    CreateEntryBarComponent,
    CreateEntryCellComponent,
    PaymentEntryCellComponent,
    DateOrderControlComponent,
    ExtractReferencePanelComponent,
    ReconciliationFilesPanelComponent,
    BankRulesButtonComponent,
    RuleCellComponent, RuleBulkMenuComponent,
    MatchOverlayBarComponent, MatchSuggestionsComponent, MatchExportComponent, DuplicateWarningComponent,
    MatchRowActionComponent,
    MynumberPipe,
    TooltipDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './file-reconciliation.component.html',
  styleUrl: './file-reconciliation.component.scss',
})
export class FileReconciliationComponent implements OnInit, CanLeaveComponent {
  private route      = inject(ActivatedRoute);
  private service    = inject(BankingOverviewService);
  private translate  = inject(TranslateService);
  private destroyRef = inject(DestroyRef);
  private toast      = inject(ToastService);

  private i18nTick = signal(0);

  accountId   = signal<string>('');
  accountName = signal<string>('');

  breadcrumbs = computed<BreadcrumbItem[]>(() => {
    this.i18nTick();
    const accId = this.accountId();
    return [
      { label: this.translate.instant('MENU.DASHBOARD'), routerLink: '/dashboard' },
      { label: this.translate.instant('BANKING_OVERVIEW.TITLE'), routerLink: '/account/banking-overview' },
      { label: this.accountName() || '—', routerLink: `/account/banking-overview/transactions/${accId}` },
      { label: this.translate.instant('BANKING_OVERVIEW.LIST.RECONCILIATIONS'), routerLink: `/account/banking-overview/reconciliations/${accId}` },
      { label: this.translate.instant('BANKING_OVERVIEW.FILE_RECONCILIATION.TITLE') },
    ];
  });

  // ─── Uploaded file (bank statement) ───────────────────────────────
  file1     = signal<ParsedCsv | null>(null);
  file1Name = signal<string>('');
  /** The uploaded statement exactly as chosen: kept so "Keep the statement file" can store it after the save. */
  private rawFile1: File | null = null;
  parsing1  = signal<boolean>(false);
  mapping1  = signal<ColumnMapping>({ ...EMPTY_MAPPING });

  /** An MT940 statement has fixed columns: the mapping is pre-filled and locked. */
  isMt940 = computed(() => this.file1()?.source === 'mt940');
  parseWarnings = computed(() => this.file1()?.warnings ?? []);

  /** One amount column, or separate Debit / Credit columns. */
  amountMode = signal<AmountMode>('single');
  debitCol   = signal<string | null>(null);
  creditCol  = signal<string | null>(null);
  amountModeOptions: SegmentedToggleOption<AmountMode>[] = [
    { value: 'single', label: 'BANKING_OVERVIEW.FILE_RECONCILIATION.AMOUNT_SINGLE' },
    { value: 'split',  label: 'BANKING_OVERVIEW.FILE_RECONCILIATION.AMOUNT_SPLIT' },
  ];

  // ─── Our transactions (fetched, not uploaded) ─────────────────────
  /** Generic-row view of the account's transactions — feeds `reconcile()`
   *  exactly like `file1` does, just built from an API response instead
   *  of a parsed CSV. */
  file2 = signal<ParsedCsv | null>(null);
  mapping2 = signal<ColumnMapping>({ ...OUR_DATA_MAPPING });

  /** Raw rows behind `file2` — kept so rows looked up by transaction
   *  number can be merged in (deduped by id) at reconcile time. */
  private ourTransactions = signal<ReconciliationTransaction[]>([]);

  /** True while the Run button is looking up the file's transaction
   *  numbers on the server. */
  matching = signal<boolean>(false);

  dateRange       = signal<DateRange | null>(null);
  loadingOurData  = signal<boolean>(false);
  ourDataError    = signal<boolean>(false);

  // ─── Match configuration ───────────────────────────────────────────
  method    = signal<MatchMethod>('reference');
  tolerance = signal<number>(0);
  /** Banks usually post a day or two after the books — same default as the reconcile modal. */
  dateWindow = signal<number>(2);

  methodOptions: SegmentedToggleOption<MatchMethod>[] = [
    { value: 'reference',   label: 'BANKING_OVERVIEW.FILE_RECONCILIATION.METHOD_REFERENCE' },
    { value: 'amount-date', label: 'BANKING_OVERVIEW.FILE_RECONCILIATION.METHOD_AMOUNT_DATE' },
    { value: 'both',        label: 'BANKING_OVERVIEW.FILE_RECONCILIATION.METHOD_BOTH' },
  ];

  usesAmountDate = computed(() => this.method() === 'amount-date' || this.method() === 'both');

  /** Share of the file's lines with an empty reference — when nearly all are, reference matching can't find anything. */
  refWarning = computed<boolean>(() => {
    const f = this.file1(); const col = this.mapping1().referenceCol;
    if (!f?.rows.length || !col || this.method() === 'amount-date') return false;
    return f.rows.filter(r => !(r[col] ?? '').trim()).length / f.rows.length >= 0.9;
  });

  // ─── Results ────────────────────────────────────────────────────────
  result    = signal<ReconciliationResult | null>(null);
  resultTab = signal<ResultTab>('matched');

  resultTabOptions = computed<SegmentedToggleOption<ResultTab>[]>(() => {
    const r = this.result();
    return [
      { value: 'matched',        label: 'BANKING_OVERVIEW.FILE_RECONCILIATION.TAB_MATCHED',   count: r?.matched.length ?? 0 },
      { value: 'unmatchedFile1', label: 'BANKING_OVERVIEW.FILE_RECONCILIATION.TAB_UNMATCHED_1', count: r?.unmatchedFile1.length ?? 0 },
      { value: 'unmatchedFile2', label: 'BANKING_OVERVIEW.FILE_RECONCILIATION.TAB_UNMATCHED_2', count: r?.unmatchedFile2.length ?? 0 },
    ];
  });

  // ─── Derived readiness ──────────────────────────────────────────────
  /** The mapping fields required by the current match method must be
   *  set on the uploaded file (our side's mapping is always complete —
   *  it's fixed) before reconciliation can run. "Try Both" needs the
   *  full set — reference AND amount+date — since it attempts both per
   *  row. */
  canReconcile = computed<boolean>(() => {
    const f1 = this.file1(); const f2 = this.file2();
    if (!f1?.rows.length || this.matching()) return false;

    const m1 = this.mapping1();
    const method = this.method();

    // Reference matching looks the file's numbers up on the server, so it
    // doesn't need anything loaded for the date range; amount+date does.
    const referenceOk = !!m1.referenceCol;
    const hasAmount = this.amountMode() === 'single' ? !!m1.amountCol : !!(this.debitCol() || this.creditCol());
    const amountDateOk = hasAmount && !!m1.dateCol && !!f2?.rows.length && !this.dateModel.blocked();

    if (method === 'reference')   return referenceOk;
    if (method === 'amount-date') return amountDateOk;
    return referenceOk && (amountDateOk || this.dateModel.blocked()); // 'both' (reference only while the date order is undecided)
  });

  // ─── Create entry (from the "Not in books" tab) ─────────────────────
  private privilege = inject(PrivilegeService);
  private modalService = inject(ModalService);
  private createEntryService = inject(CreateEntryService);
  private createPrivileges = entryPrivileges(this.privilege);
  /** "Create entry" is offered only when the user may create at least one entry type. */
  readonly canCreateEntries = this.createPrivileges.expense || this.createPrivileges.journal || !!this.createPrivileges.customerPayment || !!this.createPrivileges.supplierPayment;

  /** The ledger range loaded on this page, as dates. A date outside it cannot show up after the re-run. */
  private loadedRange = computed(() => {
    const r = this.dateRange();
    return r?.start && r?.end ? { from: isoDate(r.start), to: isoDate(r.end) } : null;
  });
  /** A single amount column that carries negatives gives the direction; otherwise the dialog asks. */
  private signedAmounts = computed(() => {
    const f = this.file1(); const col = this.mapping1().amountCol;
    return this.amountMode() === 'single' && !!f && !!col && f.rows.some(r => normalizeAmount(r[col]) < 0);
  });

  // ─── Extract reference from description ─────────────────────────────
  extractOpen = signal<boolean>(false);
  onExtracted(e: ExtractionApplied): void { this.file1.set(e.file); this.mapping1.update(m => ({ ...m, referenceCol: e.referenceCol })); this.result.set(null); }
  onExtractionRestored(e: ExtractionRestored): void { this.file1.set(e.file); this.mapping1.update(m => ({ ...m, referenceCol: e.referenceCol })); this.result.set(null); }

  // ─── Save as in-progress reconciliation ─────────────────────────────
  private router = inject(Router);
  /** The ledger rows the last Run compared against (the date range plus the rows found by reference). */
  private booksUsed = signal<ReconciliationTransaction[]>([]);
  private matchedRows = computed(() => matchedLedgerRows(this.result()?.matched ?? [], this.booksUsed()));
  /** Matched pairs that can become ticked rows of a new period. */
  matchedCount = computed(() => this.matchedRows().rows.length);
  savingPeriod = signal<boolean>(false);
  /** Duplicate statement warning (overlap with a saved period, same file saved before). Information only: it never blocks anything. */
  readonly dup = new DuplicateWatch({
    service: this.service,
    accountId: () => this.accountId(),
    hasFile: () => !!this.file1(),
    range: () => (this.file1() && !this.dateModel.blocked()
      ? statementRange(this.dateModel.fix().rows.map(r => r[this.mapping1().dateCol ?? '']))
      : null),
  });
  /** Bank rules: the saved rules of this company, employee and bank account. They only suggest; nothing is created from them here. */
  readonly rulesStore = createRulesStore({ scope: rulesScopeFrom(() => this.accountId()), dp: companyDp });
  /** The page learns its bank account after it is created: the store reloads for it. */
  private readonly rulesSync = keepRulesInSync(this.rulesStore, () => this.accountId());
  /** The current statement's lines for the rules manager's preview, read through Create entry's own row-to-line function. */
  readonly ruleLines = (): RuleLinesSnapshot => collectRuleLines({
    result: this.result(),
    notInBooksRows: new Set(this.flow.view().filter(v => !v.state).map(v => v.row)),
    toLine: row => {
      const m = this.mapping1();
      return lineFromPageRow(
        row,
        { date: m.dateCol, reference: m.referenceCol, amount: m.amountCol, debit: this.debitCol(), credit: this.creditCol() },
        this.amountMode() === 'split', this.signedAmounts(), [SPLIT_AMOUNT_COL], this.dateOrder(),
      );
    },
    dp: companyDp(),
  });

  /** Which saved rule (if any) applies to each "Not in books" line: matched once per change of the rules or of the lines. */
  readonly ruleOffers = new RuleOffers({ rules: () => this.rulesStore.rules(), rows: () => this.flow.view(), dp: companyDp });

  /** What the export writes into its Summary and its file name. */
  exportMeta = computed<ExportMeta>(() => ({
    fileName: this.file1Name(), accountName: this.accountName(),
    from: isoDay(this.dateRange()?.start), to: isoDay(this.dateRange()?.end),
    method: this.method(), tolerance: this.tolerance(), dateWindow: this.dateWindow(),
  }));

  /** Opens the save dialog with the matched ledger rows. The dialog does the saving; this only navigates afterwards. */
  async savePeriod(): Promise<void> {
    if (this.savingPeriod() || !this.matchedCount()) return;
    this.savingPeriod.set(true);
    try {
      const { SavePeriodDialogComponent } = await import('../../reconcile-entry/save-dialog/save-period-dialog.component');
      const file = this.file1();
      const col = this.mapping1().dateCol;
      const dates = file && col ? file.rows.map(r => parseStatementDate(r[col], this.dateOrder())?.iso ?? '') : [];
      const data: SavePeriodDialogData = {
        accountId: this.accountId(), accountName: this.accountName(),
        rows: this.matchedRows().rows, unresolved: this.matchedRows().unresolved,
        loadedRange: this.loadedRange(), defaultTo: lastStatementDate(dates), closingBalance: file?.closingBalance ?? null,
        statementFile: this.rawFile1 ? { name: this.rawFile1.name, size: this.rawFile1.size } : null,
        sameFile: this.dup.sameFile(),
      };
      const ref = this.modalService.open<any, SavePeriodDialogData, SavePeriodResult | null>(SavePeriodDialogComponent, {
        size: 'lg', data, closeable: false, closeOnBackdrop: false,
      });
      const result = await ref.afterClosed();
      if (result?.kind !== 'saved') return;
      this.savedId.set(result.id);
      const raw = this.rawFile1;
      if (result.keepFile && raw && this.uploads.startWith(raw, 'statement')) {
        // The period exists now. The file goes up BEFORE leaving; if it does not make it the page stays, with a file-only retry.
        const target = result.id ? { reconciliationId: result.id } : { accountId: this.accountId(), from: result.from ?? '' };
        if (!(await this.uploads.flush(target))) { this.toast.warning(this.translate.instant('BANKING_OVERVIEW.FILES.PAGE_UPLOAD_FAILED')); return; }
      }
      // The save succeeded (and its file upload did, or there was none): only now is this exact file remembered for the account.
      this.dup.remember(this.file1Name());
      await this.goSaved(result.id);
    } finally {
      this.savingPeriod.set(false);
    }
  }

  /** The period just saved (or null when it could not be found to open). */
  readonly savedId = signal<string | null>(null);
  readonly uploads = new FileUploads(inject(ReconciliationFilesService));

  /** After the save, and after the statement file (if kept) is stored: open the new period. */
  async goSaved(id: string | null): Promise<void> {
    const account = this.accountId();
    if (id) {
      this.toast.success(this.translate.instant('BANKING_OVERVIEW.SAVE_PERIOD.TOAST.SAVED'));
      await this.router.navigate(['/account/banking-overview/reconciliations', account, 'form', id]);
    } else {
      // The server confirmed but the new period could not be found to open it: the list shows it.
      this.toast.warning(this.translate.instant('BANKING_OVERVIEW.SAVE_PERIOD.TOAST.SAVED_NO_ID'));
      await this.router.navigate(['/account/banking-overview/reconciliations', account]);
    }
  }

  /** A statement file that did not reach the server is lost when the page is left: warn first (route guard + tab close). */
  hasUnsavedChanges(): boolean { return this.uploads.hasUnfinished(); }
  readonly unsavedMessageKey = 'BANKING_OVERVIEW.FILES.PAGE_LEAVE';
  @HostListener('window:beforeunload', ['$event'])
  onUnload(e: BeforeUnloadEvent): void { if (this.hasUnsavedChanges()) e.preventDefault(); }

  /** The shared "Date order" decision of the statement's date column (see date-order/): matching, Create entry, Record payment and Save period all read it. */
  readonly dateModel = new DateOrderModel(() => this.file1(), () => this.mapping1().dateCol);
  private dateOrder = computed(() => this.dateModel.info().order);

  /** Manual match / unmatch on top of the engine's result: the tables, Create entry and Save as in-progress all read the final one. */
  readonly overlay = new MatchOverlay({ publish: r => this.result.set(r) });

  /** What the overlay needs to know about this run (rows as the engine received them, and how to run the engine again). */
  private overlayInput(rows: CsvRow[], ledgerRows: CsvRow[], books: ReconciliationTransaction[], m1: ColumnMapping, method: MatchMethod): OverlayInput {
    const afterDecimal = MathUtils.afterDecimal;
    const m = this.mapping1();
    return {
      scope: this.file1() ?? this, idle: this.dateModel.blocked(), afterDecimal,
      dateWindow: this.dateWindow(),
      amountTolerance: this.tolerance(),
      statement: pageStatementLines({ rows, amountMode: this.amountMode(), debitCol: this.debitCol(), creditCol: this.creditCol(), amountCol: m.amountCol, dateCol: m.dateCol, referenceCol: m.referenceCol, afterDecimal }),
      ledger: ledgerLines(ledgerRows, '__id', books, afterDecimal),
      rerun: (s, l) => reconcile(s, l, m1, this.mapping2(), method, this.tolerance(), this.dateWindow()),
    };
  }

  /** "Create fee entry" on a bank-fee group: a second Create entry flow over synthetic fee rows (same privileges, ledger-lock checks, confirmation and uncertain outcomes). */
  readonly feeFlow = this.overlay.attachFeeFlow(new CreateEntryFlow<FeeRow>({
    rows: () => this.overlay.feeRows(this.result(), this.translate.instant('BANKING_OVERVIEW.MATCH_OVERLAY.FEE_DESCRIPTION')),
    toLine: row => row.line,
    base: () => ({
      accountId: this.accountId(), accountName: this.accountName(), privileges: this.createPrivileges,
      loadedRange: this.loadedRange(), knownIds: new Set(this.ourTransactions().map(t => t.id)),
    }),
    onCreated: row => {
      if (outsideRange(serverDateToIso(row.date), this.loadedRange())) {
        this.toast.warning(this.translate.instant('BANKING_OVERVIEW.CREATE_ENTRY.TOAST.OUT_OF_RANGE'));
      }
    },
    afterCreated: () => this.refreshAfterCreate(),
  }, { modal: this.modalService, service: this.createEntryService, toast: this.toast, translate: this.translate }));

  readonly flow = new CreateEntryFlow<CsvRow>({
    rows: () => this.result()?.unmatchedFile1 ?? [],
    toLine: row => {
      const m = this.mapping1();
      return lineFromPageRow(
        row,
        { date: m.dateCol, reference: m.referenceCol, amount: m.amountCol, debit: this.debitCol(), credit: this.creditCol() },
        this.amountMode() === 'split', this.signedAmounts(), [SPLIT_AMOUNT_COL], this.dateOrder(),
      );
    },
    base: () => ({
      accountId: this.accountId(),
      accountName: this.accountName(),
      privileges: this.createPrivileges,
      loadedRange: this.loadedRange(),
      knownIds: new Set(this.ourTransactions().map(t => t.id)),
    }),
    onCreated: row => {
      if (outsideRange(serverDateToIso(row.date), this.loadedRange())) {
        this.toast.warning(this.translate.instant('BANKING_OVERVIEW.CREATE_ENTRY.TOAST.OUT_OF_RANGE'));
      }
    },
    afterCreated: () => this.refreshAfterCreate(),
  }, { modal: this.modalService, service: this.createEntryService, toast: this.toast, translate: this.translate });

  /**
   * After an entry was created: reload the ledger range and match again, so the line can move to Matched. `fetchOurData()`
   * clears the result, so what the user set up (tab, mapping, method, tolerance, window) is put back afterwards.
   */
  private async refreshAfterCreate(): Promise<void> {
    const keep = {
      tab: this.resultTab(), mapping: this.mapping1(), mode: this.amountMode(), debit: this.debitCol(), credit: this.creditCol(),
      method: this.method(), tolerance: this.tolerance(), window: this.dateWindow(),
    };
    const range = this.dateRange();
    if (range?.start && range?.end) {
      await this.fetchOurData();
      if (this.ourDataError()) return;
    }
    await this.runReconciliation();
    this.mapping1.set(keep.mapping); this.amountMode.set(keep.mode); this.debitCol.set(keep.debit); this.creditCol.set(keep.credit);
    this.method.set(keep.method); this.tolerance.set(keep.tolerance); this.dateWindow.set(keep.window);
    this.resultTab.set(keep.tab);
  }

  constructor() {
    withTranslations('settings/banking-overview');
    this.translate.onLangChange.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.i18nTick.update(n => n + 1));
    this.translate.onTranslationChange.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.i18nTick.update(n => n + 1));
  }

  /**
   * The page guards itself (a direct URL included): it works only when a new period could be started. Otherwise it says why and
   * offers the open draft, with no Run / Save actions. `null` = still checking, 'error' = the latest period could not be read.
   */
  entry = signal<ReconcileByFileEntry | 'error' | null>(null);
  draftRoute = signal<string[] | null>(null);

  private async checkEntry(): Promise<void> {
    try {
      const latest: LatestPeriod | null = await loadLatestPeriod(this.service, this.accountId());
      const entry = reconcileByFileEntry(this.privilege.check('reconciliationSecurity.actions.view.access'), latest, Date.now());
      this.draftRoute.set(entry === 'open-draft-form' ? entryRoute(entry, this.accountId(), latest) : null);
      this.entry.set(entry);
    } catch {
      this.entry.set('error');
    }
  }

  async ngOnInit(): Promise<void> {
    this.accountId.set(this.route.snapshot.paramMap.get('accountId') || '');
    void this.checkEntry();

    // Default to the last 90 days rather than leaving the range empty —
    // gives the tool something useful to fetch on first load.
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - 90);
    this.dateRange.set({ start, end });

    try {
      this.accountName.set(await this.service.getAccountName(this.accountId()));
    } catch (e) {
      console.error('[file-reconciliation] getAccountName failed', e);
    }

    void this.fetchOurData();
  }

  // ─── Our transactions (fetch) ───────────────────────────────────────
  onDateRangeChange(value: DateRange | Date | null): void {
    // `mode="range"` always yields a DateRange (or null); the union is
    // only there because DatePickerComponent's output type isn't
    // mode-narrowed.
    this.dateRange.set(value && !(value instanceof Date) ? value : null);
  }

  async fetchOurData(): Promise<void> {
    const accountId = this.accountId();
    const range = this.dateRange();
    if (!accountId || !range?.start || !range?.end) return;

    this.loadingOurData.set(true);
    this.ourDataError.set(false);
    try {
      // Same large-limit, single-page trick `reconciliation-form`'s
      // `startReconciliation()` uses to fetch a whole date range's
      // transactions in one go, without pagination.
      const res = await this.service.getTransactions({
        accountId,
        fromDate:      this.toIsoDate(range.start),
        toDate:        this.toIsoDate(range.end),
        sortDirection: 'ASC',
        page:          1,
        limit:         100000,
      });
      this.ourTransactions.set(res.list);
      this.file2.set(this.toOurDataRows(res.list));
      this.mapping2.set({ ...OUR_DATA_MAPPING });
      this.result.set(null);
    } catch (e) {
      console.error('[file-reconciliation] fetchOurData failed', e);
      this.ourDataError.set(true);
      this.toast.error('BANKING_OVERVIEW.FILE_RECONCILIATION.ERROR_LOAD_TRANSACTIONS');
    } finally {
      this.loadingOurData.set(false);
    }
  }

  /** Converts the account's own transactions into the same generic
   *  `{headers, rows}` shape `parseGenericCsv()` produces, using fixed
   *  column names since we control the field mapping directly — no
   *  column-picker is needed for this side. A single unsigned `Amount`
   *  is used (matching a typical bank-statement CSV's single amount
   *  column) rather than inventing a signed-amount convention the
   *  uploaded file's own single amount column couldn't match against. */
  private toOurDataRows(transactions: ReconciliationTransaction[]): ParsedCsv {
    const rows: CsvRow[] = transactions.map(t => ({
      Reference: t.referenceNumber || t.reference || '',
      Amount:    String(Math.abs(t.Debit || 0) || Math.abs(t.Credit || 0)),
      // ISO `yyyy-MM-dd` — the engine's `normalizeDate()` re-parses
      // whatever lands here, and this format round-trips through
      // `new Date(...)` cleanly regardless of the viewer's locale.
      Date: t.date ? this.toIsoDate(new Date(t.date)) : '',
      __id: t.id,   // not a column: lets a match be traced back to its ledger row (see save-period.ts)
    }));
    return { headers: [...OUR_DATA_HEADERS], rows };
  }

  /** `yyyy-MM-dd`, local calendar date (not UTC) so day boundaries match
   *  what the user picked regardless of timezone offset. */
  private toIsoDate(d: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  // ─── Uploaded file ──────────────────────────────────────────────────
  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    this.parsing1.set(true);
    try {
      const parsed = await parseReconciliationFile(file);
      if (!parsed.headers.length) {
        this.toast.error('BANKING_OVERVIEW.FILE_RECONCILIATION.ERROR_EMPTY_FILE');
        input.value = '';
        return;
      }

      this.file1.set(parsed);
      this.file1Name.set(file.name);
      this.rawFile1 = file;
      this.dup.setFile(file);
      // Best-effort default mapping from header names — the user can
      // still override any of these via the dropdowns.
      if (parsed.source === 'mt940') {
        this.amountMode.set('split');
        this.debitCol.set(MT940_COLUMNS.debit);
        this.creditCol.set(MT940_COLUMNS.credit);
        this.mapping1.set({ referenceCol: MT940_COLUMNS.reference, amountCol: null, dateCol: MT940_COLUMNS.transactionDate });
        this.method.set('both');        // reference first, then amount + date
        this.result.set(null);
        return;
      }
      const dateCol = guessColumn(parsed.headers, parsed.rows, DATE_HINTS);
      const refCol  = guessColumn(parsed.headers, parsed.rows, REFERENCE_HINTS, [dateCol]);
      const amount  = guessColumn(parsed.headers, parsed.rows, AMOUNT_HINTS, [dateCol, refCol]);
      const debit   = guessColumn(parsed.headers, parsed.rows, DEBIT_HINTS, [dateCol, refCol]);
      const credit  = guessColumn(parsed.headers, parsed.rows, CREDIT_HINTS, [dateCol, refCol, debit]);
      // Separate Debit / Credit columns beat a single "amount" guess.
      const split = !!(debit && credit && !amount);
      this.amountMode.set(split ? 'split' : 'single');
      this.debitCol.set(debit);
      this.creditCol.set(credit);
      this.mapping1.set({
        referenceCol: refCol,
        amountCol:    split ? null : (amount ?? debit ?? credit),
        dateCol,
      });
      // A new file invalidates any previous results.
      this.result.set(null);
    } catch (e) {
      console.error('[file-reconciliation] file parse failed', e);
      this.toast.error('BANKING_OVERVIEW.FILE_RECONCILIATION.ERROR_PARSE_FAILED');
    } finally {
      this.parsing1.set(false);
      input.value = '';
    }
  }

  clearFile(): void {
    this.file1.set(null); this.file1Name.set(''); this.rawFile1 = null; this.mapping1.set({ ...EMPTY_MAPPING });
    this.dup.setFile(null);
    this.debitCol.set(null); this.creditCol.set(null); this.amountMode.set('single');
    this.result.set(null);
  }

  // ─── Column mapping (uploaded file only — the fetched side's mapping
  // is fixed) ──────────────────────────────────────────────────────────
  // `<app-search-dropdown>`'s `[(value)]` model is typed `T | T[] | null`
  // (it also supports multi-select), even though these pickers are
  // always single-select here — `toSingle` narrows the emitted value
  // back down to the single-column-name shape `ColumnMapping` wants.
  setReferenceCol(col: string | string[] | null): void { this.updateMapping({ referenceCol: this.toSingle(col) }); }
  setAmountCol(col: string | string[] | null): void { this.updateMapping({ amountCol: this.toSingle(col) }); }
  setDebitCol(col: string | string[] | null): void { this.debitCol.set(this.toSingle(col)); }
  setCreditCol(col: string | string[] | null): void { this.creditCol.set(this.toSingle(col)); }
  setDateCol(col: string | string[] | null): void { this.updateMapping({ dateCol: this.toSingle(col) }); }

  private toSingle(v: string | string[] | null): string | null {
    return Array.isArray(v) ? (v[0] ?? null) : v;
  }

  private updateMapping(patch: Partial<ColumnMapping>): void {
    this.mapping1.update(m => ({ ...m, ...patch }));
  }

  onMethodChange(method: MatchMethod): void {
    this.method.set(method);
    this.result.set(null);
  }

  onDateWindowChange(value: string): void {
    const n = parseFloat(value);
    this.dateWindow.set(Number.isFinite(n) && n >= 0 ? Math.min(30, Math.floor(n)) : 0);
  }

  onToleranceChange(value: string): void {
    const n = parseFloat(value);
    this.tolerance.set(Number.isFinite(n) && n >= 0 ? n : 0);
  }

  // ─── Reconcile ────────────────────────────────────────────────────────
  /** Reference matching goes through `getReconcilationByTransactionNumber`:
   *  every value in the file's reference column is looked up on the server
   *  (any date), and the hits are merged with the date-range rows before the
   *  client-side engine pairs them up. Amount+date matching still uses only
   *  the date-range rows. */
  async runReconciliation(): Promise<void> {
    const f1 = this.file1();
    if (!f1 || !this.canReconcile()) return;

    let m1 = this.mapping1();
    const method = this.dateModel.blocked() && this.method() === 'both' ? 'reference' : this.method();
    let rows1 = this.dateModel.fix().rows;   // dates already yyyy-MM-dd: the engine never reads a dd/mm itself
    // Separate Debit / Credit columns collapse into one unsigned amount (our side is unsigned too).
    if (this.amountMode() === 'split') {
      const d = this.debitCol(); const c = this.creditCol();
      rows1 = rows1.map(r => {
        const net = (d ? normalizeAmount(r[d]) : 0) - (c ? normalizeAmount(r[c]) : 0);
        return { ...r, [SPLIT_AMOUNT_COL]: String(Math.abs(net)) };
      });
      m1 = { ...m1, amountCol: SPLIT_AMOUNT_COL };
    } else if (m1.amountCol && hasNegativeAmounts(rows1, m1.amountCol)) {
      // One signed column: our books side is unsigned, so match on the size of the amount (the side is not compared, as with split columns).
      rows1 = withAbsoluteAmount(rows1, m1.amountCol, SPLIT_AMOUNT_COL);
      m1 = { ...m1, amountCol: SPLIT_AMOUNT_COL };
    }
    let transactions = this.ourTransactions();

    this.matching.set(true);
    try {
      if (method !== 'amount-date' && m1.referenceCol) {
        const col = m1.referenceCol;
        const numbers = lookupValues(f1.rows, col);   // non-empty, de-duplicated, capped; only the chosen value per line
        const found = await this.service.getTransactionsByTransactionNumber(this.accountId(), numbers);

        const byId = new Map<string, ReconciliationTransaction>();
        for (const t of [...transactions, ...found]) byId.set(t.id || `${t.reference}|${t.referenceNumber}|${t.date}`, t);
        transactions = [...byId.values()];
      }

      // Local only — the date-range rows (`file2`) stay as loaded, so a
      // later run with a different file doesn't inherit these lookups.
      this.booksUsed.set(transactions);
      const f2 = this.toOurDataRows(transactions);

      const res = reconcile(
        rows1, f2.rows,
        m1, this.mapping2(),
        method, this.tolerance(), this.dateWindow(),
      );
      this.result.set(this.overlay.apply(res, this.overlayInput(rows1, f2.rows, transactions, m1, method)));
      this.resultTab.set('matched');
    } catch (e) {
      console.error('[file-reconciliation] reconciliation run failed', e);
      this.toast.error('BANKING_OVERVIEW.FILE_RECONCILIATION.ERROR_MATCH_FAILED');
    } finally {
      this.matching.set(false);
    }
  }

  resetAll(): void {
    this.file1.set(null);
    this.dup.setFile(null);
    this.file1Name.set('');
    this.mapping1.set({ ...EMPTY_MAPPING });
    this.debitCol.set(null); this.creditCol.set(null); this.amountMode.set('single');
    this.method.set('reference');
    this.tolerance.set(0);
    this.dateWindow.set(2);
    this.result.set(null);
  }

  // ─── Template helpers ─────────────────────────────────────────────────
  /** Row values in a file's own header order — used to render the
   *  unmatched-file tables generically regardless of the source
   *  export's column layout. */
  cellsFor(row: CsvRow, headers: string[]): string[] {
    return headers.map(h => row[h] ?? '');
  }

  readonly fileAccept = RECONCILIATION_FILE_ACCEPT;

  trackHeader = (_: number, h: string) => h;
}
