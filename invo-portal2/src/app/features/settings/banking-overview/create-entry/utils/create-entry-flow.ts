import { computed, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

import { MathUtils } from '@core/math/math-helpers';
import { ModalService } from '@shared/modal/services/modal.service';
import { ToastService } from '@shared/components/toast/services/toast.service';

import { ReconciliationTransaction } from '../../services/banking-overview.types';
import {
  CreateEntryBulkData, CreateEntryDialogData, CreateOutcome, EntryPrivileges, LineState, StatementLine,
} from '../models/create-entry.types';
import { canCreateFor } from './create-entry-rules';
import { kindsFor } from '../payments/utils/payment-entry-rules';
import { CreateEntryService } from '../services/create-entry.service';
import { LineStateStore, occurrenceIndexes } from './create-entry-state';

type Prefill = NonNullable<CreateEntryDialogData['prefill']>;

/** What the host screen knows about the account it is working on. */
export interface FlowBase {
  accountId: string;
  accountName?: string;
  privileges: EntryPrivileges;
  /** Modal: the form's period (dates are restricted to it). */
  period?: { from: string; to: string } | null;
  /** Page: the loaded ledger range (a date outside it is allowed but warned). */
  loadedRange?: { from: string; to: string } | null;
  /** Ledger ids already on screen. */
  knownIds: ReadonlySet<string>;
}

/** Everything that differs between the modal and the file page. */
export interface FlowHost<R> {
  /** The current "Not in books" rows. Read inside a computed, so it must read signals. */
  rows: () => readonly R[];
  toLine: (row: R) => StatementLine;
  base: () => FlowBase;
  /** The REAL ledger row, as soon as it exists. */
  onCreated: (row: ReconciliationTransaction) => void | Promise<void>;
  /** Once, after a create / bulk run / check finished and at least one entry was confirmed. */
  afterCreated?: () => void | Promise<void>;
}

export interface FlowDeps {
  modal: ModalService;
  service: CreateEntryService;
  toast: ToastService;
  translate: TranslateService;
}

/** A "Not in books" row together with its create state. */
export interface ViewRow<R> {
  /** `key#n`: stable for a given line, used for the selection. */
  id: string;
  row: R;
  line: StatementLine;
  /** Which of the identical lines this is (0 = first). */
  n: number;
  state: LineState | null;
  /** The line may still be created: nothing sent yet, an amount, and the user may create at least one type. */
  canCreate: boolean;
  /** The line may be recorded as a customer / supplier payment (Phase 1B). */
  canPay: boolean;
}

/**
 * The create-entry behaviour shared by the reconciliation modal and the file page: the row view-model, the selection,
 * single and bulk creation, and "Check ledger". The host supplies how a row becomes a statement line and what to do
 * with a created ledger row, so neither screen duplicates this logic.
 */
export class CreateEntryFlow<R> {
  readonly store = new LineStateStore();
  readonly selected = signal<ReadonlySet<string>>(new Set());
  /** One operation at a time: a second click while something is in flight is ignored. */
  readonly busy = signal(false);

  readonly view = computed<ViewRow<R>[]>(() => {
    const rows = this.host.rows();
    const priv = this.host.base().privileges;
    const lines = rows.map(r => this.host.toLine(r));
    const ns = occurrenceIndexes(lines.map(l => l.key));
    return rows.map((row, i) => {
      const line = lines[i];
      const state = this.store.at(line.key, ns[i]);
      return {
        id: `${line.key}#${ns[i]}`, row, line, n: ns[i], state,
        canCreate: !state && line.amount > 0 && canCreateFor(line.direction, priv),
        canPay: !state && line.amount > 0 && kindsFor(line.direction, priv).length > 0,
      };
    });
  });

  readonly creatable = computed(() => this.view().filter(v => v.canCreate));
  readonly selectedRows = computed(() => this.creatable().filter(v => this.selected().has(v.id)));
  readonly allSelected = computed(() => this.creatable().length > 0 && this.selectedRows().length === this.creatable().length);
  readonly createdCount = this.store.createdCount;
  readonly unknownCount = this.store.unknownCount;

  constructor(private host: FlowHost<R>, private deps: FlowDeps) {}

  private t(key: string, params?: Record<string, unknown>): string {
    return this.deps.translate.instant('BANKING_OVERVIEW.CREATE_ENTRY.' + key, params);
  }

  toggle(id: string): void {
    this.selected.update(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  toggleAll(on: boolean): void {
    this.selected.set(on ? new Set(this.creatable().map(v => v.id)) : new Set());
  }

  /** A saved rule's prefill for the dialog this flow opens next. Set only while createOneWithPrefill / createSelectedWithPrefill run. */
  private pending: Prefill | null = null;

  /** Like createOne, with a saved rule's prefill. The user still confirms in the dialog; nothing is created here. */
  async createOneWithPrefill(v: ViewRow<R>, prefill: Prefill): Promise<void> {
    this.pending = prefill;
    try { await this.createOne(v); } finally { this.pending = null; }
  }

  /** Like createSelected, with a saved rule's prefill (type and offset account only). The bulk dialog's review is the confirmation. */
  async createSelectedWithPrefill(prefill: Prefill): Promise<void> {
    this.pending = prefill;
    try { await this.createSelected(); } finally { this.pending = null; }
  }

  /** Single entry: opens the dialog. */
  async createOne(v: ViewRow<R>): Promise<void> {
    if (this.busy() || !v.canCreate) return;
    this.busy.set(true);
    try {
      const { CreateEntryDialogComponent } = await import('../dialog/create-entry-dialog.component');
      const data: CreateEntryDialogData = { line: v.line, ...this.host.base(), prefill: this.pending ?? undefined };
      // Not closeable and no backdrop close: a result must never be lost by an accidental dismiss while a request runs.
      const ref = this.deps.modal.open<any, CreateEntryDialogData, CreateOutcome | null>(CreateEntryDialogComponent, {
        size: 'md', data, closeable: false, closeOnBackdrop: false,
      });
      const outcome = await ref.afterClosed();
      if (!outcome) return;
      const confirmed = await this.apply(v.line, outcome);
      if (confirmed) await this.host.afterCreated?.();
    } finally {
      this.busy.set(false);
    }
  }

  /** Phase 1B: the same line recorded as a customer / supplier payment. Same outcomes, same state, same host callbacks. */
  async createPayment(v: ViewRow<R>): Promise<void> {
    if (this.busy() || !v.canPay) return;
    this.busy.set(true);
    try {
      const { PaymentEntryDialogComponent } = await import('../payments/payment-entry-dialog/payment-entry-dialog.component');
      const data: CreateEntryDialogData = { line: v.line, ...this.host.base() };
      const ref = this.deps.modal.open<any, CreateEntryDialogData, CreateOutcome | null>(PaymentEntryDialogComponent, {
        size: 'lg', data, closeable: false, closeOnBackdrop: false,
      });
      const outcome = await ref.afterClosed();
      if (!outcome) return;
      const confirmed = await this.apply(v.line, outcome);
      if (confirmed) await this.host.afterCreated?.();
    } finally {
      this.busy.set(false);
    }
  }

  /** The ticked lines, through the bulk dialog. */
  async createSelected(): Promise<void> {
    const items = this.selectedRows();
    if (this.busy() || !items.length) return;
    this.busy.set(true);
    try {
      const { CreateEntryBulkComponent } = await import('../bulk/create-entry-bulk.component');
      const pending: Promise<boolean>[] = [];
      const data: CreateEntryBulkData = {
        lines: items.map(i => i.line),
        ...this.host.base(), prefill: this.pending ?? undefined,
        onLineResult: (line, outcome) => { pending.push(this.apply(line, outcome)); },
      };
      const ref = this.deps.modal.open<any, CreateEntryBulkData, void>(CreateEntryBulkComponent, {
        size: 'xl', data, closeable: false, closeOnBackdrop: false,
      });
      await ref.afterClosed();
      const confirmed = (await Promise.all(pending)).filter(Boolean).length;
      this.selected.set(new Set());
      if (confirmed > 0) await this.host.afterCreated?.();
    } finally {
      this.busy.set(false);
    }
  }

  /** "Check ledger" on a line whose outcome is unknown. Never creates anything. */
  async check(v: ViewRow<R>): Promise<void> {
    const state = v.state;
    if (this.busy() || state?.kind !== 'unknown') return;
    this.busy.set(true);
    try {
      const found = await this.deps.service.checkLedger(state.ctx, this.host.base().knownIds, MathUtils.afterDecimal);
      if (found) {
        this.store.replace(v.line.key, v.n, { kind: 'created', id: found.referenceId || found.id, rowId: found.id });
        await this.host.onCreated(found);
        this.deps.toast.success(this.t('TOAST.CHECK_FOUND'));
        await this.host.afterCreated?.();
      } else {
        // Nothing matches: the user is explicitly allowed to create it again.
        this.store.remove(v.line.key, v.n);
        this.deps.toast.info(this.t('TOAST.CHECK_NOT_FOUND'));
      }
    } catch {
      this.deps.toast.error(this.t('TOAST.CHECK_FAILED'));
    } finally {
      this.busy.set(false);
    }
  }

  /** Records an outcome. Returns true when the server confirmed an entry (created, or created but not found). */
  async apply(line: StatementLine, outcome: CreateOutcome): Promise<boolean> {
    switch (outcome.kind) {
      case 'created':
        this.store.push(line.key, { kind: 'created', id: outcome.id, rowId: outcome.row.id });
        await this.host.onCreated(outcome.row);
        this.deps.toast.success(this.t('TOAST.CREATED'));
        return true;
      case 'not-found':
        this.store.push(line.key, { kind: 'not-found', id: outcome.id, ctx: outcome.ctx });
        this.deps.toast.warning(this.t('TOAST.NOT_FOUND', { id: outcome.id }));
        return true;
      case 'unknown':
        this.store.push(line.key, { kind: 'unknown', ctx: outcome.ctx });
        this.deps.toast.warning(this.t('TOAST.UNKNOWN'));
        return false;
      default:
        return false;
    }
  }
}
