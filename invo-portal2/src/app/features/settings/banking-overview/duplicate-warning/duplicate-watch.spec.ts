import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';

import { DateRange } from './duplicate-warning.rules';
import { FileHashStore } from './duplicate-warning.store';
import { MemoryStorage, stubSubtleCrypto } from './duplicate-warning.test-utils';
import { DuplicateWatch, PERIOD_LIST_LIMIT } from './duplicate-watch';

const row = (id: string, from: string | null, to: string | null, status: '' | 'in-progress' | 'reconciled' = 'reconciled') =>
  ({ id, from, to, status, closingBalance: 0, total: 0, reconciledAt: null });

interface Rig {
  accountId: ReturnType<typeof signal<string>>;
  hasFile: ReturnType<typeof signal<boolean>>;
  range: ReturnType<typeof signal<DateRange | null>>;
  list: ReturnType<typeof vi.fn>;
  store: FileHashStore;
  watch: DuplicateWatch;
}

const make = (lists: Record<string, ReturnType<typeof row>[]>, over: { fail?: boolean } = {}): Rig => {
  const accountId = signal('acc-1');
  const hasFile = signal(true);
  const range = signal<DateRange | null>({ from: '2026-11-10', to: '2026-11-20' });
  const list = vi.fn(async (p: { accountId: string }) => {
    if (over.fail) throw new Error('down');
    return { list: lists[p.accountId] ?? [], count: 0, pageCount: 1 };
  });
  const s = new MemoryStorage();
  const store = new FileHashStore(() => s);
  const watch = TestBed.runInInjectionContext(() => new DuplicateWatch({
    service: { getReconciliationList: list as never }, accountId: () => accountId(), hasFile: () => hasFile(), range: () => range(), store,
    now: () => new Date('2026-11-30T09:00:00Z'),
  }));
  return { accountId, hasFile, range, list, store, watch };
};

const settle = async () => { TestBed.tick(); await Promise.resolve(); await Promise.resolve(); TestBed.tick(); };
const file = (text: string) => new File([text], 'stmt.csv');

beforeEach(() => stubSubtleCrypto());
afterEach(() => vi.unstubAllGlobals());

describe('overlap', () => {
  it('names the periods of the account whose dates touch the statement (inclusive, any status)', async () => {
    const r = make({ 'acc-1': [row('a', '2026-11-01', '2026-11-10', 'in-progress'), row('b', '2026-11-20', '2026-11-30', ''), row('c', '2026-11-01', '2026-11-09'), row('d', '2026-11-21', '2026-12-01')] });
    await settle();
    expect(r.watch.overlaps().map(p => p.id)).toEqual(['a', 'b']);
  });

  it('asks the existing list ONCE, for the account, with a large limit and no status filter', async () => {
    const r = make({ 'acc-1': [] });
    await settle();
    r.range.set({ from: '2026-11-11', to: '2026-11-12' });
    await settle();
    expect(r.list).toHaveBeenCalledTimes(1);
    expect(r.list).toHaveBeenCalledWith({ accountId: 'acc-1', page: 1, limit: PERIOD_LIST_LIMIT });
    expect(PERIOD_LIST_LIMIT).toBeGreaterThanOrEqual(1000);
  });

  it('does not ask while no statement is loaded', async () => {
    const r = make({ 'acc-1': [row('a', '2026-11-12', '2026-11-13')] });
    r.hasFile.set(false);
    await settle();
    expect(r.list).not.toHaveBeenCalled();
    r.hasFile.set(true);
    await settle();
    expect(r.list).toHaveBeenCalledTimes(1);
  });

  it('no account: no call, no warning', async () => {
    const r = make({ 'acc-1': [row('a', '2026-11-12', '2026-11-13')] });
    r.accountId.set('');
    await settle();
    expect(r.list).not.toHaveBeenCalled();
    expect(r.watch.overlaps()).toEqual([]);
  });

  it('undecided Date order or no readable date (no range): no warning and no error', async () => {
    const r = make({ 'acc-1': [row('a', '2026-11-12', '2026-11-13')] });
    await settle();
    expect(r.watch.overlaps()).toHaveLength(1);
    r.range.set(null);
    expect(r.watch.overlaps()).toEqual([]);
    expect(r.watch.listFailed()).toBe(false);
  });

  it('no periods at all: no warning', async () => {
    const r = make({ 'acc-1': [] });
    await settle();
    expect(r.watch.overlaps()).toEqual([]);
  });

  it('periods without readable dates are skipped quietly', async () => {
    const r = make({ 'acc-1': [row('a', null, '2026-11-15'), row('b', '2026-11-15', null)] });
    await settle();
    expect(r.watch.overlaps()).toEqual([]);
  });

  it('a failed list call is quiet: no warning, a flag for the small note, nothing thrown', async () => {
    const r = make({}, { fail: true });
    await settle();
    expect(r.watch.overlaps()).toEqual([]);
    expect(r.watch.listFailed()).toBe(true);
  });

  it('switching account re-evaluates: the other account\'s periods are never shown for this one', async () => {
    const r = make({ 'acc-1': [row('a', '2026-11-12', '2026-11-13')], 'acc-2': [row('x', '2026-11-30', '2026-12-05')] });
    await settle();
    expect(r.watch.overlaps().map(p => p.id)).toEqual(['a']);
    r.accountId.set('acc-2');
    expect(r.watch.overlaps()).toEqual([]);                                       // at once, before the new answer
    await settle();
    expect(r.list).toHaveBeenCalledTimes(2);
    expect(r.watch.overlaps()).toEqual([]);                                       // acc-2's period does not touch the statement
    r.range.set({ from: '2026-12-01', to: '2026-12-03' });
    expect(r.watch.overlaps().map(p => p.id)).toEqual(['x']);
    r.accountId.set('acc-1');
    await settle();
    r.range.set({ from: '2026-11-12', to: '2026-11-12' });
    expect(r.watch.overlaps().map(p => p.id)).toEqual(['a']);
  });

  it('a slow answer for the previous account is ignored', async () => {
    const accountId = signal('acc-1');
    let resolveFirst: (v: unknown) => void = () => undefined;
    const list = vi.fn((p: { accountId: string }) => p.accountId === 'acc-1'
      ? new Promise(res => { resolveFirst = res; })
      : Promise.resolve({ list: [row('b', '2026-11-12', '2026-11-13')], count: 0, pageCount: 1 }));
    const watch = TestBed.runInInjectionContext(() => new DuplicateWatch({
      service: { getReconciliationList: list as never }, accountId: () => accountId(), hasFile: () => true,
      range: () => ({ from: '2026-11-10', to: '2026-11-20' }), store: new FileHashStore(() => new MemoryStorage()),
    }));
    await settle();
    accountId.set('acc-2');
    await settle();
    resolveFirst({ list: [row('a', '2026-11-12', '2026-11-13')], count: 0, pageCount: 1 });
    await settle();
    expect(watch.overlaps().map(p => p.id)).toEqual(['b']);
  });
});

describe('same file', () => {
  it('after remember(), the same bytes are recognised for the same account, with the name and date', async () => {
    const r = make({});
    r.watch.setFile(file('x,y\n1,2\n'));
    await vi.waitFor(() => expect(r.watch.remember('stmt.csv')).toBe(true));
    expect(r.watch.sameFile()).toMatchObject({ name: 'stmt.csv', savedAt: '2026-11-30T09:00:00.000Z' });
    r.watch.setFile(file('x,y\n1,2\n'));
    await vi.waitFor(() => expect(r.watch.sameFile()).not.toBeNull());
  });

  it('different bytes (or an empty file) are not the same file', async () => {
    const r = make({});
    r.watch.setFile(file('one'));
    await vi.waitFor(() => expect(r.watch.remember('one.csv')).toBe(true));
    r.watch.setFile(file('two'));
    await settle();
    await new Promise(res => setTimeout(res, 20));
    expect(r.watch.sameFile()).toBeNull();
  });

  it('is scoped per account: another account does not see it, and switching back finds it', async () => {
    const r = make({});
    r.watch.setFile(file('same'));
    await vi.waitFor(() => expect(r.watch.remember('s.csv')).toBe(true));
    r.accountId.set('acc-2');
    expect(r.watch.sameFile()).toBeNull();
    r.accountId.set('acc-1');
    expect(r.watch.sameFile()).not.toBeNull();
  });

  it('nothing is remembered without a hash (no file, or crypto.subtle missing)', async () => {
    const r = make({});
    expect(r.watch.remember('x.csv')).toBe(false);
    vi.stubGlobal('crypto', {});
    r.watch.setFile(file('abc'));
    await new Promise(res => setTimeout(res, 20));
    expect(r.watch.remember('x.csv')).toBe(false);
    expect(r.watch.sameFile()).toBeNull();
    expect(r.store.read('acc-1')).toEqual([]);
  });

  it('nothing is remembered without an account', async () => {
    const r = make({});
    r.watch.setFile(file('abc'));
    await new Promise(res => setTimeout(res, 20));
    r.accountId.set('');
    expect(r.watch.remember('x.csv')).toBe(false);
  });

  it('clearing the file forgets its hash', async () => {
    const r = make({});
    r.watch.setFile(file('abc'));
    await vi.waitFor(() => expect(r.watch.remember('x.csv')).toBe(true));
    r.watch.setFile(null);
    expect(r.watch.sameFile()).toBeNull();
    expect(r.watch.remember('x.csv')).toBe(false);
  });

  it('unavailable storage: skipped silently (remember says false, nothing is thrown)', async () => {
    const accountId = signal('acc-1');
    const watch = TestBed.runInInjectionContext(() => new DuplicateWatch({
      service: { getReconciliationList: (async () => ({ list: [] })) as never }, accountId: () => accountId(), hasFile: () => true, range: () => null,
      store: new FileHashStore(() => null),
    }));
    watch.setFile(file('abc'));
    await new Promise(res => setTimeout(res, 20));
    expect(watch.remember('x.csv')).toBe(false);
    expect(watch.sameFile()).toBeNull();
  });
});
