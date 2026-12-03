import { Injectable, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ApiService } from '@core/http';

import { BankingOverviewService } from '../../services/banking-overview.service';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import {
  AccountOption, BranchOption, CheckContext, CreateOutcome, EntryDirection, EntryDraft, EntryType, LockInfo,
  PaymentMethodOption, SupplierOption, TaxOption,
} from '../models/create-entry.types';
import {
  addDays, buildExpensePayload, buildJournalPayload, findByAttributes, findTransferLookalike, pickCreatedRow, sanitizeReference,
} from '../utils/create-entry-rules';

/** pg numerics can arrive as strings; null / '' / non-finite become 0 (same semantics as the banking service's own helper). */
const toNum = (v: unknown): number => {
  if (v == null || v === '') return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** A ledger day can hold many rows; this is far above any real day and below the server's own cap (100000). */
const DAY_LIMIT = 5000;

/** Gateway statuses: the request may have reached the server and been committed. */
const UNCERTAIN_STATUSES = new Set([0, 408, 502, 503, 504]);

/**
 * Sorts a failed write into the two cases the UI must never mix up:
 *  - the server ANSWERED with an error → `failed` with the server's own message (nothing was written);
 *  - there is no usable answer (network, timeout, gateway) → `unknown`: the entry may exist.
 */
export function classifyHttpError(e: unknown): { kind: 'failed'; message: string } | { kind: 'unknown' } {
  if (e instanceof HttpErrorResponse) {
    if (UNCERTAIN_STATUSES.has(e.status)) return { kind: 'unknown' };
    return { kind: 'failed', message: messageOf(e.error) || e.message || '' };
  }
  const name = (e as { name?: string } | null)?.name;
  if (name === 'TimeoutError' || name === 'AbortError') return { kind: 'unknown' };
  return { kind: 'failed', message: messageOf((e as { error?: unknown } | null)?.error) || (e as Error | null)?.message || '' };
}

function messageOf(body: unknown): string {
  if (!body) return '';
  if (typeof body === 'string') return body;
  const b = body as { msg?: unknown; message?: unknown; error?: unknown };
  const first = b.msg ?? b.message ?? (typeof b.error === 'string' ? b.error : (b.error as { message?: unknown } | undefined)?.message);
  return typeof first === 'string' ? first : '';
}

/** The account a payment method posts to at a branch: the branch's own account, else the method's default. */
export function resolveMethodAccount(detail: { accountId?: string | null; branchesAccounts?: { branchId?: string; accountId?: string }[] | null } | null | undefined, branchId: string): string | null {
  const own = Array.isArray(detail?.branchesAccounts) ? detail!.branchesAccounts!.find(b => b?.branchId === branchId)?.accountId : null;
  return own || detail?.accountId || null;
}

/**
 * The "Create entry" API. It talks to `ApiService` directly and reuses the exact endpoints and request shapes of the
 * Expense and Manual Journal screens; nothing here changes an existing service or endpoint.
 *
 *   GET  accounts/getExpenseNumber        POST accounts/saveExpense
 *   POST accounts/saveManualJournal       POST accounts/getMiniPaymentMethodList
 *   GET  accounts/getPaymentMethod/:id    POST company/transactionsDate
 *   POST accounts/getReconcilationsRecords (via BankingOverviewService.getTransactions) for the look-ups
 */
@Injectable({ providedIn: 'root' })
export class CreateEntryService {
  private api = inject(ApiService);
  private banking = inject(BankingOverviewService);

  private methodDetails = new Map<string, Promise<{ accountId?: string | null; branchesAccounts?: { branchId?: string; accountId?: string }[] | null } | null>>();

  // ─── Lookups ─────────────────────────────────────────────────────────

  async getBranches(): Promise<BranchOption[]> {
    const res = await this.api.request<any>(this.api.post('branch/getBranches/', { page: 1, limit: 1000, searchTerm: '', sortBy: {} }));
    const list: any[] = Array.isArray(res?.data?.list) ? res.data.list : [];
    return list.map(b => ({ id: String(b.id), name: String(b.name ?? '') }));
  }

  /** Offset accounts: the expense screen's own list for expenses, the whole chart of accounts for journals. */
  async getAccounts(type: EntryType): Promise<AccountOption[]> {
    const raw: any[] = type === 'expense'
      ? ((await this.api.request<any>(this.api.get('accounts/getExpenseAccounts')))?.data ?? [])
      : ((await this.api.request<any>(this.api.post('accounts/getAccounts/', { page: 1, limit: 999, searchTerm: '', sortBy: {} })))?.data?.list ?? []);
    return (Array.isArray(raw) ? raw : []).map(a => ({
      id: String(a.id), name: String(a.name ?? ''), type: a.type ?? undefined, parentType: a.parentType ?? undefined, code: a.code ?? undefined,
    }));
  }

  /** Simple taxes only: a group tax needs per-tax rows the dialog does not build. */
  async getTaxes(): Promise<TaxOption[]> {
    const res = await this.api.request<any>(this.api.post('accounts/getTaxesList', { page: 1, limit: 999 }));
    const d = res?.data;
    const list: any[] = d?.list ?? (Array.isArray(d) ? d : []);
    return list
      .filter(t => !Array.isArray(t.taxes) || t.taxes.length === 0)
      .map(t => ({ id: String(t.id), name: String(t.name ?? ''), taxPercentage: toNum(t.taxPercentage) }));
  }

  async getSuppliers(p: { page: number; pageSize: number; search: string }): Promise<{ items: SupplierOption[]; hasMore: boolean }> {
    const res = await this.api.request<any>(this.api.post('accounts/getSupplierMiniList', { page: p.page, limit: p.pageSize, searchTerm: p.search, supplierId: null }));
    const list: any[] = res?.data?.list ?? (Array.isArray(res?.data) ? res.data : []);
    return { items: list.map(s => ({ id: String(s.id), name: String(s.name ?? '') })), hasMore: list.length >= p.pageSize };
  }

  async getLock(branchId: string | null): Promise<LockInfo | null> {
    const res = await this.api.request<any>(this.api.post('company/transactionsDate', { branchId: branchId || null }));
    const d = res?.data;
    return d ? { openingBalanceDate: d.openingBalanceDate ?? null, vatPaymentDate: d.vatPaymentDate ?? null } : null;
  }

  async getExpenseNumber(): Promise<string> {
    const res = await this.api.request<any>(this.api.get('accounts/getExpenseNumber/'));
    return String(res?.data?.expenseNumber ?? '');
  }

  private methodDetail(id: string) {
    let p = this.methodDetails.get(id);
    if (!p) {
      p = this.api.request<any>(this.api.get('accounts/getPaymentMethod/' + id)).then(r => r?.data ?? null);
      p.catch(() => this.methodDetails.delete(id));
      this.methodDetails.set(id, p);
    }
    return p;
  }

  /**
   * The payment methods that post to `bankAccountId` at `branchId`. The mini list does not say which account a method
   * uses, so each candidate is read once (`getPaymentMethod/:id`, cached) and resolved with the server's own rule.
   */
  async resolveMethods(branchId: string, bankAccountId: string): Promise<PaymentMethodOption[]> {
    const res = await this.api.request<any>(this.api.post('accounts/getMiniPaymentMethodList', { branchId: branchId || null }));
    const mini: any[] = res?.data?.list ?? [];
    const details = await Promise.allSettled(mini.map(m => this.methodDetail(String(m.id))));
    const out: PaymentMethodOption[] = [];
    mini.forEach((m, i) => {
      const d = details[i];
      if (d.status !== 'fulfilled') return;
      const accountId = resolveMethodAccount(d.value, branchId);
      if (accountId && accountId === bankAccountId) out.push({ id: String(m.id), name: String(m.name ?? ''), type: m.type ?? undefined, accountId });
    });
    return out;
  }

  // ─── Ledger look-ups ─────────────────────────────────────────────────

  /** All open ledger rows of one account on one day (the server adds the day to `toDate`). */
  private async ledgerDay(accountId: string, branchId: string | null, date: string): Promise<ReconciliationTransaction[]> {
    const res = await this.banking.getTransactions({ accountId, branchId, fromDate: date, toDate: date, reconcile: false, sortDirection: 'ASC', page: 1, limit: DAY_LIMIT });
    return res.list;
  }

  /** "Check ledger": is there an entry matching what was sent? Throws when the look-up itself fails. */
  async checkLedger(ctx: CheckContext, knownIds: ReadonlySet<string>, afterDecimal: number): Promise<ReconciliationTransaction | null> {
    const rows = await this.ledgerDay(ctx.accountId, ctx.branchId, ctx.date);
    return findByAttributes(ctx, rows, knownIds, afterDecimal)[0] ?? null;
  }

  /** Open ledger rows of one account over a date span, padded by the transfer window (for the bulk transfer flag). */
  async ledgerSpan(accountId: string, from: string, to: string): Promise<ReconciliationTransaction[]> {
    const res = await this.banking.getTransactions({ accountId, fromDate: addDays(from, -3), toDate: addDays(to, 3), reconcile: false, sortDirection: 'ASC', page: 1, limit: 100000 });
    return res.list;
  }

  /** A transfer leg already recorded on the other account (see `findTransferLookalike`). Throws when the look-up fails. */
  async transferLookalike(offsetAccountId: string, line: { date: string; amount: number; direction: EntryDirection }, afterDecimal: number): Promise<ReconciliationTransaction | null> {
    const res = await this.banking.getTransactions({
      accountId: offsetAccountId, fromDate: addDays(line.date, -3), toDate: addDays(line.date, 3), reconcile: false, sortDirection: 'ASC', page: 1, limit: DAY_LIMIT,
    });
    return findTransferLookalike(line, res.list, afterDecimal);
  }

  // ─── Create ──────────────────────────────────────────────────────────

  private ctxOf(d: EntryDraft): CheckContext {
    return { type: d.type, accountId: d.bankAccountId, branchId: d.branchId, date: d.date, amount: d.amount, direction: d.direction as EntryDirection, reference: sanitizeReference(d.reference) };
  }

  /**
   * Sends ONE entry and reports exactly one of four outcomes. Never retries, never invents a ledger row: the row it
   * returns is the one the ledger itself returned.
   */
  async create(draft: EntryDraft, afterDecimal: number): Promise<CreateOutcome> {
    const ctx = this.ctxOf(draft);
    let id = '';
    try {
      if (draft.type === 'expense') {
        // A fresh number per entry: it is "last + 1", not reserved, so two rows must never share one.
        let expenseNumber: string;
        try {
          expenseNumber = await this.getExpenseNumber();
        } catch (e) {
          const c = classifyHttpError(e);
          return { kind: 'failed', message: c.kind === 'failed' ? c.message : '' };
        }
        const res = await this.api.request<any>(this.api.post('accounts/saveExpense', buildExpensePayload({ ...draft, expenseNumber }, afterDecimal)));
        if (res?.success === false) return { kind: 'failed', message: String(res?.msg ?? res?.message ?? '') };
        id = String(res?.data?.id ?? '');
      } else {
        const res = await this.api.request<any>(this.api.post('accounts/saveManualJournal', buildJournalPayload(draft, afterDecimal)));
        if (res?.success === false) return { kind: 'failed', message: String(res?.msg ?? res?.message ?? '') };
        id = String(res?.data?.id ?? '');
      }
    } catch (e) {
      const c = classifyHttpError(e);
      return c.kind === 'failed' ? c : { kind: 'unknown', ctx };
    }

    // The server said "saved" but gave no id: we cannot look it up by id, so it is the same as an unknown answer.
    if (!id) return { kind: 'unknown', ctx };

    try {
      const rows = await this.ledgerDay(draft.bankAccountId, draft.branchId, draft.date);
      const row = pickCreatedRow(draft.type, id, rows);
      return row ? { kind: 'created', id, row } : { kind: 'not-found', id, ctx };
    } catch {
      return { kind: 'not-found', id, ctx };
    }
  }
}
