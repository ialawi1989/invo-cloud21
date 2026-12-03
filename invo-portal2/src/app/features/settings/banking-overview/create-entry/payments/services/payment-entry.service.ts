import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/http';

import { BankingOverviewService } from '../../../services/banking-overview.service';
import { ReconciliationTransaction } from '../../../services/banking-overview.types';
import { CheckContext, CreateOutcome, EntryDirection } from '../../models/create-entry.types';
import { classifyHttpError, resolveMethodAccount } from '../../services/create-entry.service';
import { sanitizeReference } from '../../utils/create-entry-rules';
import {
  buildCustomerPaymentPayload, buildSupplierPaymentPayload, checkTypeOf, openBills, openInvoices, pickPaymentRow,
} from '../utils/payment-entry-rules';
import { OpenDocument, PartyOption, PaymentDraft, PaymentKind, PaymentMethodChoice } from '../models/payment-entry.types';

/** A ledger day can hold many rows; this is far above any real day and below the server's own cap (100000). */
const DAY_LIMIT = 5000;

interface MethodDetail { accountId?: string | null; branchesAccounts?: { branchId?: string; accountId?: string }[] | null }

/**
 * The "Record payment" API. It only calls routes the Invoice-payment and Bill-payment screens already use:
 *
 *   GET  accounts/customerInvoices/:customerId/:branchId     GET  accounts/getSupplierBills/:supplierId/:branchId
 *   POST accounts/saveInvoicePayment                          POST accounts/saveBillingPayment
 *   POST accounts/getMiniPaymentMethodList                    GET  accounts/getPaymentMethod/:id
 *   POST accounts/getCustomerMiniList                         (suppliers: the 1A service's getSuppliers)
 *   POST accounts/getReconcilationsRecords                    (via BankingOverviewService.getTransactions, for the look-up)
 */
@Injectable({ providedIn: 'root' })
export class PaymentEntryService {
  private api = inject(ApiService);
  private banking = inject(BankingOverviewService);

  private methodDetails = new Map<string, Promise<MethodDetail | null>>();

  // ─── Lookups ─────────────────────────────────────────────────────────

  async getCustomers(p: { page: number; pageSize: number; search: string }): Promise<{ items: PartyOption[]; hasMore: boolean }> {
    const res = await this.api.request<any>(this.api.post('accounts/getCustomerMiniList', { page: p.page, limit: p.pageSize, searchTerm: p.search, sortBy: {} }));
    const list: any[] = res?.data?.list ?? (Array.isArray(res?.data) ? res.data : []);
    return { items: list.map(c => ({ id: String(c.id), name: String(c.name ?? '') })), hasMore: list.length >= p.pageSize };
  }

  private methodDetail(id: string): Promise<MethodDetail | null> {
    let p = this.methodDetails.get(id);
    if (!p) {
      p = this.api.request<any>(this.api.get('accounts/getPaymentMethod/' + id)).then(r => r?.data ?? null);
      p.catch(() => this.methodDetails.delete(id));
      this.methodDetails.set(id, p);
    }
    return p;
  }

  /**
   * The methods that post to `bankAccountId` at `branchId` (server rule: the branch's own account, else the method's default).
   * The mini list does not say which account a method uses, so each candidate is read once and cached. A bill payment asks
   * for `isBillPayment` methods, as the server's list supports.
   */
  async resolveMethods(kind: PaymentKind, branchId: string, bankAccountId: string): Promise<PaymentMethodChoice[]> {
    const body: Record<string, unknown> = { branchId: branchId || null };
    if (kind === 'supplier') body['isBillPayment'] = true;
    const res = await this.api.request<any>(this.api.post('accounts/getMiniPaymentMethodList', body));
    const mini: any[] = res?.data?.list ?? [];
    const details = await Promise.allSettled(mini.map(m => this.methodDetail(String(m.id))));
    const out: PaymentMethodChoice[] = [];
    mini.forEach((m, i) => {
      const d = details[i];
      if (d.status !== 'fulfilled') return;
      const accountId = resolveMethodAccount(d.value, branchId);
      if (accountId && accountId === bankAccountId) {
        const rate = Number(m.rate);
        out.push({ id: String(m.id), name: String(m.name ?? ''), type: m.type ?? undefined, accountId, rate: Number.isFinite(rate) && rate > 0 ? rate : 1 });
      }
    });
    return out;
  }

  async getOpenDocuments(kind: PaymentKind, partyId: string, branchId: string, afterDecimal: number): Promise<OpenDocument[]> {
    if (kind === 'customer') {
      const res = await this.api.request<any>(this.api.get(`accounts/customerInvoices/${partyId}/${branchId}`));
      return openInvoices(Array.isArray(res?.data) ? res.data : [], afterDecimal);
    }
    const res = await this.api.request<any>(this.api.get(`accounts/getSupplierBills/${partyId}/${branchId}`));
    return openBills(Array.isArray(res?.data) ? res.data : [], branchId, afterDecimal);
  }

  // ─── Ledger look-up ──────────────────────────────────────────────────

  private async ledgerDay(accountId: string, branchId: string, date: string): Promise<ReconciliationTransaction[]> {
    const res = await this.banking.getTransactions({ accountId, branchId, fromDate: date, toDate: date, reconcile: false, sortDirection: 'ASC', page: 1, limit: DAY_LIMIT });
    return res.list;
  }

  private ctxOf(d: PaymentDraft): CheckContext {
    const direction: EntryDirection = d.kind === 'customer' ? 'in' : 'out';
    return { type: checkTypeOf(d.kind), accountId: d.bankAccountId, branchId: d.branchId, date: d.date, amount: d.statementAmount, direction, reference: sanitizeReference(d.reference) };
  }

  // ─── Create ──────────────────────────────────────────────────────────

  /**
   * Sends ONE payment and reports exactly one of four outcomes (same contract as the 1A entries). Never retries, never
   * invents a ledger row: the row it returns is the one the ledger itself returned for the id the server gave back.
   */
  async create(draft: PaymentDraft, documents: readonly OpenDocument[], afterDecimal: number, now: Date = new Date()): Promise<CreateOutcome> {
    const ctx = this.ctxOf(draft);
    let id = '';
    try {
      const url = draft.kind === 'customer' ? 'accounts/saveInvoicePayment' : 'accounts/saveBillingPayment';
      const body = draft.kind === 'customer' ? buildCustomerPaymentPayload(draft, documents, afterDecimal, now) : buildSupplierPaymentPayload(draft, afterDecimal);
      const res = await this.api.request<any>(this.api.post(url, body));
      if (res?.success === false) return { kind: 'failed', message: String(res?.msg ?? res?.message ?? '') };
      id = String(res?.data?.id ?? '');
    } catch (e) {
      const c = classifyHttpError(e);
      return c.kind === 'failed' ? c : { kind: 'unknown', ctx };
    }

    // The server said "saved" but gave no id: we cannot look it up by id, so it is the same as an unknown answer.
    if (!id) return { kind: 'unknown', ctx };

    try {
      const rows = await this.ledgerDay(draft.bankAccountId, draft.branchId, draft.date);
      const row = pickPaymentRow(draft.kind, id, rows);
      return row ? { kind: 'created', id, row } : { kind: 'not-found', id, ctx };
    } catch {
      return { kind: 'not-found', id, ctx };
    }
  }
}
