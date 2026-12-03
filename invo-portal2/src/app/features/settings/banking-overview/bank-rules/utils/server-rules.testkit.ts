/** A stand-in for the saved-rules server: one list per account, revisions and conflicts as the backend does them. No requests. */
import type { BankRule, RulesEnvelope } from '../models/bank-rules.types';
import type { RemoteLoad, RemoteSave } from '../models/rules-store.types';
import type { RulesRemote } from './server-rules-store';

export class FakeRulesServer implements RulesRemote {
  private lists = new Map<string, RulesEnvelope>();
  /** Answers handed out instead of the real ones, first in first out. */
  nextLoad: RemoteLoad[] = [];
  nextSave: RemoteSave[] = [];
  loads: string[] = [];
  saves: { accountId: string; expectedRev: number; rules: BankRule[] }[] = [];

  constructor(private dp = 3) {}

  /** Rules already on the server (ids are given to those without one). */
  seed(accountId: string, rules: readonly unknown[], rev = 1): void {
    const now = '2026-11-01T00:00:00.000Z';
    const stored = rules.map((r, i) => ({ createdAt: now, updatedAt: now, ...(r as object), id: (r as { id?: string }).id ?? `srv-${i + 1}` }));
    this.lists.set(accountId, { v: 2, rev, dp: this.dp, rules: stored as BankRule[] });
  }

  envelope(accountId: string): RulesEnvelope {
    return structuredClone(this.lists.get(accountId) ?? { v: 2, rev: 0, dp: this.dp, rules: [] });
  }

  /** What the server holds, changed by someone else. */
  put(accountId: string, rules: readonly BankRule[]): void {
    this.lists.set(accountId, { v: 2, rev: this.envelope(accountId).rev + 1, dp: this.dp, rules: structuredClone(rules as BankRule[]) });
  }

  async load(accountId: string): Promise<RemoteLoad> {
    this.loads.push(accountId);
    return this.nextLoad.shift() ?? { kind: 'ok', envelope: this.envelope(accountId) };
  }

  async save(accountId: string, expectedRev: number, rules: readonly BankRule[]): Promise<RemoteSave> {
    this.saves.push({ accountId, expectedRev, rules: structuredClone(rules as BankRule[]) });
    const forced = this.nextSave.shift();
    if (forced) return forced;
    if (expectedRev !== this.envelope(accountId).rev) return { kind: 'conflict', envelope: this.envelope(accountId) };
    this.put(accountId, rules);
    return { kind: 'saved', envelope: this.envelope(accountId) };
  }
}
