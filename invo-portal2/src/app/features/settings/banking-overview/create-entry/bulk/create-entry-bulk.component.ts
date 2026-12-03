import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { MathUtils } from '@core/math/math-helpers';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { SearchDropdownComponent } from '@shared/components/dropdown/search-dropdown.component';
import { SegmentedToggleComponent, SegmentedToggleOption } from '@shared/components/segmented-toggle/segmented-toggle.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ConfirmModalComponent, ConfirmModalData } from '@shared/modal/demo/confirm-modal.component';
import { ModalRef, ModalService } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';

import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { presentServerMessage } from '../../services/server-message';
import { CreateEntryService } from '../services/create-entry.service';
import type { TaxOption } from '../models/create-entry.types';
import {
  AccountOption, BranchOption, CreateEntryBulkData, DraftError, EntryDirection, EntryDraft, EntryType, LockInfo,
  PaymentMethodOption, StatementLine,
} from '../models/create-entry.types';
import {
  allowedTypes, defaultType, expenseMinDate, findTransferLookalike, initialReference, offsetIssue, validateDraft,
} from '../utils/create-entry-rules';

type RowStatus = 'ready' | 'running' | 'created' | 'not-found' | 'unknown' | 'failed' | 'skipped';

interface BulkRow {
  line: StatementLine;
  /** Editable: a line without a usable reference cannot be created until one is typed. */
  reference: string;
  include: boolean;
  status: RowStatus;
  /** Server message (failed), returned id (not-found / created), or a short explanation. */
  message: string;
}

/** Setup-level problems are shown once at the top, not on every row. */
const SETUP_ERRORS: readonly DraftError[] = ['NO_BRANCH', 'NO_OFFSET', 'NO_METHOD', 'TRANSFER_ACK', 'OFFSET_IS_BANK'];

/**
 * "Create selected": one type, branch, offset account (and payment method) for several statement lines. The user reviews a
 * preview, then the entries are created ONE BY ONE through the same endpoints as the single dialog. There is no rollback
 * across rows: every row ends as created / failed / created-but-not-found / unknown. Nothing is skipped silently and
 * nothing is retried automatically; on the first UNKNOWN answer the run stops so no further uncertain entries pile up.
 */
@Component({
  selector: 'app-create-entry-bulk',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslateModule, MycurrencyPipe,
    ModalHeaderComponent, ModalFooterComponent, SearchDropdownComponent, SegmentedToggleComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './create-entry-bulk.component.html',
  styleUrl: './create-entry-bulk.component.scss',
})
export class CreateEntryBulkComponent {
  data = inject<CreateEntryBulkData>(MODAL_DATA);
  ref = inject<ModalRef<void>>(MODAL_REF);
  private service = inject(CreateEntryService);
  private modal = inject(ModalService);
  private translate = inject(TranslateService);

  readonly afterDecimal = MathUtils.afterDecimal;

  rows = signal<BulkRow[]>(this.data.lines.map(line => ({
    line, reference: initialReference(line.reference, line.description), include: true, status: 'ready' as RowStatus, message: '',
  })));

  /** Direction for lines the file does not give one for. */
  fallbackDirection = signal<EntryDirection | null>(null);
  type = signal<EntryType>(defaultType(null, this.data.privileges) ?? 'journal');
  branch = signal<BranchOption | null>(null);
  offset = signal<AccountOption | null>(null);
  method = signal<PaymentMethodOption | null>(null);
  ackTransfer = signal<boolean>(false);

  branches = signal<BranchOption[]>([]);
  expenseAccounts = signal<AccountOption[]>([]);
  journalAccounts = signal<AccountOption[]>([]);
  methods = signal<PaymentMethodOption[]>([]);
  methodsLoading = signal<boolean>(false);
  lock = signal<LockInfo | null>(null);
  loading = signal<boolean>(true);
  loadError = signal<boolean>(false);
  /** Ledger rows of the other bank / cash account (when the offset is one), for the per-row transfer flag. */
  otherLedger = signal<readonly ReconciliationTransaction[] | null>(null);

  running = signal<boolean>(false);
  finished = signal<boolean>(false);

  readonly hasUnknownDirection = computed(() => this.rows().some(r => r.line.direction === null));
  readonly typeOptions = computed<SegmentedToggleOption<EntryType>[]>(() =>
    (['expense', 'journal'] as EntryType[]).filter(t => this.data.privileges[t]).map(t => ({
      value: t, label: 'BANKING_OVERVIEW.CREATE_ENTRY.TYPE_' + t.toUpperCase(),
    })));
  readonly directionOptions: SegmentedToggleOption<EntryDirection>[] = [
    { value: 'out', label: 'BANKING_OVERVIEW.CREATE_ENTRY.DIRECTION_OUT' },
    { value: 'in', label: 'BANKING_OVERVIEW.CREATE_ENTRY.DIRECTION_IN' },
  ];

  readonly accounts = computed(() => (this.type() === 'expense' ? this.expenseAccounts() : this.journalAccounts()));
  readonly offsetKind = computed(() => offsetIssue(this.data.accountId, this.offset()));
  readonly minDate = computed(() => (this.type() === 'expense' ? expenseMinDate(this.lock()) : ''));

  /** Everything that must be chosen once, before any row can be created. */
  readonly setupError = computed<DraftError | null>(() => {
    if (!this.branch()) return 'NO_BRANCH';
    if (!this.offset()) return 'NO_OFFSET';
    if (this.offsetKind() === 'same') return 'OFFSET_IS_BANK';
    if (this.type() === 'expense' && !this.method()) return 'NO_METHOD';
    if (this.offsetKind() === 'bank-like' && !this.ackTransfer()) return 'TRANSFER_ACK';
    return null;
  });

  // ─── What a saved rule adds to EVERY line (Phase 4B) ──────────────────
  /** The rule's fixed description once the prefill was applied (null: each line keeps its own). */
  readonly ruleNote = signal<string | null>(null);
  /** The rule's VAT once found among the simple taxes (applies to an Expense only). */
  readonly ruleTax = signal<TaxOption | null>(null);
  /** The tax list is being read: nothing can be started until the rule's VAT is known (otherwise lines would go without it). */
  readonly taxPending = signal<boolean>(false);

  /** The description a line will be created with: the rule's fixed text when it has one, else the statement's own. */
  noteFor(line: StatementLine): string { return this.ruleNote() || line.description; }
  /** The VAT every line will be created with: the rule's, for an Expense; never for a Journal. */
  taxFor(): TaxOption | null { return this.type() === 'expense' ? this.ruleTax() : null; }
  readonly vatShown = computed(() => this.type() === 'expense' && !!this.ruleTax());

  private directionOf(line: StatementLine): EntryDirection | null {
    return line.direction ?? this.fallbackDirection();
  }

  private draftFor(r: BulkRow): EntryDraft {
    return {
      type: this.type(), direction: this.directionOf(r.line), date: r.line.date, amount: r.line.amount,
      branchId: this.branch()?.id ?? '', bankAccountId: this.data.accountId, offsetAccountId: this.offset()?.id ?? '',
      paymentMethodId: this.method()?.id ?? '', reference: r.reference, note: this.noteFor(r.line),
      tax: this.taxFor(), supplierId: null, expenseNumber: '',
    };
  }

  /** Per-row blocking problem (setup problems are excluded: they show once). */
  rowError(r: BulkRow): DraftError | null {
    // A date that could be day-first or month-first is chosen in the single dialog, never guessed here.
    if (r.line.dateChoices?.length) return 'DATE_AMBIGUOUS';
    const errors = validateDraft(this.draftFor(r), {
      privileges: this.data.privileges, period: this.data.period ?? null, minDate: this.minDate(), offset: this.offset(),
      afterDecimal: this.afterDecimal, ackTransfer: true,
    });
    return errors.find(e => !SETUP_ERRORS.includes(e)) ?? null;
  }

  /** True when the other bank / cash account already shows a matching transfer leg for this line. */
  isLookalike(r: BulkRow): boolean {
    const rows = this.otherLedger();
    const dir = this.directionOf(r.line);
    return !!rows && !!dir && !!findTransferLookalike({ date: r.line.date, amount: r.line.amount, direction: dir }, rows, this.afterDecimal);
  }

  readonly view = computed(() => this.rows().map((r, i) => ({ i, r, error: this.rowError(r), lookalike: this.isLookalike(r) })));
  readonly toCreate = computed(() => this.view().filter(v => v.r.include && v.r.status === 'ready' && !v.error));
  readonly canStart = computed(() => !this.loading() && !this.running() && !this.finished() && !this.setupError() && !this.taxPending() && this.toCreate().length > 0);

  readonly summary = computed(() => {
    const count = (s: RowStatus) => this.rows().filter(r => r.status === s).length;
    return { created: count('created'), notFound: count('not-found'), unknown: count('unknown'), failed: count('failed'), skipped: count('skipped') };
  });

  constructor() {
    withTranslations('settings/banking-overview');
    void this.init();

    effect(() => {
      const allowed = allowedTypes(this.fallbackDirection(), this.data.privileges);
      if (allowed.length && !allowed.includes(this.type())) untracked(() => this.type.set(allowed[0]));
    });

    // Another bank / cash account as offset: load its ledger once for the whole date span.
    effect(() => {
      const offset = this.offset();
      const kind = this.offsetKind();
      untracked(() => {
        this.otherLedger.set(null); this.ackTransfer.set(false);
        if (kind !== 'bank-like' || !offset) return;
        const dates = this.data.lines.map(l => l.date).filter(Boolean).sort();
        if (!dates.length) return;
        void this.loadOtherLedger(offset.id, dates[0], dates[dates.length - 1]);
      });
    });
  }

  private async loadOtherLedger(accountId: string, from: string, to: string): Promise<void> {
    try {
      this.otherLedger.set(await this.service.ledgerSpan(accountId, from, to));
    } catch {
      this.otherLedger.set([]);
    }
  }

  private async init(): Promise<void> {
    try {
      const [branches, expenseAccounts, journalAccounts, lock] = await Promise.all([
        this.service.getBranches(),
        this.data.privileges.expense ? this.service.getAccounts('expense') : Promise.resolve([] as AccountOption[]),
        this.data.privileges.journal ? this.service.getAccounts('journal') : Promise.resolve([] as AccountOption[]),
        this.service.getLock(null).catch(() => null),
      ]);
      this.branches.set(branches);
      this.expenseAccounts.set(expenseAccounts);
      this.journalAccounts.set(journalAccounts);
      this.lock.set(lock);
      if (branches.length === 1) await this.onBranch(branches[0]);
    } catch {
      this.loadError.set(true);
    } finally {
      this.loading.set(false);
    }
    this.applyPrefill();
  }

  // ─── A saved rule's prefill (Phase 3C): type and offset account only ──
  readonly prefillNotes = signal<{ key: string; name?: string }[]>([]);
  private prefillDone = false;

  /**
   * Applies the saved rule ONCE after the lists are loaded, for the lines of that ONE rule: the type and the offset account (by id),
   * and, per line (Phase 4B), the rule's fixed description and, for an Expense, its VAT. The review screen shows each line's
   * description and VAT; each row's own checks (direction, privileges, lock) stay as they are, and the review screen with its run
   * button is the confirmation.
   */
  private applyPrefill(): void {
    const p = this.data.prefill;
    if (!p || this.prefillDone || this.loadError()) return;
    this.prefillDone = true;
    const K = 'BANKING_OVERVIEW.BANK_RULES.PREFILL.';
    const notes: { key: string; name?: string }[] = [];
    this.ruleNote.set(p.description);
    if (!allowedTypes(null, this.data.privileges).includes(p.type)) {
      notes.push({ key: K + 'TYPE_NOT_ALLOWED' });
    } else {
      const before = this.type();
      this.type.set(p.type);
      if (p.type === 'expense' && before !== 'expense' && this.branch() && !this.methods().length) void this.loadMethods();
      const list = p.type === 'expense' ? this.expenseAccounts() : this.journalAccounts();
      const account = list.find(a => a.id === p.offsetAccountId);
      if (account) this.offset.set(account);
      else notes.push({ key: K + (p.type === 'journal' && list.length >= 999 ? 'ACCOUNT_CHECK' : 'ACCOUNT_NOT_FOUND'), name: p.offsetAccountName });
    }
    this.prefillNotes.set(notes);                                      // before the VAT lookup, which may add its own note
    if (p.vatTaxId && p.type === 'expense' && allowedTypes(null, this.data.privileges).includes(p.type)) this.prefillTax(p.vatTaxId);
  }

  /** Reads the tax list and keeps the rule's VAT (simple taxes only, by id); a VAT that is not there is dropped with a notice. */
  private prefillTax(vatTaxId: string): void {
    this.taxPending.set(true);
    void this.service.getTaxes()
      .catch(() => [] as TaxOption[])
      .then(list => {
        const tax = list.find(t => t.id === vatTaxId);
        if (tax) this.ruleTax.set(tax);
        else this.prefillNotes.update(n => [...n, { key: 'BANKING_OVERVIEW.BANK_RULES.PREFILL.VAT_NOT_FOUND' }]);
      })
      .finally(() => this.taxPending.set(false));
  }

  // ─── Handlers ─────────────────────────────────────────────────────────
  onType(t: EntryType): void {
    this.type.set(t);
    this.offset.set(null);
    if (t === 'expense' && this.branch() && !this.methods().length) void this.loadMethods();
  }

  async onBranch(b: BranchOption | null): Promise<void> {
    this.branch.set(b);
    this.method.set(null);
    this.methods.set([]);
    if (!b) return;
    this.lock.set(await this.service.getLock(b.id).catch(() => this.lock()));
    if (this.type() === 'expense') await this.loadMethods();
  }

  private async loadMethods(): Promise<void> {
    const b = this.branch();
    if (!b) return;
    this.methodsLoading.set(true);
    try {
      const list = await this.service.resolveMethods(b.id, this.data.accountId);
      if (this.branch()?.id !== b.id) return;
      this.methods.set(list);
      if (list.length === 1) this.method.set(list[0]);
    } catch {
      this.methods.set([]);
    } finally {
      this.methodsLoading.set(false);
    }
  }

  setReference(i: number, value: string): void { this.patch(i, { reference: value }); }
  setInclude(i: number, on: boolean): void { this.patch(i, { include: on }); }
  private patch(i: number, p: Partial<BulkRow>): void {
    this.rows.update(list => list.map((r, idx) => (idx === i ? { ...r, ...p } : r)));
  }

  nameOf = (x: { name: string }) => x.name;
  byId = (a: { id: string }, b: { id: string }) => a?.id === b?.id;
  accountLabel = (a: AccountOption) => (a.code ? `${a.code} - ${a.name}` : a.name);
  errorText(e: DraftError): string { return this.translate.instant('BANKING_OVERVIEW.CREATE_ENTRY.ERR.' + e); }
  statusText(r: BulkRow): string { return this.translate.instant('BANKING_OVERVIEW.CREATE_ENTRY.BULK.STATUS.' + r.status.toUpperCase().replace('-', '_')); }

  // ─── Run ──────────────────────────────────────────────────────────────
  private async confirm(count: number): Promise<boolean> {
    const t = (k: string, p?: Record<string, unknown>) => this.translate.instant('BANKING_OVERVIEW.CREATE_ENTRY.BULK.CONFIRM.' + k, p);
    const ref = this.modal.open<ConfirmModalComponent, ConfirmModalData, boolean>(ConfirmModalComponent, {
      size: 'sm',
      data: { title: t('TITLE'), message: t('MESSAGE', { count }), note: this.translate.instant('BANKING_OVERVIEW.CREATE_ENTRY.CONFIRM.NOTE'), confirm: t('BUTTON'), danger: true },
    });
    return !!(await ref.afterClosed());
  }

  async start(): Promise<void> {
    // In-flight lock: a second click while the run is going is ignored.
    if (this.running() || !this.canStart()) return;
    const items = this.toCreate();
    if (!(await this.confirm(items.length))) return;
    this.running.set(true);
    try {
      let stopped = false;
      for (const item of items) {
        if (stopped) {
          this.patch(item.i, { status: 'skipped', message: this.translate.instant('BANKING_OVERVIEW.CREATE_ENTRY.BULK.STOPPED') });
          continue;
        }
        this.patch(item.i, { status: 'running', message: '' });
        const row = this.rows()[item.i];
        const outcome = await this.service.create(this.draftFor(row), this.afterDecimal);
        switch (outcome.kind) {
          case 'failed':
            this.patch(item.i, { status: 'failed', message: presentServerMessage(this.translate, outcome.message) || this.translate.instant('BANKING_OVERVIEW.CREATE_ENTRY.ERR_GENERIC') });
            break;
          case 'created':
            this.patch(item.i, { status: 'created', message: outcome.id });
            this.data.onLineResult(row.line, outcome);
            break;
          case 'not-found':
            this.patch(item.i, { status: 'not-found', message: outcome.id });
            this.data.onLineResult(row.line, outcome);
            break;
          case 'unknown':
            this.patch(item.i, { status: 'unknown', message: '' });
            this.data.onLineResult(row.line, outcome);
            stopped = true;
            break;
        }
      }
    } finally {
      this.running.set(false);
      this.finished.set(true);
    }
  }

  close(): void {
    if (this.running()) return;
    this.ref.close();
  }
}
