import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { MathUtils } from '@core/math/math-helpers';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { MynumberPipe } from '@core/pipes/mynumber.pipe';
import { DatePickerComponent } from '@shared/components/datepicker/date-picker.component';
import { SearchDropdownComponent } from '@shared/components/dropdown/search-dropdown.component';
import { SegmentedToggleComponent, SegmentedToggleOption } from '@shared/components/segmented-toggle/segmented-toggle.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ConfirmModalComponent, ConfirmModalData } from '@shared/modal/demo/confirm-modal.component';
import { ModalRef, ModalService } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';

import { presentServerMessage } from '../../../services/server-message';
import { CreateEntryService } from '../../services/create-entry.service';
import { BranchOption, CreateEntryDialogData, CreateOutcome, LockInfo, SupplierOption } from '../../models/create-entry.types';
import { initialReference, parseIsoDate, roundTo, sanitizeReference, toIsoDate } from '../../utils/create-entry-rules';
import {
  autoAllocate, bankChargeAllowed, grossAmount, kindsFor, paymentWarnings, sumAllocations, usableMethods, validatePayment,
} from '../utils/payment-entry-rules';
import { PaymentEntryService } from '../services/payment-entry.service';
import { Allocation, OpenDocument, PartyOption, PaymentDraft, PaymentError, PaymentKind, PaymentMethodChoice } from '../models/payment-entry.types';

/**
 * "Record payment" for ONE "Not in books" statement line: a customer payment on invoices (money in) or a supplier payment
 * on bills (money out). Pre-filled from the line; the user picks the branch, the customer / supplier, the method that posts
 * to the bank account, and how the money is split across the open documents. The payment is written to the ledger
 * IMMEDIATELY, so nothing is sent before an explicit confirmation, and the dialog only closes with an outcome the server
 * confirmed (or could not confirm): a plain server error (for example "Invalid Payment Amount") keeps it open.
 */
@Component({
  selector: 'app-payment-entry-dialog',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslateModule, MycurrencyPipe, MynumberPipe,
    ModalHeaderComponent, ModalFooterComponent, SearchDropdownComponent, SegmentedToggleComponent, DatePickerComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MycurrencyPipe],
  templateUrl: './payment-entry-dialog.component.html',
  styleUrls: ['../../dialog/create-entry-dialog.component.scss', './payment-entry-dialog.component.scss'],
})
export class PaymentEntryDialogComponent {
  data = inject<CreateEntryDialogData>(MODAL_DATA);
  ref = inject<ModalRef<CreateOutcome | null>>(MODAL_REF);
  private service = inject(PaymentEntryService);
  private entries = inject(CreateEntryService);
  private modal = inject(ModalService);
  private translate = inject(TranslateService);
  private currency = inject(MycurrencyPipe);

  readonly line = this.data.line;
  readonly dateChoices = this.line.dateChoices ?? [];
  readonly afterDecimal = MathUtils.afterDecimal;
  readonly kinds = kindsFor(this.line.direction, this.data.privileges);

  // ─── Form state ───────────────────────────────────────────────────────
  kind = signal<PaymentKind>(this.kinds[0] ?? 'customer');
  date = signal<string>(this.line.date);
  branch = signal<BranchOption | null>(null);
  party = signal<PartyOption | null>(null);
  method = signal<PaymentMethodChoice | null>(null);
  reference = signal<string>(initialReference(this.line.reference, this.line.description));
  bankCharge = signal<number>(0);
  /** Typed amounts per open document. Filled automatically (oldest first) until the user edits one. */
  alloc = signal<Record<string, number>>({});
  private manual = signal<boolean>(false);

  readonly referenceExtracted = !sanitizeReference(this.line.reference) && !!this.reference();

  // ─── Loaded data ──────────────────────────────────────────────────────
  branches = signal<BranchOption[]>([]);
  allMethods = signal<PaymentMethodChoice[]>([]);
  methodsLoading = signal<boolean>(false);
  documents = signal<OpenDocument[]>([]);
  documentsLoading = signal<boolean>(false);
  documentsFailed = signal<boolean>(false);
  lock = signal<LockInfo | null>(null);
  loading = signal<boolean>(true);
  loadError = signal<boolean>(false);

  busy = signal<boolean>(false);
  serverError = signal<string>('');

  // ─── Derived ──────────────────────────────────────────────────────────
  readonly kindOptions = computed<SegmentedToggleOption<PaymentKind>[]>(() => this.kinds.map(k => ({
    value: k,
    label: k === 'customer' ? 'BANKING_OVERVIEW.PAYMENT_ENTRY.KIND_CUSTOMER' : 'BANKING_OVERVIEW.PAYMENT_ENTRY.KIND_SUPPLIER',
  })));

  readonly methods = computed(() => usableMethods(this.allMethods()));
  /** Methods exist for this account, but none is in the company currency. */
  readonly onlyForeignMethods = computed(() => this.allMethods().length > 0 && this.methods().length === 0);
  readonly noMethodForAccount = computed(() => !!this.branch() && !this.methodsLoading() && this.allMethods().length === 0);

  readonly chargeAllowed = computed(() => bankChargeAllowed(this.kind(), this.method()?.type));
  readonly gross = computed(() => grossAmount(this.kind(), this.line.amount, this.chargeAllowed() ? this.bankCharge() : 0, this.method()?.rate ?? 1, this.afterDecimal));
  readonly allocations = computed<Allocation[]>(() => Object.entries(this.alloc()).map(([documentId, amount]) => ({ documentId, amount: Number(amount) || 0 })));
  readonly allocated = computed(() => sumAllocations(this.allocations(), this.afterDecimal));
  readonly remaining = computed(() => roundTo(this.gross() - this.allocated(), this.afterDecimal));

  readonly pickerMin = computed(() => parseIsoDate(this.data.period?.from ?? ''));
  readonly pickerMax = computed(() => parseIsoDate(this.data.period?.to ?? ''));
  readonly dateValue = computed(() => parseIsoDate(this.date()));

  readonly draft = computed<PaymentDraft>(() => ({
    kind: this.kind(),
    date: this.date(),
    branchId: this.branch()?.id ?? '',
    bankAccountId: this.data.accountId,
    partyId: this.party()?.id ?? '',
    paymentMethodId: this.method()?.id ?? '',
    paymentMethodType: this.method()?.type ?? '',
    rate: this.method()?.rate ?? 1,
    statementAmount: this.line.amount,
    bankCharge: this.chargeAllowed() ? (Number(this.bankCharge()) || 0) : 0,
    reference: this.reference(),
    allocations: this.allocations(),
  }));

  readonly errors = computed<PaymentError[]>(() => validatePayment(this.draft(), {
    period: this.data.period ?? null, afterDecimal: this.afterDecimal, documents: this.documents(),
  }));
  readonly warnings = computed(() => paymentWarnings(this.date(), this.lock(), this.data.loadedRange));
  readonly canSubmit = computed(() => !this.loading() && !this.busy() && !this.documentsLoading() && this.errors().length === 0);
  /** What the user sees as errors: not the ones that only mean "not filled in yet". */
  readonly visibleErrors = computed(() => this.errors().filter(e => !['NO_BRANCH', 'NO_PARTY', 'NO_METHOD', 'NO_REFERENCE', 'NO_ALLOCATION', 'NO_DATE'].includes(e)));

  constructor() {
    withTranslations('settings/banking-overview');
    void this.init();

    // Documents are loaded for the chosen party at the chosen branch.
    effect(() => {
      const kind = this.kind();
      const party = this.party();
      const branch = this.branch();
      untracked(() => void this.loadDocuments(kind, party, branch));
    });

    // Until the user edits an amount, the open documents are filled oldest-first with what the payment has to cover.
    effect(() => {
      const docs = this.documents();
      const gross = this.gross();
      untracked(() => {
        if (this.manual()) return;
        const next: Record<string, number> = {};
        for (const a of autoAllocate(docs, gross, this.afterDecimal)) next[a.documentId] = a.amount;
        this.alloc.set(next);
      });
    });
  }

  private async init(): Promise<void> {
    try {
      const branches = await this.entries.getBranches();
      this.branches.set(branches);
      if (branches.length === 1) await this.onBranch(branches[0]);
    } catch {
      this.loadError.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  private async loadDocuments(kind: PaymentKind, party: PartyOption | null, branch: BranchOption | null): Promise<void> {
    this.manual.set(false);
    this.documentsFailed.set(false);
    this.documents.set([]);
    if (!party || !branch) return;
    this.documentsLoading.set(true);
    try {
      const docs = await this.service.getOpenDocuments(kind, party.id, branch.id, this.afterDecimal);
      if (this.kind() === kind && this.party()?.id === party.id && this.branch()?.id === branch.id) this.documents.set(docs);
    } catch {
      this.documentsFailed.set(true);
    } finally {
      this.documentsLoading.set(false);
    }
  }

  // ─── Handlers ─────────────────────────────────────────────────────────
  async onBranch(b: BranchOption | null): Promise<void> {
    this.branch.set(b);
    this.method.set(null);
    this.allMethods.set([]);
    if (!b) return;
    this.lock.set(await this.entries.getLock(b.id).catch(() => this.lock()));
    await this.loadMethods();
  }

  private async loadMethods(): Promise<void> {
    const b = this.branch();
    if (!b) return;
    this.methodsLoading.set(true);
    try {
      const list = await this.service.resolveMethods(this.kind(), b.id, this.data.accountId);
      if (this.branch()?.id !== b.id) return;
      this.allMethods.set(list);
      const usable = usableMethods(list);
      if (usable.length === 1) this.method.set(usable[0]);
    } catch {
      this.allMethods.set([]);
    } finally {
      this.methodsLoading.set(false);
    }
  }

  onKind(k: PaymentKind): void {
    if (k === this.kind()) return;
    this.kind.set(k);
    this.party.set(null);
    this.method.set(null);
    this.bankCharge.set(0);
    this.allMethods.set([]);
    if (this.branch()) void this.loadMethods();
  }

  onMethod(m: PaymentMethodChoice | null): void {
    this.method.set(m);
    if (!bankChargeAllowed(this.kind(), m?.type)) this.bankCharge.set(0);
  }

  onBankCharge(v: unknown): void {
    const n = Number(v);
    this.bankCharge.set(Number.isFinite(n) ? n : 0);
    this.manual.set(false);
  }

  setAllocation(documentId: string, v: unknown): void {
    const n = Number(v);
    this.manual.set(true);
    this.alloc.update(m => ({ ...m, [documentId]: Number.isFinite(n) && n > 0 ? n : 0 }));
  }

  autoFill(): void {
    this.manual.set(false);
    const next: Record<string, number> = {};
    for (const a of autoAllocate(this.documents(), this.gross(), this.afterDecimal)) next[a.documentId] = a.amount;
    this.alloc.set(next);
  }

  pickDate(iso: string): void { this.date.set(iso); }
  onDate(d: unknown): void { this.date.set(d instanceof Date ? toIsoDate(d) : ''); }

  loadParties = (p: { page: number; pageSize: number; search: string }) =>
    (this.kind() === 'customer' ? this.service.getCustomers(p) : this.entries.getSuppliers(p) as Promise<{ items: SupplierOption[]; hasMore: boolean }>);

  nameOf = (x: { name: string }) => x.name;
  byId = (a: { id: string }, b: { id: string }) => a?.id === b?.id;

  errorText(e: PaymentError): string {
    return this.translate.instant('BANKING_OVERVIEW.PAYMENT_ENTRY.ERR.' + e);
  }

  // ─── Submit ───────────────────────────────────────────────────────────
  private async confirm(): Promise<boolean> {
    const t = (k: string, p?: Record<string, unknown>) => this.translate.instant('BANKING_OVERVIEW.PAYMENT_ENTRY.CONFIRM.' + k, p);
    const ref = this.modal.open<ConfirmModalComponent, ConfirmModalData, boolean>(ConfirmModalComponent, {
      size: 'sm',
      data: {
        title: t('TITLE'),
        message: t(this.kind() === 'customer' ? 'MESSAGE_CUSTOMER' : 'MESSAGE_SUPPLIER', {
          amount: this.currency.transform(this.line.amount), date: this.date(), party: this.party()?.name ?? '',
        }),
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
      const outcome = await this.service.create(this.draft(), this.documents(), this.afterDecimal);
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
