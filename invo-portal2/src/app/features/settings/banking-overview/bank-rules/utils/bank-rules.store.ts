import { signal } from '@angular/core';

import { upgradeRuleV1 } from './bank-rules.migrate';
import { rescaleRule } from './bank-rules.money';
import { BankRule, LIMITS, RuleIssue, RulesEnvelope } from '../models/bank-rules.types';
import { duplicateWarnings, own, sanitiseRule } from './bank-rules.validate';

// ────────────────────────────────────────────────────────────────────
// The rules of ONE company + employee + bank account, kept in this browser's localStorage under
//   invo:bank-rules:v2:<companyId>:<employeeId>:<bankAccountId>        (each part URL-encoded)
// Schema v2 (Phase 4B) added the reference condition and the word list. Rules saved by v1 under the same key with v1 in it are READ
// and upgraded in memory when no v2 entry exists yet; the v1 entry is never changed, and is removed only after a v2 write succeeded.
// The store is INERT (no read, no write, no rules, no error) while any of the three is unknown.
// Every storage access is guarded. A corrupt envelope reads as "no rules"; a valid envelope with some invalid rules keeps the valid
// ones. Every change re-reads the stored envelope first and compares `rev` with the one this store loaded: another tab that wrote
// meanwhile gives a CONFLICT result (the stored state is loaded, nothing of this change is applied, the caller decides to retry).
// ────────────────────────────────────────────────────────────────────

export interface RulesScope {
  companyId: string | null | undefined;
  employeeId: string | null | undefined;
  accountId: string | null | undefined;
}

export type StoreFailure =
  | 'INERT'                 // company, employee or bank account unknown
  | 'SCOPE_CHANGED'         // the scope is not the one the rules were loaded for: reloaded, nothing applied
  | 'CONFLICT'              // another tab wrote meanwhile: reloaded, nothing applied
  | 'UNSUPPORTED_VERSION'   // stored by a newer version: never overwritten
  | 'NOT_SAVED'             // the browser refused the write (quota, private mode): the change is kept in memory only
  | 'CAP'                   // more than 100 rules
  | 'INVALID'
  | 'READ_ONLY'             // server rules: loading, offline, refused, unreadable rules, or a save under way or unanswered
  | 'REFUSED'               // the server said no
  | 'SERVER_INVALID'        // the server found problems in the rules
  | 'UNREACHABLE'           // the server was not there: nothing saved
  | 'UNKNOWN'               // no answer: it may or may not be saved
  | 'NOT_FOUND';

export type StoreResult =
  | { ok: true; warnings: RuleIssue[]; rule?: BankRule }
  | { ok: false; reason: StoreFailure; issues?: RuleIssue[]; /** NOT_SAVED only: the change IS applied in memory. */ kept?: boolean };

export interface BankRulesStoreOptions {
  scope: () => RulesScope;
  /** The company's decimals now. */
  dp: () => number;
  storage?: () => Storage | null;
  now?: () => Date;
  newId?: () => string;
}

const PREFIX = 'invo:bank-rules:v2:';
const PREFIX_V1 = 'invo:bank-rules:v1:';

const defaultStorage = (): Storage | null => {
  try { return globalThis.localStorage ?? null; } catch { return null; }
};

let counter = 0;
const defaultId = (): string => {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return c?.randomUUID ? c.randomUUID() : `r${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;
};

interface Loaded {
  rules: BankRule[];
  rev: number;
  corrupt: boolean;
  unsupported: boolean;
  dropped: number;
  rescaled: boolean;
  /** The rules were read from a v1 entry and upgraded (nothing was written). */
  migrated?: boolean;
}

export class BankRulesStore {
  /** The rules in priority order (includes changes the browser refused to save, see `notSaved`). */
  readonly rules = signal<BankRule[]>([]);
  readonly rev = signal(0);
  /** The last write was refused by the browser: what is shown is in memory only. */
  readonly notSaved = signal(false);
  /** The stored amount ranges were rescaled to the company's current decimals when loaded (the UI may say so). */
  readonly rescaled = signal(false);
  /** The rules shown came from a v1 entry and were upgraded in memory; the first change writes them as v2. */
  readonly migrated = signal(false);
  /** What loading found: rules dropped as invalid or over the cap, a corrupt envelope, a version this code does not know. */
  readonly loadInfo = signal<{ dropped: number; corrupt: boolean; unsupported: boolean }>({ dropped: 0, corrupt: false, unsupported: false });

  private baseRev = 0;
  private loadedKey: string | null = null;

  constructor(private opts: BankRulesStoreOptions) {
    this.load();
  }

  private storage(): Storage | null { try { return (this.opts.storage ?? defaultStorage)(); } catch { return null; } }
  private now = (): string => (this.opts.now?.() ?? new Date()).toISOString();
  private newId = (): string => (this.opts.newId ?? defaultId)();

  /** The storage key, or null while the company, the employee or the bank account is unknown. */
  key(): string | null {
    const s = this.opts.scope();
    const parts = [s.companyId, s.employeeId, s.accountId];
    if (parts.some(p => typeof p !== 'string' || !p.trim())) return null;
    return PREFIX + parts.map(p => encodeURIComponent((p as string).trim())).join(':');
  }

  /** True while the store does nothing at all. */
  inert(): boolean { return this.key() === null; }

  // ─── Loading ─────────────────────────────────────────────────────────

  private read(key: string): Loaded {
    const dp = this.opts.dp();
    const empty: Loaded = { rules: [], rev: 0, corrupt: false, unsupported: false, dropped: 0, rescaled: false };
    let raw: string | null = null;
    try { raw = this.storage()?.getItem(key) ?? null; } catch { return empty; }
    // No v2 entry yet: the v1 entry of the same scope (if any) is read instead, and upgraded below. It is never written to here.
    let expected = 2;
    if (raw === null) {
      try { raw = this.storage()?.getItem(PREFIX_V1 + key.slice(PREFIX.length)) ?? null; } catch { return empty; }
      expected = 1;
    }
    if (raw === null) return empty;
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { return { ...empty, corrupt: true }; }
    const version = own(parsed, 'v');
    if (typeof version === 'number' && version > expected) return { ...empty, unsupported: true };
    const rev = own(parsed, 'rev');
    const storedDp = own(parsed, 'dp');
    const list = own(parsed, 'rules');
    if (version !== expected || typeof rev !== 'number' || !Number.isSafeInteger(rev) || rev < 0
      || typeof storedDp !== 'number' || !Number.isInteger(storedDp) || storedDp < 0 || storedDp > LIMITS.MAX_DP || !Array.isArray(list)) {
      return { ...empty, corrupt: true };
    }
    const used = new Set<string>();
    let dropped = 0;
    let rules: BankRule[] = [];
    for (const item of list) {
      const res = sanitiseRule(expected === 1 ? upgradeRuleV1(item) : item, { mode: 'storage', now: this.now(), newId: () => this.newId(), usedIds: used });
      if (!res.rule) { dropped++; continue; }
      used.add(res.rule.id);
      rules.push(res.rule);
    }
    if (rules.length > LIMITS.MAX_RULES) { dropped += rules.length - LIMITS.MAX_RULES; rules = rules.slice(0, LIMITS.MAX_RULES); }
    const rescaled = storedDp !== dp;
    if (rescaled) rules = rules.map(r => rescaleRule(r, storedDp, dp));
    return { rules, rev, corrupt: false, unsupported: false, dropped, rescaled, migrated: expected === 1 };
  }

  private apply(l: Loaded): void {
    this.rules.set(l.rules);
    this.rev.set(l.rev);
    this.baseRev = l.rev;
    this.notSaved.set(false);
    this.rescaled.set(l.rescaled);
    this.migrated.set(!!l.migrated);
    this.loadInfo.set({ dropped: l.dropped, corrupt: l.corrupt, unsupported: l.unsupported });
  }

  /** (Re)loads for the current scope. Call it when the account, company or employee changes. */
  load(): void {
    const key = this.key();
    this.loadedKey = key;
    this.apply(key === null ? { rules: [], rev: 0, corrupt: false, unsupported: false, dropped: 0, rescaled: false } : this.read(key));
  }

  /**
   * Reloads when the scope is not the one the rules were loaded for: the bank account became known after the store was created, or the
   * company or the employee changed. Returns true when it reloaded. Cheap when nothing changed.
   */
  syncScope(): boolean {
    if (this.key() === this.loadedKey) return false;
    this.load();
    return true;
  }

  /** The user has seen the "ranges were rescaled" note. */
  ackRescaled(): void { this.rescaled.set(false); }

  // ─── Other tabs ──────────────────────────────────────────────────────

  /** Reacts to a `storage` event: reloads when this store's key changed (or the storage was cleared). Returns true when it reloaded. */
  handleStorageEvent(e: { key: string | null }): boolean {
    const key = this.key();
    if (key === null) return false;
    if (e.key !== null && e.key !== key) return false;
    this.load();
    return true;
  }

  /** Listens for `storage` events on a window; returns the function that stops listening. */
  listen(target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window): () => void {
    const handler = (e: Event) => { this.handleStorageEvent(e as StorageEvent); };
    target.addEventListener('storage', handler);
    return () => target.removeEventListener('storage', handler);
  }

  // ─── Changes ─────────────────────────────────────────────────────────

  private change(build: (rules: BankRule[]) => { rules: BankRule[]; warnings?: RuleIssue[]; rule?: BankRule } | { fail: StoreFailure; issues?: RuleIssue[] }): StoreResult {
    const key = this.key();
    if (key === null) return { ok: false, reason: 'INERT' };
    if (key !== this.loadedKey) { this.load(); return { ok: false, reason: 'SCOPE_CHANGED' }; }
    const fresh = this.read(key);
    if (fresh.unsupported) { this.apply(fresh); return { ok: false, reason: 'UNSUPPORTED_VERSION' }; }
    if (fresh.rev !== this.baseRev) { this.apply(fresh); return { ok: false, reason: 'CONFLICT' }; }

    const built = build(this.rules());
    if ('fail' in built) return { ok: false, reason: built.fail, issues: built.issues };
    if (built.rules.length > LIMITS.MAX_RULES) return { ok: false, reason: 'CAP' };

    const env: RulesEnvelope = { v: 2, rev: this.baseRev + 1, dp: this.opts.dp(), rules: built.rules };
    let saved = false;
    try {
      const s = this.storage();
      const text = JSON.stringify(env);
      if (s) {
        s.setItem(key, text);
        saved = true;
        // The v2 entry is written and reads back: only now is the v1 entry of this scope no longer needed.
        try { if (s.getItem(key) === text) s.removeItem(PREFIX_V1 + key.slice(PREFIX.length)); } catch { /* the v1 entry stays: harmless, v2 wins */ }
      }
    } catch { saved = false; }
    this.rules.set(built.rules);
    if (!saved) {
      this.notSaved.set(true);
      return { ok: false, reason: 'NOT_SAVED', kept: true };
    }
    this.baseRev = env.rev;
    this.rev.set(env.rev);
    this.migrated.set(false);
    this.notSaved.set(false);
    return { ok: true, warnings: built.warnings ?? [], rule: built.rule };
  }

  private warningsFor(rules: readonly BankRule[], index: number): RuleIssue[] {
    return duplicateWarnings(rules).filter(d => d.index === index).map(d => d.issue);
  }

  /** Appends a rule (priority: last). `input` is untrusted form data: it is validated and rebuilt, the id is generated here. */
  add(input: unknown): StoreResult {
    return this.change(rules => {
      const res = sanitiseRule(input, { mode: 'new', now: this.now(), newId: () => this.newId() });
      if (!res.rule) return { fail: 'INVALID', issues: res.issues };
      const next = [...rules, res.rule];
      return { rules: next, rule: res.rule, warnings: this.warningsFor(next, next.length - 1) };
    });
  }

  /** Replaces the rule with this id by the validated `input` (the id and creation time are kept). */
  update(id: string, input: unknown): StoreResult {
    return this.change(rules => {
      const at = rules.findIndex(r => r.id === id);
      if (at < 0) return { fail: 'NOT_FOUND' };
      const res = sanitiseRule(input, { mode: 'new', now: this.now(), newId: () => this.newId() });
      if (!res.rule) return { fail: 'INVALID', issues: res.issues };
      const rule: BankRule = { ...res.rule, id: rules[at].id, createdAt: rules[at].createdAt };
      const next = rules.map((r, i) => (i === at ? rule : r));
      return { rules: next, rule, warnings: this.warningsFor(next, at) };
    });
  }

  remove(id: string): StoreResult {
    return this.change(rules => (rules.some(r => r.id === id) ? { rules: rules.filter(r => r.id !== id) } : { fail: 'NOT_FOUND' }));
  }

  /** Moves a rule one place up (-1) or down (+1) in the priority order. At an end it stays where it is (still ok). */
  move(id: string, delta: -1 | 1): StoreResult {
    return this.change(rules => {
      const at = rules.findIndex(r => r.id === id);
      if (at < 0) return { fail: 'NOT_FOUND' };
      const to = at + delta;
      if (to < 0 || to >= rules.length) return { rules };
      const next = [...rules];
      [next[at], next[to]] = [next[to], next[at]];
      return { rules: next };
    });
  }

  setEnabled(id: string, enabled: boolean): StoreResult {
    return this.change(rules => {
      const at = rules.findIndex(r => r.id === id);
      if (at < 0) return { fail: 'NOT_FOUND' };
      return { rules: rules.map((r, i) => (i === at ? { ...r, enabled, updatedAt: this.now() } : r)) };
    });
  }

  /** Replaces the whole list (import). Every rule is validated again; one invalid rule refuses the whole change. */
  replaceAll(list: readonly unknown[]): StoreResult {
    return this.change(() => {
      if (list.length > LIMITS.MAX_RULES) return { fail: 'CAP' };
      const used = new Set<string>();
      const rules: BankRule[] = [];
      for (const item of list) {
        const res = sanitiseRule(item, { mode: 'storage', now: this.now(), newId: () => this.newId(), usedIds: used });
        if (!res.rule) return { fail: 'INVALID', issues: res.issues };
        used.add(res.rule.id);
        rules.push(res.rule);
      }
      return { rules, warnings: duplicateWarnings(rules).map(d => d.issue) };
    });
  }
}
