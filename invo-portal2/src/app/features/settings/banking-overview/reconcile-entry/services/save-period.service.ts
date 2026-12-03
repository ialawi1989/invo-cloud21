import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/http';

import { classifyHttpError } from '../../create-entry/services/create-entry.service';
import { serverDateToIso } from '../../create-entry/utils/statement-date';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { SaveReconciliationPayload } from '../../services/banking-overview.types';
import { LatestPeriod } from '../utils/reconcile-by-file-entry';

/**
 * How a save ended. The three are never mixed up:
 *  - `failed`: the server ANSWERED with an error; nothing was written; the user may fix it and save again;
 *  - `saved`: the server confirmed. `id` is the new period (looked up, because the create answer carries none) or null when
 *    the look-up found nothing;
 *  - `unknown`: no usable answer (network / timeout). The period may exist: no second save until the list was checked.
 */
export type SaveOutcome =
  | { kind: 'failed'; message: string }
  | { kind: 'saved'; id: string | null }
  | { kind: 'unknown' };

/**
 * Saving a new in-progress period from the file page. It calls the existing `accounts/saveReconciliation` through `ApiService`
 * (a new file: `BankingOverviewService.save` is not used or changed, because it drops the server's message and answers only
 * true or false) and the existing read methods of `BankingOverviewService`.
 */
@Injectable({ providedIn: 'root' })
export class SavePeriodService {
  private api = inject(ApiService);
  private banking = inject(BankingOverviewService);

  /** The server's own suggestion for the start of the new period (`max(to) + 1 day`, else the first unreconciled day). */
  async suggestFrom(accountId: string): Promise<string> {
    return (await this.banking.getReconciliationDate(accountId)).date;
  }

  /** For display only: the server recomputes it when saving. */
  async openingBalance(accountId: string, from: string): Promise<number> {
    const r = await this.banking.getOpeningBalance(accountId, from);
    return Number(r.Debit) || 0;
  }

  async latest(accountId: string): Promise<LatestPeriod | null> {
    const res = await this.banking.getReconciliationList({ accountId, page: 1, limit: 1 });
    const r = res.list[0];
    return r ? { id: r.id, status: r.status, from: r.from, to: r.to } : null;
  }

  /**
   * The period that a save with this `from` created: the newest one, in progress, starting on `from`. The create answer has no id,
   * so this is how the id is found. Null when it is not there (yet).
   */
  async findCreated(accountId: string, from: string): Promise<string | null> {
    const p = await this.latest(accountId);
    return p && p.status === 'in-progress' && serverDateToIso(p.from) === from ? p.id : null;
  }

  /** One save. Never retried here. */
  async save(payload: SaveReconciliationPayload): Promise<SaveOutcome> {
    try {
      const res = await this.api.request<unknown>(this.api.post('accounts/saveReconciliation', payload));
      const body = res as { success?: boolean; msg?: unknown; message?: unknown } | null;
      if (body?.success === false) return { kind: 'failed', message: String(body.msg ?? body.message ?? '') };
    } catch (e) {
      const c = classifyHttpError(e);
      return c.kind === 'failed' ? c : { kind: 'unknown' };
    }
    try {
      return { kind: 'saved', id: await this.findCreated(payload.accountId, String(payload.from)) };
    } catch {
      return { kind: 'saved', id: null };
    }
  }
}
