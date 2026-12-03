import { computed, signal } from '@angular/core';

import { applyImport } from './bank-rules.io';
import { BankRulesStore, RulesScope, StoreResult } from './bank-rules.store';
import { BankRule, LIMITS, RulesEnvelope } from '../models/bank-rules.types';
import type { RemoteLoad, RemoteSave, RulesStore, ServerRuleIssue } from '../models/rules-store.types';
import { markLocalRulesAnswered, pendingLocalRules } from './local-rules-import';
import { readEnvelope } from './read-envelope';

// ────────────────────────────────────────────────────────────────────
// The rules of one COMPANY + BANK ACCOUNT, saved on the server and shared by everyone who works on that account.
//
// The server is the source of truth. A local copy (key without the employee) is kept only to SHOW the rules when the server cannot be
// reached; nothing can be changed then. Nothing is ever overwritten silently: a stale save is a conflict that loads the current rules;
// an unanswered save is "unknown" until checked; rules this browser cannot read make the account read-only.
//
// A change is built by the 3A store itself, on a throw-away in-memory copy, so the same validation applies before anything is sent.
// ────────────────────────────────────────────────────────────────────

export interface RulesRemote {
  load(accountId: string): Promise<RemoteLoad>;
  save(accountId: string, expectedRev: number, rules: readonly BankRule[]): Promise<RemoteSave>;
}

export interface ServerRulesStoreOptions {
  scope: () => RulesScope;
  dp: () => number;
  api: RulesRemote;
  storage?: () => Storage | null;
  now?: () => Date;
  newId?: () => string;
}

export type ServerStatus = 'idle' | 'loading' | 'ready' | 'offline' | 'refused';
export type CheckOutcome = 'saved' | 'not-saved' | 'changed' | 'no-answer';
export interface ShownServerIssue { position: number; name: string; field: string; code: string }

const PREFIX = 'invo:bank-rules:v2:';
const NO_INFO = { dropped: 0, corrupt: false, unsupported: false };

const defaultStorage = (): Storage | null => {
  try { return globalThis.localStorage ?? null; } catch { return null; }
};
let counter = 0;
const defaultId = (): string => {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return c?.randomUUID ? c.randomUUID() : `r${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;
};

/** What makes two lists "the same rules": everything except the dates. */
const fingerprint = (rules: readonly BankRule[]): string => JSON.stringify(rules.map(r => [
  r.id, r.name, r.enabled,
  r.match.mode, r.match.text, r.match.reference?.mode ?? null, r.match.reference?.text ?? null, r.match.side, r.match.minMinor, r.match.maxMinor,
  r.action.type, r.action.offsetAccount.id, r.action.offsetAccount.name, r.action.offsetAccount.code ?? null, r.action.description, r.action.vatTaxId,
]));

class Scratch implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}

export class ServerRulesStore implements RulesStore {
  readonly rules = signal<BankRule[]>([]);
  readonly rev = signal(0);
  /** Always false: a change the server did not take is never shown as applied. */
  readonly notSaved = signal(false);
  readonly rescaled = signal(false);
  readonly migrated = signal(false);
  readonly loadInfo = signal(NO_INFO);

  readonly status = signal<ServerStatus>('idle');
  /** The server's words when it refused to give the rules. */
  readonly refusal = signal('');
  /** Rules in the server's list this app cannot read: while there are any, nothing can be saved. */
  readonly unreadable = signal(0);
  readonly saving = signal(false);
  /** A save that got no answer. */
  readonly pending = signal<{ sent: BankRule[]; expected: number } | null>(null);
  readonly issues = signal<ShownServerIssue[]>([]);
  /** Old rules of this browser waiting for the user's answer. */
  readonly localRules = signal<BankRule[]>([]);
  /** The server saved with other decimals than this screen uses. */
  readonly dpMismatch = signal(false);

  readonly readOnly = computed(() => this.status() !== 'ready' || this.unreadable() > 0 || this.loadInfo().unsupported || this.loadInfo().corrupt
    || this.saving() || this.pending() !== null);
  /** Nothing is known to show: loading or refused (so "no rules" must not be said). */
  readonly blank = computed(() => this.status() === 'loading' || this.status() === 'refused');

  private loadedKey: string | null = null;
  private token = 0;
  private inFlight: Promise<void> | null = null;

  constructor(private opts: ServerRulesStoreOptions) {
    this.syncScope();
  }

  private storage(): Storage | null { try { return (this.opts.storage ?? defaultStorage)(); } catch { return null; } }
  private now = (): Date => this.opts.now?.() ?? new Date();
  private newId = (): string => (this.opts.newId ?? defaultId)();
  private accountId(): string { return String(this.opts.scope().accountId).trim(); }

  /** The key of the local copy: company and bank account, NOT the employee. Null while either is unknown. */
  key(): string | null {
    const s = this.opts.scope();
    const parts = [s.companyId, s.accountId];
    if (parts.some(p => typeof p !== 'string' || !p.trim())) return null;
    return PREFIX + parts.map(p => encodeURIComponent((p as string).trim())).join(':');
  }

  inert(): boolean { return this.key() === null; }

  syncScope(): boolean {
    const key = this.key();
    if (key === this.loadedKey) return false;
    this.loadedKey = key;
    this.reset(key === null ? 'idle' : 'loading');
    if (key !== null) void this.fetch();
    else this.token++;
    return true;
  }

  /** Reads the rules again. A read already under way is not repeated, and nothing is read while a save is. */
  refresh(): Promise<void> {
    if (this.key() === null || this.saving()) return Promise.resolve();
    return this.inFlight ?? this.fetch();
  }

  private reset(status: ServerStatus): void {
    this.rules.set([]);
    this.rev.set(0);
    this.status.set(status);
    this.refusal.set('');
    this.unreadable.set(0);
    this.saving.set(false);
    this.pending.set(null);
    this.issues.set([]);
    this.localRules.set([]);
    this.dpMismatch.set(false);
    this.rescaled.set(false);
    this.loadInfo.set(NO_INFO);
  }

  private fetch(): Promise<void> {
    const mine = ++this.token;
    const key = this.key() as string;
    if (this.status() !== 'ready') this.status.set('loading');
    const run = this.opts.api.load(this.accountId()).then(res => {
      if (mine !== this.token) return;
      this.inFlight = null;
      this.loaded(res, key);
    });
    this.inFlight = run;
    return run;
  }

  private loaded(res: RemoteLoad, key: string): void {
    if (res.kind === 'ok') { this.adopt(res.envelope, key); return; }
    this.localRules.set([]);
    if (res.kind === 'refused') {
      this.rules.set([]);
      this.rev.set(0);
      this.unreadable.set(0);
      this.loadInfo.set(NO_INFO);
      this.refusal.set(res.message);
      this.status.set('refused');
      return;
    }
    // Unreachable: show the copy of what the server last gave, and allow no change.
    let copy: unknown = null;
    try { copy = JSON.parse(this.storage()?.getItem(key) ?? 'null'); } catch { copy = null; }
    this.show(copy === null ? null : copy as RulesEnvelope);
    this.status.set('offline');
  }

  private show(envelope: RulesEnvelope | null): void {
    const read = envelope ? readEnvelope(envelope, this.opts.dp(), this.now().toISOString(), this.newId) : null;
    this.rules.set(read?.rules ?? []);
    this.rev.set(read?.rev ?? 0);
    this.unreadable.set(read?.unreadable ?? 0);
    this.rescaled.set(!!read?.rescaled);
    // `dropped` stays 0: the 3A notice says rules were left out; here they are still on the server, and `unreadable` says so.
    this.loadInfo.set({ dropped: 0, corrupt: !!read?.corrupt, unsupported: !!read?.unsupported });
  }

  /** The server's envelope becomes what is shown, and the local copy. */
  private adopt(envelope: RulesEnvelope, key: string): void {
    this.show(envelope);
    this.refusal.set('');
    this.status.set('ready');
    try { this.storage()?.setItem(key, JSON.stringify(envelope)); } catch { /* no local copy: harmless */ }
    this.localRules.set(this.unreadable() || this.loadInfo().unsupported || this.loadInfo().corrupt ? [] : pendingLocalRules(this.importDeps()));
  }

  ackRescaled(): void { this.rescaled.set(false); }
  /** Another tab's local storage says nothing about the server. */
  handleStorageEvent(_e: { key: string | null }): boolean { return false; }

  // ─── Changes ─────────────────────────────────────────────────────────

  private change(op: (scratch: BankRulesStore) => StoreResult): StoreResult | Promise<StoreResult> {
    if (this.key() === null) return { ok: false, reason: 'INERT' };
    if (this.syncScope()) return { ok: false, reason: 'SCOPE_CHANGED' };
    if (this.readOnly()) return { ok: false, reason: 'READ_ONLY' };

    const scope: RulesScope = { companyId: 's', employeeId: 's', accountId: 's' };
    const memory = new Scratch();
    memory.setItem('invo:bank-rules:v2:s:s:s', JSON.stringify({ v: 2, rev: this.rev(), dp: this.opts.dp(), rules: this.rules() }));
    const scratch = new BankRulesStore({ scope: () => scope, dp: this.opts.dp, storage: () => memory, now: this.now, newId: this.newId });
    const built = op(scratch);
    if (!built.ok) return built;                                   // refused here: nothing is sent
    const next = scratch.rules();
    if (fingerprint(next) === fingerprint(this.rules())) return built;
    return this.send(next, built);
  }

  private async send(next: BankRule[], built: StoreResult & { ok: true }): Promise<StoreResult> {
    const key = this.key() as string;
    const mine = ++this.token;                                     // a read under way must not overwrite the answer
    this.inFlight = null;
    const expected = this.rev();
    this.saving.set(true);
    this.issues.set([]);
    const res = await this.opts.api.save(this.accountId(), expected, next);
    if (mine !== this.token || key !== this.key()) return { ok: false, reason: 'SCOPE_CHANGED' };
    this.saving.set(false);
    switch (res.kind) {
      case 'saved':
        this.adopt(res.envelope, key);
        this.dpMismatch.set(res.envelope.dp !== this.opts.dp());
        return built;
      case 'conflict':
        this.adopt(res.envelope, key);
        return { ok: false, reason: 'CONFLICT' };
      case 'invalid':
        this.issues.set(res.issues.map((i: ServerRuleIssue) => ({ position: i.index + 1, name: next[i.index]?.name ?? '', field: String(i.field), code: String(i.code) })));
        this.refusal.set(res.message);
        return { ok: false, reason: 'SERVER_INVALID' };
      case 'refused':
        this.refusal.set(res.message);
        return { ok: false, reason: 'REFUSED' };
      case 'unreachable':
        this.status.set('offline');
        return { ok: false, reason: 'UNREACHABLE' };
      default:
        this.pending.set({ sent: next, expected });
        return { ok: false, reason: 'UNKNOWN' };
    }
  }

  /** After an unanswered save: ask the server what it holds now. Never sends the change again. */
  async check(): Promise<CheckOutcome> {
    const pending = this.pending();
    const key = this.key();
    if (!pending || key === null) return 'no-answer';
    const mine = ++this.token;
    const res = await this.opts.api.load(this.accountId());
    if (mine !== this.token || res.kind !== 'ok') return 'no-answer';
    this.pending.set(null);
    this.adopt(res.envelope, key);
    if (res.envelope.rev === pending.expected) return 'not-saved';
    return res.envelope.rev === pending.expected + 1 && fingerprint(this.rules()) === fingerprint(pending.sent) ? 'saved' : 'changed';
  }

  add(input: unknown) { return this.change(s => s.add(input)); }
  update(id: string, input: unknown) { return this.change(s => s.update(id, input)); }
  remove(id: string) { return this.change(s => s.remove(id)); }
  move(id: string, delta: -1 | 1) { return this.change(s => s.move(id, delta)); }
  setEnabled(id: string, enabled: boolean) { return this.change(s => s.setEnabled(id, enabled)); }
  replaceAll(list: readonly unknown[]) { return this.change(s => s.replaceAll(list)); }

  // ─── Old rules of this browser ───────────────────────────────────────

  private importDeps() {
    return { scope: this.opts.scope, dp: this.opts.dp, storage: () => this.storage(), now: this.now, newId: this.newId };
  }

  /** The user's choice to bring the old rules in: appended after the server's (the server's keep their priority). */
  async importLocal(): Promise<{ result: StoreResult; added: number; overflow: number }> {
    const plan = applyImport(this.rules(), this.localRules(), 'merge');
    const added = Math.min(this.localRules().length, LIMITS.MAX_RULES - this.rules().length);
    const deps = this.importDeps();
    const result = await this.replaceAll(plan.rules);
    if (result.ok) { markLocalRulesAnswered(deps); this.localRules.set([]); }
    return { result, added: result.ok ? added : 0, overflow: plan.overflow };
  }

  skipLocal(): void {
    markLocalRulesAnswered(this.importDeps());
    this.localRules.set([]);
  }
}
