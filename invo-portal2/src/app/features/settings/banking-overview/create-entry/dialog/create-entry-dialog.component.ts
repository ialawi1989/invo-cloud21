import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { MathUtils } from '@core/math/math-helpers';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { DatePickerComponent } from '@shared/components/datepicker/date-picker.component';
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
import {
  AccountOption, BranchOption, CreateEntryDialogData, CreateOutcome, DraftError, EntryDirection, EntryDraft, EntryType,
  LockInfo, PaymentMethodOption, SupplierOption, TaxOption,
} from '../models/create-entry.types';
import {
  allowedTypes, defaultType, draftWarnings, expenseMinDate, initialReference, offsetIssue, parseIsoDate, sanitizeReference,
  toIsoDate, validateDraft,
} from '../utils/create-entry-rules';

/**
 * "Create entry" for ONE "Not in books" statement line: an expense (money out, default) or a manual journal.
 * Pre-filled from the line; the user picks branch, offset account and (for an expense) the payment method that posts
 * to the bank account. Nothing is sent before an explicit confirmation, and the dialog only closes with an outcome the
 * server confirmed (or could not confirm) - a plain server error keeps it open so the user can fix it and retry.
 */
@Component({
  selector: 'app-create-entry-dialog',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslateModule, MycurrencyPipe,
    ModalHeaderComponent, ModalFooterComponent, SearchDropdownComponent, SegmentedToggleComponent, DatePickerComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MycurrencyPipe],
  templateUrl: './create-entry-dialog.component.html',
  styleUrl: './create-entry-dialog.component.scss',
})
export class CreateEntryDialogComponent {
  data = inject<CreateEntryDialogData>(MODAL_DATA);
  ref = inject<ModalRef<CreateOutcome | null>>(MODAL_REF);
  private service = inject(CreateEntryService);
  private modal = inject(ModalService);
  private translate = inject(TranslateService);
  private currency = inject(MycurrencyPipe);

  readonly line = this.data.line;
  /** Both readings of a statement date that cannot tell day from month (empty when the date is certain). */
  readonly dateChoices = this.line.dateChoices ?? [];
  readonly afterDecimal = MathUtils.afterDecimal;

  // ─── Form state ───────────────────────────────────────────────────────
  direction = signal<EntryDirection | null>(this.line.direction);
  type = signal<EntryType>(defaultType(this.line.direction, this.data.privileges) ?? 'journal');
  date = signal<string>(this.line.date);
  branch = signal<BranchOption | null>(null);
  offset = signal<AccountOption | null>(null);
  method = signal<PaymentMethodOption | null>(null);
  tax = signal<TaxOption | null>(null);
  supplier = signal<SupplierOption | null>(null);
  reference = signal<string>(initialReference(this.line.reference, this.line.description));
  note = signal<string>(this.line.description);
  ackTransfer = signal<boolean>(false);

  /** True when the reference field was filled from the description, not from a reference column. */
  readonly referenceExtracted = !sanitizeReference(this.line.reference) && !!this.reference();

  // ─── Loaded data ──────────────────────────────────────────────────────
  branches = signal<BranchOption[]>([]);
  expenseAccounts = signal<AccountOption[]>([]);
  journalAccounts = signal<AccountOption[]>([]);
  taxes = signal<TaxOption[]>([]);
  methods = signal<PaymentMethodOption[]>([]);
  methodsLoading = signal<boolean>(false);
  lock = signal<LockInfo | null>(null);
  loading = signal<boolean>(true);
  loadError = signal<boolean>(false);

  /** A transfer leg already recorded on the other bank / cash account, if the offset is one. */
  lookalike = signal<ReconciliationTransaction | null>(null);
  lookupFailed = signal<boolean>(false);

  busy = signal<boolean>(false);
  /** The server's own message after a refused save. */
  serverError = signal<string>('');

  // ─── Derived ──────────────────────────────────────────────────────────
  readonly typeOptions = computed<SegmentedToggleOption<EntryType>[]>(() =>
    allowedTypes(this.direction(), this.data.privileges).map(t => ({
      value: t,
      label: t === 'expense' ? 'BANKING_OVERVIEW.CREATE_ENTRY.TYPE_EXPENSE' : 'BANKING_OVERVIEW.CREATE_ENTRY.TYPE_JOURNAL',
    })));

  readonly directionOptions: SegmentedToggleOption<EntryDirection>[] = [
    { value: 'out', label: 'BANKING_OVERVIEW.CREATE_ENTRY.DIRECTION_OUT' },
    { value: 'in', label: 'BANKING_OVERVIEW.CREATE_ENTRY.DIRECTION_IN' },
  ];

  readonly accounts = computed(() => (this.type() === 'expense' ? this.expenseAccounts() : this.journalAccounts()));
  readonly minDate = computed(() => (this.type() === 'expense' ? expenseMinDate(this.lock()) : ''));
  readonly offsetKind = computed(() => offsetIssue(this.data.accountId, this.offset()));

  /** The date picker's bounds: the form's period (modal), and for an expense the lock date. */
  readonly pickerMin = computed(() => parseIsoDate([this.data.period?.from, this.minDate()].filter(Boolean).sort().pop() ?? ''));
  readonly pickerMax = computed(() => parseIsoDate(this.data.period?.to ?? ''));
  readonly dateValue = computed(() => parseIsoDate(this.date()));

  readonly draft = computed<EntryDraft>(() => ({
    type: this.type(),
    direction: this.direction(),
    date: this.date(),
    amount: this.line.amount,
    branchId: this.branch()?.id ?? '',
    bankAccountId: this.data.accountId,
    offsetAccountId: this.offset()?.id ?? '',
    paymentMethodId: this.method()?.id ?? '',
    reference: this.reference(),
    note: this.note(),
    tax: this.type() === 'expense' ? this.tax() : null,
    supplierId: this.type() === 'expense' ? (this.supplier()?.id ?? null) : null,
    expenseNumber: '',
  }));

  readonly errors = computed<DraftError[]>(() => validateDraft(this.draft(), {
    privileges: this.data.privileges,
    period: this.data.period ?? null,
    minDate: this.minDate(),
    offset: this.offset(),
    afterDecimal: this.afterDecimal,
    ackTransfer: this.ackTransfer(),
  }));
  readonly warnings = computed(() => draftWarnings(this.draft(), this.lock(), this.data.loadedRange));
  readonly canSubmit = computed(() => !this.loading() && !this.busy() && this.errors().length === 0);
  /** What the user sees as errors: not the ones that only mean "not filled in yet". */
  readonly visibleErrors = computed(() => this.errors().filter(e => !['NO_BRANCH', 'NO_OFFSET', 'NO_METHOD', 'NO_REFERENCE', 'TRANSFER_ACK'].includes(e)));
  readonly noMethodForAccount = computed(() => this.type() === 'expense' && !!this.branch() && !this.methodsLoading() && this.methods().length === 0);

  constructor() {
    withTranslations('settings/banking-overview');
    void this.init();

    // The type must stay one the direction allows.
    effect(() => {
      const allowed = allowedTypes(this.direction(), this.data.privileges);
      if (allowed.length && !allowed.includes(this.type())) untracked(() => this.setType(allowed[0]));
    });

    // Another bank / cash account as offset: look for the transfer leg that may already be recorded there.
    effect(() => {
      const offset = this.offset();
      const date = this.date();
      const direction = this.direction();
      const kind = this.offsetKind();
      untracked(() => {
        this.lookalike.set(null); this.lookupFailed.set(false); this.ackTransfer.set(false);
        if (kind !== 'bank-like' || !offset || !direction || !parseIsoDate(date)) return;
        void this.service.transferLookalike(offset.id, { date, amount: this.line.amount, direction }, this.afterDecimal)
          .then(r => { if (this.offset()?.id === offset.id) this.lookalike.set(r); })
          .catch(() => this.lookupFailed.set(true));
      });
    });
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
      if (this.type() === 'expense') void this.service.getTaxes().then(x => this.taxes.set(x)).catch(() => this.taxes.set([]));
      if (branches.length === 1) await this.onBranch(branches[0]);
    } catch {
      this.loadError.set(true);
    } finally {
      this.loading.set(false);
    }
    this.applyPrefill();
  }

  // ─── A saved rule's prefill (Phase 3C) ────────────────────────────────
  /** What the saved rule could not do here. Shown in the dialog: nothing is dropped silently. */
  readonly prefillNotes = signal<{ key: string; name?: string }[]>([]);
  private prefillDone = false;

  /**
   * Applies the saved rule ONCE, after init() has loaded the branches and both account lists: the type (when this line and this user
   * may use it), the offset account (looked up by id, never by name), the fixed description and the VAT. A later setType never
   * applies it again. Whatever cannot be applied is said in prefillNotes. Nothing is created: the user still confirms.
   */
  private applyPrefill(): void {
    const p = this.data.prefill;
    if (!p || this.prefillDone || this.loadError()) return;
    this.prefillDone = true;
    const K = 'BANKING_OVERVIEW.BANK_RULES.PREFILL.';
    const notes: { key: string; name?: string }[] = [];
    if (p.description) this.note.set(p.description);
    if (!allowedTypes(this.direction(), this.data.privileges).includes(p.type)) {
      notes.push({ key: K + 'TYPE_NOT_ALLOWED' });                       // the dialog keeps its own default type; the rule's account and VAT were for another type
      this.prefillNotes.set(notes);
    } else {
      const before = this.type();
      this.type.set(p.type);
      if (p.type === 'expense' && before !== 'expense' && this.branch() && !this.methods().length) void this.loadMethods();
      const list = p.type === 'expense' ? this.expenseAccounts() : this.journalAccounts();
      const account = list.find(a => a.id === p.offsetAccountId);
      if (account) this.offset.set(account);
      else notes.push({ key: K + (p.type === 'journal' && list.length >= 999 ? 'ACCOUNT_CHECK' : 'ACCOUNT_NOT_FOUND'), name: p.offsetAccountName });
      this.prefillNotes.set(notes);                                      // before the VAT lookup, which may add its own note at once
      if (p.type === 'expense') this.prefillTaxes(p.vatTaxId);
    }
  }

  /** Makes sure the tax list is there for an Expense and applies the rule's VAT (simple taxes only, by id). */
  private prefillTaxes(vatTaxId: string | null): void {
    const apply = (list: TaxOption[]) => {
      if (!vatTaxId) return;
      const tax = list.find(t => t.id === vatTaxId);
      if (tax) this.tax.set(tax);
      else this.prefillNotes.update(n => [...n, { key: 'BANKING_OVERVIEW.BANK_RULES.PREFILL.VAT_NOT_FOUND' }]);
    };
    if (this.taxes().length) { apply(this.taxes()); return; }
    void this.service.getTaxes()
      .then(list => { if (!this.taxes().length) this.taxes.set(list); apply(list); })
      .catch(() => { if (!this.taxes().length) this.taxes.set([]); apply([]); });
  }

  // ─── Handlers ─────────────────────────────────────────────────────────
  setType(t: EntryType): void {
    this.type.set(t);
    this.offset.set(null);
    if (t === 'expense' && !this.taxes().length) void this.service.getTaxes().then(x => this.taxes.set(x)).catch(() => this.taxes.set([]));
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

  onType(t: EntryType): void {
    this.setType(t);
    if (t === 'expense' && this.branch() && !this.methods().length) void this.loadMethods();
  }

  pickDate(iso: string): void { this.date.set(iso); }

  onDate(d: unknown): void {
    this.date.set(d instanceof Date ? toIsoDate(d) : '');
  }

  loadSuppliers = (p: { page: number; pageSize: number; search: string }) => this.service.getSuppliers(p);

  accountLabel = (a: AccountOption) => (a.code ? `${a.code} - ${a.name}` : a.name);
  nameOf = (x: { name: string }) => x.name;
  byId = (a: { id: string }, b: { id: string }) => a?.id === b?.id;
  taxLabel = (t: TaxOption) => `${t.name} (${t.taxPercentage}%)`;

  errorText(e: DraftError): string {
    return this.translate.instant('BANKING_OVERVIEW.CREATE_ENTRY.ERR.' + e);
  }

  // ─── Submit ───────────────────────────────────────────────────────────
  private async confirm(): Promise<boolean> {
    const t = (k: string, p?: Record<string, unknown>) => this.translate.instant('BANKING_OVERVIEW.CREATE_ENTRY.CONFIRM.' + k, p);
    const ref = this.modal.open<ConfirmModalComponent, ConfirmModalData, boolean>(ConfirmModalComponent, {
      size: 'sm',
      data: {
        title: t('TITLE'),
        message: t('MESSAGE', { type: this.translate.instant('BANKING_OVERVIEW.CREATE_ENTRY.TYPE_' + this.type().toUpperCase()), amount: this.currency.transform(this.line.amount), date: this.date() }),
        note: t('NOTE'),
        confirm: t('BUTTON'),
        danger: true,
      },
    });
    return !!(await ref.afterClosed());
  }

  async submit(): Promise<void> {
    // The in-flight lock: a second click (or Enter) while a request runs is ignored.
    if (this.busy() || !this.canSubmit()) return;
    this.busy.set(true);
    try {
      if (!(await this.confirm())) return;
      this.serverError.set('');
      const outcome = await this.service.create(this.draft(), this.afterDecimal);
      if (outcome.kind === 'failed') {
        // The server answered with an error: nothing was written, so the user may fix the form and try again.
        this.serverError.set(presentServerMessage(this.translate, outcome.message) || this.translate.instant('BANKING_OVERVIEW.CREATE_ENTRY.ERR_GENERIC'));
        return;
      }
      // Whatever happens next (even a dismiss), the outcome must not be lost.
      this.ref.setResult(outcome);
      this.ref.close(outcome);
    } finally {
      this.busy.set(false);
    }
  }

  cancel(): void {
    if (this.busy()) return;
    this.ref.close(null);
  }
}
