import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { DatePickerComponent } from '@shared/components/datepicker/date-picker.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';

import { parseIsoDate, toIsoDate } from '../../create-entry/utils/create-entry-rules';
import { serverDateToIso } from '../../create-entry/utils/statement-date';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { presentServerMessage } from '../../services/server-message';
import { LatestPeriod } from '../utils/reconcile-by-file-entry';
import { SavePeriodService } from '../services/save-period.service';
import { keepFileState } from '../../reconciliation-files/utils/reconciliation-files.rules';
import { DuplicateWarningComponent } from '../../duplicate-warning/duplicate-warning.component';
import type { SavedHash } from '../../duplicate-warning/utils/duplicate-warning.rules';
import {
  SaveError, buildSavePayload, rangeMissesPeriod, rowsToSend, splitRows, tickedTotal, validateSave,
} from '../utils/save-period';

export interface SavePeriodDialogData {
  accountId: string;
  accountName?: string;
  /** The ledger rows behind the matched pairs (each once). */
  rows: ReconciliationTransaction[];
  /** Matched pairs whose ledger row could not be found (should be 0). */
  unresolved: number;
  /** The ledger range loaded on the page: matches near the edges of a longer period may be missing from it. */
  loadedRange: { from: string; to: string } | null;
  /** The last date of the statement, when known (`yyyy-MM-dd`). */
  defaultTo: string;
  /** The statement's closing balance (MT940 `:62F:`), when the file has one. */
  closingBalance: number | null;
  /** The uploaded statement (name + size): offers "Keep the statement file". Null/absent: nothing to keep. */
  statementFile?: { name: string; size: number } | null;
  /** This exact file was saved for the account before (a hint shown as a warning; it never blocks the save). */
  sameFile?: SavedHash | null;
}

/** `keepFile`: the user wants the statement stored and it can be (the page sends it after the save). `from`: the new period's start. */
export type SavePeriodResult = { kind: 'saved'; id: string | null; keepFile?: boolean; from?: string };

/**
 * Saves the page's matches as a NEW in-progress reconciliation. The start date is the server's own suggestion and is read-only.
 * Nothing is sent before the user presses Save. One save per press: while it runs the button is off, and when the server gives
 * no answer the period may exist, so a second save is not offered until "Check reconciliations list" was used.
 */
@Component({
  selector: 'app-save-period-dialog',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, MycurrencyPipe, ModalHeaderComponent, ModalFooterComponent, DatePickerComponent, DuplicateWarningComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './save-period-dialog.component.html',
  styleUrl: './save-period-dialog.component.scss',
})
export class SavePeriodDialogComponent {
  data = inject<SavePeriodDialogData>(MODAL_DATA);
  ref = inject<ModalRef<SavePeriodResult | null>>(MODAL_REF);
  private service = inject(SavePeriodService);
  private translate = inject(TranslateService);

  // ─── Form ─────────────────────────────────────────────────────────────
  from = signal<string>('');
  to = signal<string>(this.data.defaultTo);
  closing = signal<number | null>(this.data.closingBalance && this.data.closingBalance > 0 ? this.data.closingBalance : null);
  leaveOutside = signal<boolean>(false);
  keepFile = signal<boolean>(true);
  readonly keep = computed(() => keepFileState(this.data.statementFile ?? null, this.keepFile()));

  // ─── Loaded ───────────────────────────────────────────────────────────
  loading = signal<boolean>(true);
  loadError = signal<boolean>(false);
  openingBalance = signal<number | null>(null);
  latest = signal<LatestPeriod | null>(null);

  // ─── State of the save ────────────────────────────────────────────────
  busy = signal<boolean>(false);
  /** The server's own message after a refused save. */
  serverError = signal<string>('');
  /** `unknown`: no answer, the period may exist. `none-found`: the list was checked and shows nothing, so saving again is allowed. */
  phase = signal<'idle' | 'unknown' | 'none-found'>('idle');
  checkFailed = signal<boolean>(false);

  // ─── Derived ──────────────────────────────────────────────────────────
  readonly split = computed(() => splitRows(this.data.rows, this.from(), this.to() || '9999-12-31'));
  readonly sendRows = computed(() => rowsToSend(this.split(), this.leaveOutside()));
  readonly total = computed(() => tickedTotal(this.sendRows()));
  readonly errors = computed<SaveError[]>(() => validateSave({
    accountId: this.data.accountId, from: this.from(), to: this.to(), closingBalance: this.closing(), rows: this.sendRows(),
  }));
  /** Not blocking: what the server will say itself, shown early. */
  readonly inProgressExists = computed(() => this.latest()?.status === 'in-progress');
  readonly fromInsideLatest = computed(() => {
    const l = this.latest();
    if (!l || l.status === 'in-progress') return false;
    const [a, b] = [serverDateToIso(l.from), serverDateToIso(l.to)];
    return !!this.from() && !!a && !!b && this.from() >= a && this.from() <= b;
  });
  readonly coverageMissing = computed(() => rangeMissesPeriod(this.data.loadedRange, this.from(), this.to()));
  readonly canSave = computed(() =>
    !this.loading() && !this.busy() && !this.loadError() && this.errors().length === 0 && this.phase() !== 'unknown');
  /** Errors worth showing now: "no end date yet" is just an empty field. */
  readonly visibleErrors = computed(() => this.errors().filter(e => e !== 'NO_TO' && e !== 'NO_FROM'));

  readonly toValue = computed(() => parseIsoDate(this.to()));
  readonly toMin = computed(() => parseIsoDate(this.from()));

  constructor() {
    withTranslations('settings/banking-overview');
    void this.init();
  }

  private async init(): Promise<void> {
    try {
      const from = await this.service.suggestFrom(this.data.accountId);
      this.from.set(from);
      const [opening, latest] = await Promise.all([
        this.service.openingBalance(this.data.accountId, from).catch(() => null),
        this.service.latest(this.data.accountId).catch(() => null),
      ]);
      this.openingBalance.set(opening);
      this.latest.set(latest);
    } catch {
      this.loadError.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  onTo(d: unknown): void { this.to.set(d instanceof Date ? toIsoDate(d) : ''); }

  onClosing(v: unknown): void {
    const n = v === '' || v == null ? null : Number(v);
    this.closing.set(n === null || Number.isNaN(n) ? null : n);
  }

  // ─── Save ─────────────────────────────────────────────────────────────
  async save(): Promise<void> {
    // The in-flight lock: a second click while a save runs is ignored.
    if (this.busy() || !this.canSave()) return;
    this.busy.set(true);
    this.serverError.set('');
    try {
      const outcome = await this.service.save(buildSavePayload({
        accountId: this.data.accountId, from: this.from(), to: this.to(), closingBalance: this.closing(), rows: this.sendRows(),
      }));
      if (outcome.kind === 'failed') {
        // The server answered with an error: nothing was written, the user may correct and save again. Its message wins.
        this.serverError.set(presentServerMessage(this.translate, outcome.message));
        return;
      }
      if (outcome.kind === 'unknown') {
        this.phase.set('unknown');
        return;
      }
      const result: SavePeriodResult = { kind: 'saved', id: outcome.id, keepFile: this.keep().willKeep, from: this.from() };
      this.ref.setResult(result);
      this.ref.close(result);
    } finally {
      this.busy.set(false);
    }
  }

  /** After "no answer": look at the reconciliations list before anything can be saved again. Never saves by itself. */
  async checkList(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.checkFailed.set(false);
    try {
      const id = await this.service.findCreated(this.data.accountId, this.from());
      if (id) {
        const result: SavePeriodResult = { kind: 'saved', id, keepFile: this.keep().willKeep, from: this.from() };
        this.ref.setResult(result);
        this.ref.close(result);
        return;
      }
      this.phase.set('none-found');
    } catch {
      this.checkFailed.set(true);
    } finally {
      this.busy.set(false);
    }
  }

  cancel(): void {
    if (this.busy()) return;
    // An unknown save may exist: closing returns it so the page can say so.
    this.ref.close(null);
  }
}
