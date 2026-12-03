import { ReconciliationListRow } from '../../services/banking-overview.types';

// ────────────────────────────────────────────────────────────────────
// Where "Reconcile by file" goes, decided by the account's LATEST reconciliation period. Pure functions: the screens only
// ask and obey. `initiateDisabled` (reconciliations.component.ts) is not touched; `startNewAllowed` repeats its date rule
// and a spec compares the two on the same inputs.
// ────────────────────────────────────────────────────────────────────

/**
 *  - `open-file-page`: a new period could be started: match the statement, then save a NEW in-progress period (Phase S2);
 *  - `open-draft-form`: the latest period is in progress: reconcile by file inside that draft (its form already has the button);
 *  - `hidden`: not allowed (no privilege, or today is inside the latest reconciled period, or the draft cannot be opened).
 */
export type ReconcileByFileEntry = 'open-file-page' | 'open-draft-form' | 'hidden';

/** What the decision needs from the latest period. */
export type LatestPeriod = Pick<ReconciliationListRow, 'id' | 'status' | 'from' | 'to'>;

/**
 * "A new reconciliation could be started", ignoring the screen's page-1 condition (UI only). Same answer as
 * `!initiateDisabled()`: no period yet, or the latest is not in progress and now is not inside its [from, to]. The dates are read
 * the same way (`new Date(text)`) on purpose, so both rules agree even on their shared quirks.
 */
export function startNewAllowed(latest: LatestPeriod | null, now: number): boolean {
  if (!latest) return true;
  if (latest.status === 'in-progress') return false;
  const from = latest.from ? new Date(latest.from).getTime() : NaN;
  const to = latest.to ? new Date(latest.to).getTime() : NaN;
  if (!Number.isNaN(from) && !Number.isNaN(to) && now >= from && now <= to) return false;
  return true;
}

export function reconcileByFileEntry(canView: boolean, latest: LatestPeriod | null, now: number): ReconcileByFileEntry {
  if (!canView) return 'hidden';
  if (latest?.status === 'in-progress') return latest.id ? 'open-draft-form' : 'hidden';
  return startNewAllowed(latest, now) ? 'open-file-page' : 'hidden';
}

/** The two fields of an overview row that matter here. */
export interface OverviewRowLike {
  id: string;
  hasOpenReconciliation: boolean;
  lastReconciledTo: string | null;
}

/**
 * The decision from the overview row alone, when that is enough:
 *  - an open draft needs its id, and a period that has not ended yet needs its `from`: 'needs-latest';
 *  - never reconciled, or the latest period ended before now: the date rule is false whatever `from` is: decided.
 */
export function entryFromOverview(row: OverviewRowLike, canView: boolean, now: number): ReconcileByFileEntry | 'needs-latest' {
  if (!canView) return 'hidden';
  if (row.hasOpenReconciliation) return 'needs-latest';
  if (!row.lastReconciledTo) return 'open-file-page';
  const to = new Date(row.lastReconciledTo).getTime();
  if (Number.isNaN(to)) return 'needs-latest';
  return now > to ? 'open-file-page' : 'needs-latest';
}

/** Overview row plus the latest period when it had to be fetched (`undefined` = not loaded yet: 'pending'). */
export function resolveEntry(row: OverviewRowLike, canView: boolean, now: number, latest: LatestPeriod | null | undefined): ReconcileByFileEntry | 'pending' {
  const fromRow = entryFromOverview(row, canView, now);
  if (fromRow !== 'needs-latest') return fromRow;
  if (latest === undefined) return 'pending';
  return reconcileByFileEntry(canView, latest, now);
}

/** The router commands for an entry that is not hidden. */
export function entryRoute(entry: 'open-file-page' | 'open-draft-form', accountId: string, latest: LatestPeriod | null | undefined): string[] {
  return entry === 'open-draft-form' && latest
    ? ['/account/banking-overview/reconciliations', accountId, 'form', latest.id]
    : ['/account/banking-overview/file-reconciliation', accountId];
}
