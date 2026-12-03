import type { Signal } from '@angular/core';

import type { StoreResult } from '../utils/bank-rules.store';
import type { BankRule, RulesEnvelope } from './bank-rules.types';

/**
 * What the manager, the button and the hosts use of a rules store. The browser-only `BankRulesStore` answers at once; the server
 * backed store answers a write later, so a write may give back a result or a promise of one.
 */
export interface RulesStore {
  readonly rules: Signal<BankRule[]>;
  readonly rev: Signal<number>;
  readonly notSaved: Signal<boolean>;
  readonly rescaled: Signal<boolean>;
  readonly migrated: Signal<boolean>;
  readonly loadInfo: Signal<{ dropped: number; corrupt: boolean; unsupported: boolean }>;
  key(): string | null;
  inert(): boolean;
  syncScope(): boolean;
  /** Server store only: read the current rules again (for example when the manager is opened). */
  refresh?(): Promise<void>;
  ackRescaled(): void;
  handleStorageEvent(e: { key: string | null }): boolean;
  add(input: unknown): StoreResult | Promise<StoreResult>;
  update(id: string, input: unknown): StoreResult | Promise<StoreResult>;
  remove(id: string): StoreResult | Promise<StoreResult>;
  move(id: string, delta: -1 | 1): StoreResult | Promise<StoreResult>;
  setEnabled(id: string, enabled: boolean): StoreResult | Promise<StoreResult>;
  replaceAll(list: readonly unknown[]): StoreResult | Promise<StoreResult>;
}

/** A problem the server reported for one rule of the list that was sent. */
export interface ServerRuleIssue { index: number; field: string; code: string }

export type RemoteLoad =
  | { kind: 'ok'; envelope: RulesEnvelope }
  /** The server answered and said no: never a reason to show a local copy. */
  | { kind: 'refused'; message: string }
  /** No usable answer (network, timeout, 404, 5xx). */
  | { kind: 'unreachable' };

export type RemoteSave =
  | { kind: 'saved'; envelope: RulesEnvelope }
  | { kind: 'conflict'; envelope: RulesEnvelope }
  | { kind: 'invalid'; issues: ServerRuleIssue[]; message: string }
  | { kind: 'refused'; message: string }
  /** The server was not there to write (404, 5xx): nothing was saved. */
  | { kind: 'unreachable' }
  /** The request went out and no answer came back: it may or may not have been saved. */
  | { kind: 'unknown' };
