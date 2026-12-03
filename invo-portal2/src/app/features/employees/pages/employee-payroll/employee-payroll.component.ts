import { WizardStepsComponent, WizardStepItem } from '@shared/components/wizard-steps/wizard-steps.component';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { GosiExemptionsComponent } from '../../components/gosi-exemptions/gosi-exemptions.component';
import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { DateFieldComponent } from '@shared/components/date-field/date-field.component';

import { AuthService } from '@core/auth/services/auth.service';
import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { SearchDropdownComponent } from '@shared/components/dropdown/search-dropdown.component';
import { AlertComponent } from '@shared/components/alert/alert.component';
import { SegmentedToggleComponent, SegmentedToggleOption } from '@shared/components/segmented-toggle/segmented-toggle.component';

import { HrError, describeError } from '../../hr-error';
import { EmployeeFileService, FILE_ENTITY, HrFile } from '../../services/employee-file.service';
import { HrFileAttachmentsComponent, attachmentAccess } from '../../components/hr-file-attachments/hr-file-attachments.component';
import { portalKey } from '../../hr-labels';
import { hrGrantFor } from '../../hr-privilege';
import {
  BankDetails,
  EmployeeLoan,
  EmployeePayrollService,
  PayrollCatalog,
  PayrollRow,
} from '../../services/employee-payroll.service';
import {
  PayrollActor,
  isSubject,
  isValidIban,
  maskIban,
  mayEditBank,
  mayEditLoans,
  mayEditPay,
  mayViewBank,
  mayViewPay,
  splitTotal,
  splitsAreValid,
} from './utils/payroll-rules';

import { ListSkeletonComponent } from '@shared/components/skeleton/list-skeleton/list-skeleton.component';
/**
 * The payroll tab — salary, bank details and loans.
 *
 * ── TWO INDEPENDENTLY GATED PANELS ON ONE SCREEN ─────────────────────────────
 * `viewBank` is NOT implied by `viewPay`. Someone approving a rise has no
 * business seeing the IBAN; someone reconciling a failed transfer has no
 * business seeing the salary. Each panel asks its own question, and the subject
 * reads both and writes neither.
 *
 * ── netBeforeStatutory IS NOT TAKE-HOME PAY ──────────────────────────────────
 * This is the single most likely way this screen misleads someone, so the
 * disclaimer sits against the figure itself and not in a footnote. Gratuity,
 * GOSI and WPS are deliberately unimplemented (open question 3), and the server
 * says so on every row.
 *
 * ── A PAY CHANGE IS A NEW ROW ────────────────────────────────────────────────
 * The button says "Record a pay change", not "Edit salary", because that is
 * what happens: a new effective-dated row, with a required reason. There is no
 * update path on the server and there is none here.
 * ─────────────────────────────────────────────────────────────────────────────
 */
type PayView = 'pay' | 'history' | 'loans' | 'bank';

@Component({
  selector: 'app-employee-payroll',
  standalone: true,
  imports: [ListSkeletonComponent, CommonModule, ReactiveFormsModule, TranslateModule, SearchDropdownComponent, AlertComponent, SegmentedToggleComponent, WizardStepsComponent, DateFieldComponent, GosiExemptionsComponent, HrFileAttachmentsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './employee-payroll.component.html',
  styleUrls: ['./employee-payroll.component.scss'],
})
export class EmployeePayrollComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly service = inject(EmployeePayrollService);
  private readonly fileService = inject(EmployeeFileService);
  private readonly privileges = inject(PrivilegeService);
  private readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder);
  private readonly translate = inject(TranslateService);
  private readonly toast = inject(ToastService);

  /**
   * Employee id when hosted as a section of a record tab (Time & Pay /
   * Performance); otherwise the id comes from the parent route, so direct use still works.
   */
  readonly employeeIdInput = input<string | null>(null, { alias: 'employeeId' });
  private readonly routeId =
    this.route.parent?.snapshot.paramMap.get('id')
    ?? this.route.snapshot.paramMap.get('id')
    ?? '0';
  get employeeId(): string { return this.employeeIdInput() ?? this.routeId; }

  readonly loading = signal(true);
  readonly busy = signal<string | null>(null);
  readonly error = signal<HrError | null>(null);
  /** The pay-change form was submitted at least once: its missing required fields are shown. */
  readonly payTried = signal(false);

  readonly current = signal<PayrollRow | null>(null);
  readonly history = signal<PayrollRow[]>([]);
  /** Bank numbers show their last four digits until someone asks. */
  readonly ibanRevealed = signal(false);
  readonly bank = signal<BankDetails | null>(null);
  readonly loans = signal<EmployeeLoan[]>([]);
  readonly catalog = signal<PayrollCatalog>({
    frequencies: [], paymentMethods: [], changeReasons: [],
    componentTypes: [], calculationMethods: [],
    // Assume the statutory calculations are missing until told otherwise.
    statutoryCalculationsAvailable: false,
  });

  readonly actor = computed<PayrollActor>(() => ({
    actorEmployeeId: (this.auth.currentEmployee as any)?.id ?? null,
    subjectEmployeeId: this.employeeId,
    canViewPay: hrGrantFor(this.privileges, this.auth, 'employeePayrollSecurity', 'viewPay'),
    canEditPay: hrGrantFor(this.privileges, this.auth, 'employeePayrollSecurity', 'editPay'),
    canViewBank: hrGrantFor(this.privileges, this.auth, 'employeePayrollSecurity', 'viewBank'),
    canEditBank: hrGrantFor(this.privileges, this.auth, 'employeePayrollSecurity', 'editBank'),
  }));

  readonly isOwnRecord = computed(() => isSubject(this.actor()));
  readonly canViewPay = computed(() => mayViewPay(this.actor()));
  readonly canEditPay = computed(() => mayEditPay(this.actor()));
  readonly canViewBank = computed(() => mayViewBank(this.actor()));
  readonly canEditBank = computed(() => mayEditBank(this.actor()));
  readonly canEditLoans = computed(() => mayEditLoans(this.actor()));

  // ── Payroll attachments (Current Pay overview) ─────────────────────────
  /** Files hang off the EMPLOYEE, not a pay revision. The subject may view their own; only editPay uploads. */
  readonly payFiles = signal<HrFile[]>([]);
  readonly payFileEntity = FILE_ENTITY.payroll;
  private readonly storageConfigured = signal(false);
  private storageChecked = false;
  readonly payFileAccess = computed(() => attachmentAccess({
    isNew: false,
    featureEnabled: true,
    canView: this.canViewPay(),
    canEdit: this.canEditPay(),
    storageConfigured: this.storageConfigured(),
  }));

  async loadPayFiles(): Promise<void> {
    this.payFiles.set(await this.fileService.list(FILE_ENTITY.payroll, this.employeeId).catch(() => [] as HrFile[]));
  }

  /**
   * Does the current row carry statutory deductions?
   *
   * False on every row today. Read from the row and from the catalogue so the
   * disclaimer disappears on its own the day the calculations land.
   */
  readonly statutoryIncluded = computed(() =>
    this.current()?.statutoryDeductionsIncluded === true
    && this.catalog().statutoryCalculationsAvailable);

  constructor() {
    // Loads once the id is known, and again if the host hands it a different one.
    effect(() => {
      this.employeeId;
      untracked(() => void this.load());
    });
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const catalog = await this.service.catalog().catch(() => this.catalog());
      this.catalog.set(catalog);

      // Each panel loads only what its grant allows, and each failure is
      // contained: a refused bank read must not blank the salary panel, and a
      // refused pay read must not blank the bank panel. That is the same split
      // the server enforces, expressed as separate requests.
      if (this.canViewPay()) {
        if (!this.storageChecked) {
          this.storageChecked = true;
          this.fileService.catalog()
            .then(c => this.storageConfigured.set(c.storageConfigured === true))
            .catch(() => this.storageConfigured.set(false));
        }
        const [current, history, loans, payFiles] = await Promise.all([
          this.service.current(this.employeeId).catch(() => null),
          this.service.history(this.employeeId).catch(() => [] as PayrollRow[]),
          this.service.loans(this.employeeId).catch(() => [] as EmployeeLoan[]),
          this.fileService.list(FILE_ENTITY.payroll, this.employeeId).catch(() => [] as HrFile[]),
        ]);
        this.payFiles.set(payFiles);
        this.current.set(current);
        this.history.set(history);
        this.loans.set(loans);
      }

      if (this.canViewBank()) {
        this.bank.set(await this.service.bankDetails(this.employeeId).catch(() => null));
      }
    } catch (e) {
      this.error.set(describeError(e));
    } finally {
      this.loading.set(false);
    }
  }

  // ─── Recording a pay change ────────────────────────────────────────────

  readonly recording = signal(false);

  /** The page shows one section at a time instead of stacking pay, history, loans and bank details in one scroll. */
  readonly view = signal<PayView>('pay');

  /** The sections this person may see; the segmented control is hidden when there is only one. */
  readonly tabs = computed<SegmentedToggleOption<PayView>[]>(() => {
    const out: SegmentedToggleOption<PayView>[] = [];
    if (this.canViewPay()) {
      out.push({ value: 'pay', label: 'EMPLOYEES.PAYROLL.TAB_OVERVIEW' });
      out.push({ value: 'history', label: 'EMPLOYEES.PAYROLL.HISTORY', count: this.history().length || null });
      out.push({ value: 'loans', label: 'EMPLOYEES.PAYROLL.LOANS', count: this.loans().filter(l => l.isSettled !== true).length || null });
    }
    if (this.canViewBank()) out.push({ value: 'bank', label: 'EMPLOYEES.PAYROLL.BANK' });
    return out;
  });

  /** The chosen section, or the first one available when the chosen one is not (no grant for it). */
  readonly activeView = computed<PayView>(() => {
    const tabs = this.tabs();
    return tabs.some(t => t.value === this.view()) ? this.view() : (tabs[0]?.value ?? 'pay');
  });

  readonly payForm = this.fb.group({
    effectiveFrom: this.fb.control<string | null>(null, Validators.required),
    basicSalary: this.fb.control<number | null>(null, [Validators.required, Validators.min(0)]),
    currency: this.fb.control<string | null>(null, Validators.required),
    payFrequency: this.fb.control<string | null>(null, Validators.required),
    // Required by the server, and the reason the history is worth having.
    changeReason: this.fb.control<string | null>(null, Validators.required),
    changeNote: this.fb.control<string | null>(null),
    paymentMethod: this.fb.control<string | null>(null),
    socialInsuranceApplicable: this.fb.control<boolean>(false),
    wpsEnabled: this.fb.control<boolean>(false),
    gosiNumber: this.fb.control<string | null>(null),
    socialInsuranceRegisteredOn: this.fb.control<string | null>(null),
    components: this.fb.array<any>([]),
  });

  get components(): FormArray { return this.payForm.controls.components as FormArray; }

  private componentGroup(c?: any) {
    return this.fb.group({
      type: this.fb.control<string | null>(c?.type ?? null, Validators.required),
      amount: this.fb.control<number | null>(c?.amount ?? null),
      // `PercentOfBasic` means 25 for 25%, never 0.25 — the two conventions are
      // equally common and mixing them is a factor-of-100 error in someone's pay.
      calculation: this.fb.control<string>(c?.calculation ?? 'Fixed'),
      isRecurring: this.fb.control<boolean>(c?.isRecurring ?? true),
      effectiveFrom: this.fb.control<string | null>(c?.effectiveFrom ?? null),
      effectiveTo: this.fb.control<string | null>(c?.effectiveTo ?? null),
    });
  }

  addComponent(): void { this.components.push(this.componentGroup()); }
  removeComponent(i: number): void { this.components.removeAt(i); }

  /**
   * Start a pay change.
   *
   * Seeded from the row currently in force — a change is nearly always a
   * variation on what is there, and retyping the components invites errors. The
   * effective date and the reason are deliberately left blank: they are the two
   * things that must be a decision, not a default.
   */
  /** No pay row exists yet (not even a scheduled one): this is the employee's first pay, so there is no change to give a reason for. */
  readonly isFirstPay = computed(() => !this.current() && this.history().length === 0);

  startRecordChange(): void {
    const c = this.current();
    this.payForm.reset({
      effectiveFrom: null,
      basicSalary: c?.basicSalary ?? null,
      currency: c?.currency ?? null,
      payFrequency: c?.payFrequency ?? null,
      // The first pay needs no reason from the user: the backend requires one, and this is it.
      changeReason: this.isFirstPay() ? 'InitialSetup' : null,
      changeNote: null,
      paymentMethod: c?.paymentMethod ?? null,
      socialInsuranceApplicable: c?.socialInsuranceApplicable ?? false,
      wpsEnabled: c?.wpsEnabled ?? false,
      gosiNumber: c?.gosiNumber ?? null,
      socialInsuranceRegisteredOn: c?.socialInsuranceRegisteredOn ?? null,
    });
    this.components.clear();
    (c?.components ?? []).forEach(x => this.components.push(this.componentGroup(x)));
    this.error.set(null);
    this.payTried.set(false);
    this.payStep.set(0);
    this.recording.set(true);
    this.scrollToPayForm();
  }

  // ── "Record a pay change" as four short steps ───────────────────────────
  readonly payStepItems: WizardStepItem[] = [
    { key: 'pay', label: 'EMPLOYEES.PAYROLL.STEP_PAY' },
    { key: 'components', label: 'EMPLOYEES.PAYROLL.COMPONENTS' },
    { key: 'insurance', label: 'EMPLOYEES.PAYROLL.CARD_SOCIAL_INSURANCE' },
    { key: 'review', label: 'EMPLOYEES.PAYROLL.STEP_REVIEW' },
  ];
  readonly lastStep = 3;
  readonly payStep = signal(0);

  /** The required fields of step 1; the rest of the form has nothing mandatory until the server sees it. */
  private firstStepValid(): boolean {
    const names = ['effectiveFrom', 'basicSalary', 'currency', 'payFrequency', ...(this.isFirstPay() ? [] : ['changeReason'])];
    return names.every(n => this.payForm.get(n)?.valid);
  }

  private readonly host = inject(ElementRef<HTMLElement>);

  /** Brings the pay-change form into view: it opens below the figures, which can be off-screen. */
  private scrollToPayForm(): void {
    setTimeout(() => {
      const el = (this.host.nativeElement as HTMLElement).querySelector('form.pay-form') as HTMLElement | null;
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  nextStep(): void {
    if (this.payStep() === 0 && !this.firstStepValid()) {
      this.payTried.set(true);
      this.payForm.markAllAsTouched();
      return;
    }
    if (this.payStep() === 1 && this.components.invalid) {
      this.components.markAllAsTouched();
      return;
    }
    this.payStep.update(s => Math.min(this.lastStep, s + 1));
    this.scrollToPayForm();
  }

  prevStep(): void { this.payStep.update(s => Math.max(0, s - 1)); this.scrollToPayForm(); }

  /** Enter inside a field moves to the next step; only the last step saves. */
  onPayEnter(): void {
    if (this.payStep() < this.lastStep) this.nextStep();
    else void this.submitPayChange();
  }

  cancelRecord(): void { this.recording.set(false); this.payTried.set(false); this.payStep.set(0); }

  /** A required pay-form field is empty and the form was submitted (or the field touched). */
  showErr(name: string): boolean {
    const c = this.payForm.get(name);
    return !!c && c.invalid && (c.touched || this.payTried());
  }

  async submitPayChange(): Promise<void> {
    if (this.payForm.invalid) {
      this.payTried.set(true);
      this.payForm.markAllAsTouched();
      return;
    }
    this.busy.set('pay');
    this.error.set(null);
    try {
      // No id is ever sent. Every call inserts a new effective-dated row.
      await this.service.recordChange({
        employeeId: this.employeeId,
        ...this.payForm.getRawValue(),
      });
      this.recording.set(false);
      await this.load();
    } catch (e) {
      this.error.set(describeError(e));
    } finally {
      this.busy.set(null);
    }
  }

  async removeRow(row: PayrollRow): Promise<void> {
    this.busy.set(row.id);
    this.error.set(null);
    try {
      await this.service.removeRow(row.id);
      await this.load();
    } catch (e) {
      this.error.set(describeError(e));
    } finally {
      this.busy.set(null);
    }
  }

  // ─── Bank details ──────────────────────────────────────────────────────

  readonly editingBank = signal(false);

  readonly bankForm = this.fb.group({
    bankName: this.fb.control<string | null>(null, Validators.required),
    iban: this.fb.control<string>('', Validators.required),
    swift: this.fb.control<string | null>(null),
    accountHolderName: this.fb.control<string | null>(null),
    splitAccounts: this.fb.array<any>([]),
  });

  get splitAccounts(): FormArray { return this.bankForm.controls.splitAccounts as FormArray; }

  private splitGroup(s?: any) {
    return this.fb.group({
      bankName: this.fb.control<string | null>(s?.bankName ?? null),
      iban: this.fb.control<string>(s?.iban ?? ''),
      percentage: this.fb.control<number | null>(s?.percentage ?? null),
    });
  }

  addSplit(): void { this.splitAccounts.push(this.splitGroup()); this.bankTick.update(n => n + 1); }
  removeSplit(i: number): void { this.splitAccounts.removeAt(i); this.bankTick.update(n => n + 1); }

  /** Bumped on every keystroke in the bank form so the checks re-evaluate. */
  readonly bankTick = signal(0);
  onBankInput(): void { this.bankTick.update(n => n + 1); }

  /**
   * The IBAN check, run as it is typed.
   *
   * A copy of the server's mod-97, and the server's answer still decides — but
   * a transposed character caught before the request is worth far more than one
   * caught after, because the failure is a salary paid into the wrong account.
   *
   * Null while the field is empty, so an untouched form is not shouted at.
   */
  readonly ibanValid = computed(() => {
    this.bankTick();
    const v = this.bankForm.controls.iban.value;
    return !v || !v.trim() ? null : isValidIban(v);
  });

  readonly splitTotal = computed(() => {
    this.bankTick();
    return splitTotal(this.splitAccounts.getRawValue());
  });

  readonly splitsOk = computed(() => {
    this.bankTick();
    return splitsAreValid(this.splitAccounts.getRawValue());
  });

  /** Every split account is itself an IBAN, and every one is worth checking. */
  readonly invalidSplitIbans = computed(() => {
    this.bankTick();
    return this.splitAccounts.getRawValue()
      .map((s: any, i: number) => ({ i, ok: !s?.iban?.trim() || isValidIban(s.iban) }))
      .filter((x: any) => !x.ok)
      .map((x: any) => x.i + 1);
  });

  readonly bankFormValid = computed(() =>
    this.bankForm.valid && this.ibanValid() === true
    && this.splitsOk() && this.invalidSplitIbans().length === 0);

  startEditBank(): void {
    const b = this.bank();
    this.bankForm.reset({
      bankName: b?.bankName ?? null,
      iban: b?.iban ?? '',
      swift: b?.swift ?? null,
      accountHolderName: b?.accountHolderName ?? null,
    });
    this.splitAccounts.clear();
    (b?.splitAccounts ?? []).forEach(s => this.splitAccounts.push(this.splitGroup(s)));
    this.onBankInput();
    this.error.set(null);
    this.editingBank.set(true);
  }

  cancelBank(): void { this.editingBank.set(false); }

  /** What the audit will record about this change: last four only. */
  readonly ibanChangePreview = computed(() => {
    this.bankTick();
    const from = this.bank()?.iban ?? null;
    const to = this.bankForm.controls.iban.value;
    if (!to || (from ?? '') === to) return null;
    return { from: maskIban(from), to: maskIban(to) };
  });

  async submitBank(): Promise<void> {
    if (!this.bankFormValid()) {
      this.bankForm.markAllAsTouched();
      return;
    }
    this.busy.set('bank');
    this.error.set(null);
    try {
      await this.service.saveBankDetails({
        employeeId: this.employeeId,
        ...this.bankForm.getRawValue(),
      });
      this.editingBank.set(false);
      await this.load();
    } catch (e) {
      this.error.set(describeError(e));
    } finally {
      this.busy.set(null);
    }
  }

  // ─── Loans ─────────────────────────────────────────────────────────────

  readonly editingLoan = signal<string | null>(null);

  readonly loanForm = this.fb.group({
    amount: this.fb.control<number | null>(null, [Validators.required, Validators.min(0)]),
    currency: this.fb.control<string | null>(null),
    instalment: this.fb.control<number | null>(null),
    startDate: this.fb.control<string | null>(null),
    repaidAmount: this.fb.control<number | null>(null),
    isSettled: this.fb.control<boolean>(false),
    notes: this.fb.control<string | null>(null),
  });

  startAddLoan(): void {
    this.loanForm.reset({
      amount: null, currency: this.current()?.currency ?? null,
      instalment: null, startDate: null, repaidAmount: null,
      isSettled: false, notes: null,
    });
    this.error.set(null);
    this.editingLoan.set('new');
  }

  startEditLoan(l: EmployeeLoan): void {
    this.loanForm.reset({
      amount: l.amount, currency: l.currency, instalment: l.instalment,
      startDate: l.startDate, repaidAmount: l.repaidAmount,
      isSettled: l.isSettled ?? false, notes: l.notes,
    });
    this.error.set(null);
    this.editingLoan.set(l.id);
  }

  cancelLoan(): void { this.editingLoan.set(null); }

  async submitLoan(): Promise<void> {
    const editing = this.editingLoan();
    if (!editing) return;
    if (this.loanForm.invalid) {
      this.loanForm.markAllAsTouched();
      return;
    }
    this.busy.set(editing);
    this.error.set(null);
    try {
      await this.service.saveLoan({
        ...(editing === 'new' ? {} : { id: editing }),
        employeeId: this.employeeId,
        ...this.loanForm.getRawValue(),
      });
      this.editingLoan.set(null);
      await this.load();
    } catch (e) {
      this.error.set(describeError(e));
    } finally {
      this.busy.set(null);
    }
  }

  // ─── Display helpers ───────────────────────────────────────────────────

  /**
   * A money figure, at the currency's own precision.
   *
   * BHD, KWD and OMR are three-decimal currencies. Rounding to two in a
   * three-decimal currency is wrong on every payslip, and accounting notices
   * long before engineering does — so the decimals come from the currency, not
   * from a hardcoded 2.
   *
   * `| mycurrency` is not used here because it formats in the COMPANY's
   * currency, and a salary carries its own.
   */
  money(value: number | null, currency: string | null): string {
    if (value === null) return '—';
    const decimals = THREE_DECIMAL.has(String(currency ?? '').toUpperCase()) ? 3 : 2;
    return `${value.toFixed(decimals)}${currency ? ' ' + currency : ''}`;
  }

  frequencyLabel(key: string | null): string {
    const found = this.catalog().frequencies.find(f => f.key === key);
    return found?.labelKey ? portalKey(found.labelKey) : (key ?? '');
  }

  reasonLabel(key: string | null): string {
    const found = this.catalog().changeReasons.find(r => r.key === key);
    return found?.labelKey ? portalKey(found.labelKey) : (key ?? '');
  }

  componentLabel(key: string | null): string {
    const found = this.catalog().componentTypes.find(c => c.key === key);
    return found?.labelKey ? portalKey(found.labelKey) : (key ?? '');
  }

  methodLabel(key: string | null): string {
    const found = this.catalog().paymentMethods.find(m => m.key === key);
    return found?.labelKey ? portalKey(found.labelKey) : (key ?? '');
  }

  /** Does the chosen payment method need bank details at all? */
  readonly methodNeedsBank = computed(() => {
    const key = this.current()?.paymentMethod;
    const found = this.catalog().paymentMethods.find(m => m.key === key);
    return found ? found.needsBank === true : null;
  });

  maskIban = maskIban;

  // ── Bank accounts shown as rows that open ───────────────────────────────
  /** Which account rows are open (`main`, `s0`, `s1`...). Replaced, never mutated, so a signal sees the change. */
  private readonly openBank = signal<ReadonlySet<string>>(new Set(['main']));
  isBankOpen(key: string): boolean { return this.openBank().has(key); }
  toggleBank(key: string): void {
    this.openBank.update(s => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; });
  }

  /** Copies the full value (the viewer already holds the viewBank grant) and says so. */
  async copyText(value: string | null | undefined): Promise<void> {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      this.toast.success('EMPLOYEES.PAYROLL.COPIED');
    } catch {
      this.toast.error('COMMON.OPS', this.translate.instant('EMPLOYEES.PAYROLL.COPY_FAILED'));
    }
  }

  optionKey = (o: { key: string }) => o.key;
  optionName = (o: { key: string; labelKey?: string }) =>
    o?.labelKey ? this.translate.instant(portalKey(o.labelKey)) : String(o?.key ?? '');
  optionMatches = (a: any, b: any) => (a?.key ?? a) === (b?.key ?? b);

  /** `Fixed` / `PercentOfBasic` arrive as bare strings, not descriptors. */
  readonly calculationOptions = computed(() =>
    this.catalog().calculationMethods.map(key => ({
      key,
      labelKey: `EMPLOYEES.PAYROLL.CALC.${key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase()}`,
    })));

  trackRow = (_: number, r: PayrollRow) => r.id;
  trackLoan = (_: number, l: EmployeeLoan) => l.id;
  trackIndex = (i: number) => i;
}

/** Three-decimal currencies, copied from the server's `currencyDecimals`. */
const THREE_DECIMAL = new Set(['BHD', 'KWD', 'OMR', 'TND', 'IQD', 'JOD', 'LYD']);
