import { computed, signal } from '@angular/core';

import { LineState } from '../models/create-entry.types';

/**
 * What happened to each statement line that went through "Create entry".
 *
 * Identical statement lines (same date, side, amount, reference and text) share a content key and are
 * interchangeable, so the store keeps a LIST of states per key: the n-th identical line on screen shows the n-th
 * state. That way two identical bank-fee lines are never both marked "created" after one was created.
 */
export class LineStateStore {
  private readonly map = signal<ReadonlyMap<string, readonly LineState[]>>(new Map());

  /** Entries the server confirmed (created, or created but not found in the ledger). */
  readonly createdCount = computed(() => this.count(s => s.kind === 'created' || s.kind === 'not-found'));
  /** Entries whose outcome is still unknown (they may exist). */
  readonly unknownCount = computed(() => this.count(s => s.kind === 'unknown'));

  at(key: string, n: number): LineState | null {
    return this.map().get(key)?.[n] ?? null;
  }

  push(key: string, state: LineState): void {
    this.update(key, list => [...list, state]);
  }

  replace(key: string, n: number, state: LineState): void {
    this.update(key, list => list.map((s, i) => (i === n ? state : s)));
  }

  remove(key: string, n: number): void {
    this.update(key, list => list.filter((_, i) => i !== n));
  }

  private update(key: string, fn: (list: readonly LineState[]) => readonly LineState[]): void {
    this.map.update(m => {
      const next = new Map(m);
      const list = fn(m.get(key) ?? []);
      if (list.length) next.set(key, list); else next.delete(key);
      return next;
    });
  }

  private count(pred: (s: LineState) => boolean): number {
    let n = 0;
    for (const list of this.map().values()) for (const s of list) if (pred(s)) n++;
    return n;
  }
}

/** For each key, how many identical keys came before it in the list (0 for the first of its kind). */
export function occurrenceIndexes(keys: readonly string[]): number[] {
  const seen = new Map<string, number>();
  return keys.map(k => {
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    return n;
  });
}
