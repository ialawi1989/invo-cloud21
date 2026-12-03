import { computed, effect, signal, untracked } from '@angular/core';

import { BankingOverviewService } from '../../services/banking-overview.service';
import { DateRange, PeriodLike, SavedHash, overlappingPeriods } from './duplicate-warning.rules';
import { FileHashStore, sha256Hex } from './duplicate-warning.store';

/** One call asks for this many periods of the account (the existing list endpoint, newest first). */
export const PERIOD_LIST_LIMIT = 1000;

export interface DuplicateWatchDeps {
  service: Pick<BankingOverviewService, 'getReconciliationList'>;
  accountId: () => string;
  /** A statement is loaded (the list is only asked for then). */
  hasFile: () => boolean;
  /** The statement's date range; null while the Date order is undecided, when no date can be read, or without a file. */
  range: () => DateRange | null;
  store?: FileHashStore;
  now?: () => Date;
}

/**
 * The duplicate statement warning of one host (the page or the modal). It only INFORMS: it has no way to block or change a save.
 *  - overlaps: periods of the CURRENT account (any status) whose from..to touches the statement's range, inclusive;
 *  - sameFile: this exact file (SHA-256 of its raw bytes) was saved before for the current account, in this browser;
 *  - listFailed: the list call failed. A quiet note, nothing else.
 * Must be created in an injection context (it owns an effect that follows the account).
 */
export class DuplicateWatch {
  private readonly periods = signal<{ account: string; list: PeriodLike[] } | null>(null);
  readonly listFailed = signal(false);
  private readonly hash = signal<string | null>(null);
  private readonly saved = signal(0);
  private readonly store: FileHashStore;
  private seq = 0;
  private fileToken = 0;
  private asked = '';

  constructor(private deps: DuplicateWatchDeps) {
    this.store = deps.store ?? new FileHashStore();
    effect(() => {
      const account = deps.accountId();
      const active = deps.hasFile();
      untracked(() => this.ensure(account, active));
    });
  }

  /** A statement is loaded: the banner may show its small note. */
  readonly hasFile = computed(() => this.deps.hasFile());

  /** Overlapping periods of the current account. Periods read for another account are never shown. */
  readonly overlaps = computed<PeriodLike[]>(() => {
    const p = this.periods();
    return p && p.account === this.deps.accountId() ? overlappingPeriods(this.deps.range(), p.list) : [];
  });

  /** The same file saved earlier for the current account (null when unknown, unsupported or never saved). */
  readonly sameFile = computed<SavedHash | null>(() => {
    this.saved();
    return this.store.find(this.deps.accountId(), this.hash());
  });

  /** The raw file of the statement (null clears it). The hash is computed in the background and is skipped silently when it cannot be. */
  setFile(file: Blob | null): void {
    const token = ++this.fileToken;
    this.hash.set(null);
    if (!file) return;
    void sha256Hex(file).then(h => { if (token === this.fileToken) this.hash.set(h); });
  }

  /** Call ONLY after Save as in-progress succeeded (and its file upload succeeded or was skipped). */
  remember(fileName: string): boolean {
    const hash = this.hash();
    const account = this.deps.accountId();
    if (!hash || !account) return false;
    const ok = this.store.add(account, { hash, name: fileName, savedAt: (this.deps.now?.() ?? new Date()).toISOString() });
    this.saved.update(n => n + 1);
    return ok;
  }

  private ensure(account: string, active: boolean): void {
    if (!account) { this.seq++; this.asked = ''; this.listFailed.set(false); return; }
    if (!active || this.asked === account) return;
    void this.load(account);
  }

  private async load(account: string): Promise<void> {
    const seq = ++this.seq;
    this.asked = account;
    this.listFailed.set(false);
    try {
      const res = await this.deps.service.getReconciliationList({ accountId: account, page: 1, limit: PERIOD_LIST_LIMIT });
      if (seq !== this.seq) return;                                                // another account was chosen meanwhile
      this.periods.set({ account, list: (res?.list ?? []).map(r => ({ id: r.id, from: r.from, to: r.to, status: r.status })) });
    } catch {
      if (seq !== this.seq) return;
      this.asked = '';                                                              // a later change may try again
      this.periods.set(null);
      this.listFailed.set(true);
    }
  }
}
