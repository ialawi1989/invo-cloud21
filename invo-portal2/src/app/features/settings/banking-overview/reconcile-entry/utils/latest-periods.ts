import { signal } from '@angular/core';

import { BankingOverviewService } from '../../services/banking-overview.service';
import {
  LatestPeriod, OverviewRowLike, ReconcileByFileEntry, entryFromOverview, entryRoute, resolveEntry,
} from './reconcile-by-file-entry';

/** The account's latest reconciliation period: one existing `getReconcilationList` call (page 1, limit 1, newest first). */
export async function loadLatestPeriod(service: Pick<BankingOverviewService, 'getReconciliationList'>, accountId: string): Promise<LatestPeriod | null> {
  const res = await service.getReconciliationList({ accountId, page: 1, limit: 1 });
  const r = res.list[0];
  return r ? { id: r.id, status: r.status, from: r.from, to: r.to } : null;
}

/**
 * The accounts list's menu data: the latest period of an account is fetched only for the rows the overview cannot decide on its
 * own (an open draft, or a period that has not ended). Reading `entry()` inside a template tracks the signal, so the menu
 * fills in when the answer arrives. A failed look-up leaves the row 'pending' (no entry) and is retried by the next `ensure`.
 */
export class LatestPeriods {
  private readonly map = signal<Readonly<Record<string, LatestPeriod | null>>>({});
  private readonly inflight = new Set<string>();

  constructor(private service: Pick<BankingOverviewService, 'getReconciliationList'>) {}

  /** `undefined` = not loaded. */
  get(accountId: string): LatestPeriod | null | undefined {
    return this.map()[accountId];
  }

  entry(row: OverviewRowLike, canView: boolean, now: number): ReconcileByFileEntry | 'pending' {
    return resolveEntry(row, canView, now, this.get(row.id));
  }

  route(entry: 'open-file-page' | 'open-draft-form', row: OverviewRowLike): string[] {
    return entryRoute(entry, row.id, this.get(row.id));
  }

  /** Loads what the given rows still need. Never throws. */
  async ensure(rows: readonly OverviewRowLike[], canView: boolean, now: number): Promise<void> {
    const todo = rows.filter(r => entryFromOverview(r, canView, now) === 'needs-latest' && !(r.id in this.map()) && !this.inflight.has(r.id));
    await Promise.all(todo.map(async r => {
      this.inflight.add(r.id);
      try {
        const latest = await loadLatestPeriod(this.service, r.id);
        this.map.update(m => ({ ...m, [r.id]: latest }));
      } catch {
        /* stays pending */
      } finally {
        this.inflight.delete(r.id);
      }
    }));
  }

  /** Forget one account (after a period was saved, undone or deleted). */
  invalidate(accountId: string): void {
    this.map.update(m => { const { [accountId]: _gone, ...rest } = m; return rest; });
  }
}
