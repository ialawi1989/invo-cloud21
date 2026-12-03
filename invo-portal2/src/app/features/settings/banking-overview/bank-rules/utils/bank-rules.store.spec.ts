import { describe, it, expect, vi, beforeEach } from 'vitest';

import { BankRulesStore, RulesScope } from './bank-rules.store';
import { LIMITS } from '../models/bank-rules.types';
import { MemoryStorage, NOW, mkRule, rawRule, resetIds, testId } from './bank-rules.test-utils';

interface Rig {
  storage: MemoryStorage;
  scope: RulesScope;
  dp: { v: number };
  make: () => BankRulesStore;
}

const rig = (over: Partial<RulesScope> = {}): Rig => {
  const storage = new MemoryStorage();
  const scope: RulesScope = { companyId: 'co-1', employeeId: 'emp-1', accountId: 'acc-1', ...over };
  const dp = { v: 3 };
  const make = () => new BankRulesStore({ scope: () => scope, dp: () => dp.v, storage: () => storage, now: () => new Date(NOW), newId: testId });
  return { storage, scope, dp, make };
};

const KEY = 'invo:bank-rules:v2:co-1:emp-1:acc-1';
const stored = (s: MemoryStorage, key = KEY) => JSON.parse(s.getItem(key)!);
const put = (s: MemoryStorage, env: unknown, key = KEY) => s.setItem(key, JSON.stringify(env));
const envelope = (rules: unknown[], over: Record<string, unknown> = {}) => ({ v: 2, rev: 1, dp: 3, rules, ...over });

beforeEach(() => resetIds());

describe('the key', () => {
  it('is versioned and carries company, employee and bank account', () => {
    const r = rig();
    expect(r.make().key()).toBe(KEY);
  });

  it('each part is URL-encoded, so a part can never run into the next one', () => {
    const a = rig({ companyId: 'a:b', employeeId: 'c', accountId: 'd' }).make().key();
    const b = rig({ companyId: 'a', employeeId: 'b:c', accountId: 'd' }).make().key();
    expect(a).toBe('invo:bank-rules:v2:a%3Ab:c:d');
    expect(a).not.toBe(b);
  });

  it.each([['companyId'], ['employeeId'], ['accountId']] as const)('an unknown %s makes the store inert', part => {
    for (const bad of [null, undefined, '', '   ']) {
      const r = rig({ [part]: bad } as Partial<RulesScope>);
      const store = r.make();
      expect(store.key()).toBeNull();
      expect(store.inert()).toBe(true);
    }
  });
});

describe('an inert store does nothing', () => {
  it('no read, no write, no rules, no error', () => {
    const r = rig({ employeeId: null });
    put(r.storage, envelope([rawRule()]));                                          // data under ANOTHER scope is never read
    const getItem = vi.spyOn(r.storage, 'getItem');
    const setItem = vi.spyOn(r.storage, 'setItem');
    const store = r.make();
    expect(store.rules()).toEqual([]);
    expect(store.add(rawRule())).toEqual({ ok: false, reason: 'INERT' });
    expect(store.update('x', rawRule())).toEqual({ ok: false, reason: 'INERT' });
    expect(store.remove('x')).toEqual({ ok: false, reason: 'INERT' });
    expect(store.move('x', 1)).toEqual({ ok: false, reason: 'INERT' });
    expect(store.setEnabled('x', false)).toEqual({ ok: false, reason: 'INERT' });
    expect(store.replaceAll([])).toEqual({ ok: false, reason: 'INERT' });
    expect(getItem).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(store.handleStorageEvent({ key: null })).toBe(false);
  });
});

describe('scoping', () => {
  it.each([
    ['company', { companyId: 'co-2' }],
    ['employee', { employeeId: 'emp-2' }],
    ['bank account', { accountId: 'acc-2' }],
  ] as const)('rules of another %s are separate', (_label, other) => {
    const r = rig();
    const a = r.make();
    expect(a.add(rawRule({ name: 'mine' })).ok).toBe(true);
    const b = new BankRulesStore({ scope: () => ({ ...r.scope, ...other }), dp: () => 3, storage: () => r.storage, now: () => new Date(NOW), newId: testId });
    expect(b.rules()).toEqual([]);
    expect(b.add(rawRule({ name: 'theirs' })).ok).toBe(true);
    expect(a.rules().map(x => x.name)).toEqual(['mine']);
    expect(r.make().rules().map(x => x.name)).toEqual(['mine']);
    expect(r.storage.length).toBe(2);
  });

  it('a changed scope mid-session: the change is refused, the new scope is loaded, nothing is written to either', () => {
    const r = rig();
    const store = r.make();
    store.add(rawRule({ name: 'one' }));
    r.scope.accountId = 'acc-2';
    const res = store.add(rawRule({ name: 'two' }));
    expect(res).toEqual({ ok: false, reason: 'SCOPE_CHANGED' });
    expect(store.rules()).toEqual([]);
    expect(stored(r.storage).rules.map((x: { name: string }) => x.name)).toEqual(['one']);
    expect(r.storage.getItem('invo:bank-rules:v2:co-1:emp-1:acc-2')).toBeNull();
    expect(store.add(rawRule({ name: 'two' })).ok).toBe(true);
  });
});

describe('writing and reading', () => {
  it('add writes a versioned envelope with rev, dp and the rules in order', () => {
    const r = rig();
    const store = r.make();
    const res = store.add(rawRule({ name: 'A' }));
    expect(res.ok && res.rule?.name).toBe('A');
    store.add(rawRule({ name: 'B' }));
    const env = stored(r.storage);
    expect(env).toMatchObject({ v: 2, rev: 2, dp: 3 });
    expect(env.rules.map((x: { name: string }) => x.name)).toEqual(['A', 'B']);
    expect(store.rev()).toBe(2);
  });

  it('another store on the same storage reads the same rules back', () => {
    const r = rig();
    r.make().add(rawRule({ name: 'A', match: { text: 'pos fee', minMinor: 5 } }));
    const again = r.make();
    expect(again.rules()).toHaveLength(1);
    expect(again.rules()[0]).toMatchObject({ name: 'A', match: { text: 'pos fee', minMinor: 5 } });
    expect(again.rev()).toBe(1);
  });

  it('loading never writes', () => {
    const r = rig();
    put(r.storage, envelope([rawRule()]));
    const setItem = vi.spyOn(r.storage, 'setItem');
    r.make();
    expect(setItem).not.toHaveBeenCalled();
  });

  it('an invalid new rule is refused with its issues and nothing is written', () => {
    const r = rig();
    const store = r.make();
    const res = store.add(rawRule({ name: '' }));
    expect(res).toMatchObject({ ok: false, reason: 'INVALID' });
    expect(r.storage.length).toBe(0);
    expect(store.rules()).toEqual([]);
  });

  it('a duplicate condition is added with a warning (never refused)', () => {
    const store = rig().make();
    store.add(rawRule({ name: 'A', match: { text: 'pos' } }));
    const res = store.add(rawRule({ name: 'B', match: { text: 'POS' } }));
    expect(res.ok).toBe(true);
    expect(res.ok && res.warnings.map(w => w.code)).toEqual(['DUPLICATE']);
    expect(store.rules()).toHaveLength(2);
  });
});

describe('syncScope: the scope becomes known (or changes) after the store was created', () => {
  it('reloads the rules of the new scope, and says it did', () => {
    const r = rig({ accountId: null as unknown as string });
    const saved = JSON.stringify({ v: 2, rev: 1, dp: 3, rules: [rawRule({ name: 'Saved earlier' })] });
    r.storage.setItem(KEY, saved);
    const store = r.make();
    expect(store.inert()).toBe(true);
    expect(store.rules()).toEqual([]);
    r.scope.accountId = 'acc-1';                                        // the page has learned its bank account
    expect(store.syncScope()).toBe(true);
    expect(store.rules().map(x => x.name)).toEqual(['Saved earlier']);
    expect(store.syncScope()).toBe(false);                              // nothing changed since: nothing to do
  });

  it('an account change loads the rules of the other account; the same scope never reloads', () => {
    const r = rig();
    const store = r.make();
    store.add(rawRule({ name: 'mine' }));
    expect(store.syncScope()).toBe(false);
    r.scope.accountId = 'acc-2';
    expect(store.syncScope()).toBe(true);
    expect(store.rules()).toEqual([]);
    r.scope.accountId = 'acc-1';
    expect(store.syncScope()).toBe(true);
    expect(store.rules().map(x => x.name)).toEqual(['mine']);
  });

  it('while the scope is still unknown it stays inert and does nothing', () => {
    const r = rig({ employeeId: null as unknown as string });
    const getItem = vi.spyOn(r.storage, 'getItem');
    const store = r.make();
    expect(store.syncScope()).toBe(false);
    expect(getItem).not.toHaveBeenCalled();
  });

  it('without syncScope the first change after the scope became known is refused (and reloads)', () => {
    const r = rig({ accountId: null as unknown as string });
    const store = r.make();
    r.scope.accountId = 'acc-1';
    expect(store.add(rawRule())).toEqual({ ok: false, reason: 'SCOPE_CHANGED' });
  });
});

describe('the 100 rule cap', () => {
  it('100 rules are fine, the 101st is refused and nothing changes', () => {
    const r = rig();
    const store = r.make();
    for (let i = 0; i < LIMITS.MAX_RULES; i++) expect(store.add(rawRule({ name: `r${i}`, match: { text: `t${i}` } })).ok).toBe(true);
    expect(store.rules()).toHaveLength(100);
    const before = r.storage.getItem(KEY);
    expect(store.add(rawRule({ name: 'one too many', match: { text: 'zzz' } }))).toEqual({ ok: false, reason: 'CAP' });
    expect(store.rules()).toHaveLength(100);
    expect(r.storage.getItem(KEY)).toBe(before);
  });

  it('replaceAll: 100 fine, 101 refused', () => {
    const store = rig().make();
    const list = (n: number) => Array.from({ length: n }, (_, i) => mkRule({ id: `r${i}`, match: { text: `t${i}` } }));
    expect(store.replaceAll(list(100)).ok).toBe(true);
    expect(store.rules()).toHaveLength(100);
    expect(store.replaceAll(list(101))).toEqual({ ok: false, reason: 'CAP' });
    expect(store.rules()).toHaveLength(100);
  });

  it('replaceAll checks the count BEFORE the rules: 101 entries are refused as CAP even when one of them is invalid', () => {
    const store = rig().make();
    const list = Array.from({ length: 101 }, (_, i) => mkRule({ id: `r${i}`, match: { text: `t${i}` } }));
    expect(store.replaceAll([{ name: 'broken' }, ...list.slice(1)])).toEqual({ ok: false, reason: 'CAP' });
    expect(store.replaceAll([{ name: 'broken' }, ...list.slice(2)])).toMatchObject({ ok: false, reason: 'INVALID' });   // 100 entries: now the rule is judged
  });

  it('a stored list over the cap is cut to 100 and the rest counted as dropped', () => {
    const r = rig();
    put(r.storage, envelope(Array.from({ length: 103 }, (_, i) => rawRule({ name: `r${i}` }))));
    const store = r.make();
    expect(store.rules()).toHaveLength(100);
    expect(store.loadInfo().dropped).toBe(3);
  });
});

describe('corrupt and partly invalid data', () => {
  it.each([
    ['not json', '{nope'],
    ['not an object', '"text"'],
    ['null', 'null'],
    ['an array', '[]'],
    ['no version', JSON.stringify({ rev: 1, dp: 3, rules: [] })],
    ['version 0', JSON.stringify(envelope([], { v: 0 }))],
    ['bad rev', JSON.stringify(envelope([], { rev: -1 }))],
    ['fractional rev', JSON.stringify(envelope([], { rev: 1.5 }))],
    ['bad dp', JSON.stringify(envelope([], { dp: 9 }))],
    ['rules not a list', JSON.stringify(envelope({} as never))],
  ])('a corrupt envelope (%s) reads as no rules, does not throw, and a save repairs it', (_label, raw) => {
    const r = rig();
    r.storage.setItem(KEY, raw);
    const store = r.make();
    expect(store.rules()).toEqual([]);
    expect(store.loadInfo().corrupt).toBe(true);
    expect(store.add(rawRule({ name: 'fresh' })).ok).toBe(true);
    expect(stored(r.storage).rules).toHaveLength(1);
  });

  it('a valid envelope with some invalid rules keeps the valid ones and counts the rest', () => {
    const r = rig();
    put(r.storage, envelope([rawRule({ name: 'good 1' }), { name: 'bad' }, 'junk', rawRule({ name: 'good 2' }), rawRule({ name: '' })]));
    const store = r.make();
    expect(store.rules().map(x => x.name)).toEqual(['good 1', 'good 2']);
    expect(store.loadInfo()).toEqual({ dropped: 3, corrupt: false, unsupported: false });
  });

  it('a stored pattern that is not acceptable any more is dropped on load', () => {
    const r = rig();
    put(r.storage, envelope([rawRule({ match: { mode: 'pattern', text: '(a+)+b' } }), rawRule({ name: 'ok' })]));
    expect(r.make().rules().map(x => x.name)).toEqual(['ok']);
  });

  it('repeated ids in the storage are made unique', () => {
    const r = rig();
    put(r.storage, envelope([{ ...rawRule({ name: 'a' }), id: 'same' }, { ...rawRule({ name: 'b' }), id: 'same' }]));
    const ids = r.make().rules().map(x => x.id);
    expect(new Set(ids).size).toBe(2);
    expect(ids[0]).toBe('same');
  });

  it('a version this code does not know is never overwritten', () => {
    const r = rig();
    put(r.storage, { v: 3, rev: 7, dp: 3, rules: [{ future: true }] });
    const before = r.storage.getItem(KEY);
    const store = r.make();
    expect(store.rules()).toEqual([]);
    expect(store.loadInfo().unsupported).toBe(true);
    expect(store.add(rawRule())).toEqual({ ok: false, reason: 'UNSUPPORTED_VERSION' });
    expect(r.storage.getItem(KEY)).toBe(before);
  });
});

describe('storage that fails', () => {
  it('a storage that throws on read: no rules, no error', () => {
    const throwing = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } } as unknown as Storage;
    const store = new BankRulesStore({ scope: () => ({ companyId: 'c', employeeId: 'e', accountId: 'a' }), dp: () => 3, storage: () => throwing });
    expect(store.rules()).toEqual([]);
  });

  it('a storage getter that throws: no rules, no error', () => {
    const store = new BankRulesStore({ scope: () => ({ companyId: 'c', employeeId: 'e', accountId: 'a' }), dp: () => 3, storage: () => { throw new Error('blocked'); } });
    expect(store.rules()).toEqual([]);
    expect(store.add(rawRule())).toMatchObject({ ok: false, reason: 'NOT_SAVED', kept: true });
  });

  it('a quota error keeps the change in memory and says it was not saved', () => {
    const r = rig();
    const store = r.make();
    store.add(rawRule({ name: 'saved' }));
    const orig = r.storage.setItem.bind(r.storage);
    let full = true;
    vi.spyOn(r.storage, 'setItem').mockImplementation((k, v) => { if (full) throw new DOMException('quota', 'QuotaExceededError'); orig(k, v); });
    const res = store.add(rawRule({ name: 'unsaved', match: { text: 'other' } }));
    expect(res).toEqual({ ok: false, reason: 'NOT_SAVED', kept: true });
    expect(store.rules().map(x => x.name)).toEqual(['saved', 'unsaved']);
    expect(store.notSaved()).toBe(true);
    expect(stored(r.storage).rules).toHaveLength(1);
    full = false;
    expect(store.add(rawRule({ name: 'third', match: { text: 'third' } })).ok).toBe(true);        // the next write succeeds and carries everything
    expect(store.notSaved()).toBe(false);
    expect(stored(r.storage).rules.map((x: { name: string }) => x.name)).toEqual(['saved', 'unsaved', 'third']);
  });

  it('no storage at all: changes live in memory only', () => {
    const store = new BankRulesStore({ scope: () => ({ companyId: 'c', employeeId: 'e', accountId: 'a' }), dp: () => 3, storage: () => null });
    expect(store.add(rawRule())).toMatchObject({ ok: false, reason: 'NOT_SAVED', kept: true });
    expect(store.rules()).toHaveLength(1);
  });
});

describe('two tabs (rev conflict)', () => {
  it('a store that is behind gets a conflict, is reloaded, and applies nothing', () => {
    const r = rig();
    const tabA = r.make();
    const tabB = r.make();
    expect(tabA.add(rawRule({ name: 'from A' })).ok).toBe(true);
    const res = tabB.add(rawRule({ name: 'from B', match: { text: 'b' } }));
    expect(res).toEqual({ ok: false, reason: 'CONFLICT' });
    expect(tabB.rules().map(x => x.name)).toEqual(['from A']);
    expect(stored(r.storage).rules.map((x: { name: string }) => x.name)).toEqual(['from A']);
    expect(tabB.add(rawRule({ name: 'from B', match: { text: 'b' } })).ok).toBe(true);           // the retry on the fresh state works
    expect(stored(r.storage).rules.map((x: { name: string }) => x.name)).toEqual(['from A', 'from B']);
    expect(stored(r.storage).rev).toBe(2);
  });

  it('every kind of change checks rev', () => {
    const r = rig();
    const tabA = r.make();
    tabA.add(rawRule({ name: 'x' }));
    const tabB = r.make();
    const id = tabB.rules()[0].id;
    tabA.add(rawRule({ name: 'y', match: { text: 'y' } }));
    expect(tabB.setEnabled(id, false)).toEqual({ ok: false, reason: 'CONFLICT' });
    tabA.add(rawRule({ name: 'z', match: { text: 'z' } }));
    expect(tabB.remove(id)).toEqual({ ok: false, reason: 'CONFLICT' });
    tabA.add(rawRule({ name: 'w', match: { text: 'w' } }));
    expect(tabB.move(id, 1)).toEqual({ ok: false, reason: 'CONFLICT' });
    tabA.add(rawRule({ name: 'v', match: { text: 'v' } }));
    expect(tabB.update(id, rawRule())).toEqual({ ok: false, reason: 'CONFLICT' });
    tabA.add(rawRule({ name: 'u', match: { text: 'u' } }));
    expect(tabB.replaceAll([])).toEqual({ ok: false, reason: 'CONFLICT' });
  });

  it('the storage event hook reloads when this store\'s key changed', () => {
    const r = rig();
    const tabA = r.make();
    const tabB = r.make();
    tabA.add(rawRule({ name: 'from A' }));
    expect(tabB.rules()).toEqual([]);
    expect(tabB.handleStorageEvent({ key: 'some other key' })).toBe(false);
    expect(tabB.rules()).toEqual([]);
    expect(tabB.handleStorageEvent({ key: KEY })).toBe(true);
    expect(tabB.rules().map(x => x.name)).toEqual(['from A']);
    expect(tabB.add(rawRule({ name: 'from B', match: { text: 'b' } })).ok).toBe(true);           // no conflict after the reload
  });

  it('a cleared storage (key null) reloads too', () => {
    const r = rig();
    const store = r.make();
    store.add(rawRule());
    r.storage.clear();
    expect(store.handleStorageEvent({ key: null })).toBe(true);
    expect(store.rules()).toEqual([]);
  });

  it('listen() attaches a storage listener and returns the way to remove it', () => {
    const r = rig();
    const store = r.make();
    const handlers: ((e: Event) => void)[] = [];
    const target = {
      addEventListener: (type: string, h: (e: Event) => void) => { if (type === 'storage') handlers.push(h); },
      removeEventListener: (type: string, h: (e: Event) => void) => { const i = handlers.indexOf(h); if (type === 'storage' && i >= 0) handlers.splice(i, 1); },
    };
    const stop = store.listen(target as never);
    expect(handlers).toHaveLength(1);
    r.make().add(rawRule({ name: 'elsewhere' }));
    handlers[0]({ key: KEY } as unknown as Event);
    expect(store.rules().map(x => x.name)).toEqual(['elsewhere']);
    stop();
    expect(handlers).toHaveLength(0);
  });
});

describe('update, delete, move, enable and disable', () => {
  const three = () => {
    const r = rig();
    const store = r.make();
    const ids = ['A', 'B', 'C'].map(n => { const res = store.add(rawRule({ name: n, match: { text: n.toLowerCase() } })); return res.ok ? res.rule!.id : ''; });
    return { r, store, ids };
  };
  const names = (s: BankRulesStore) => s.rules().map(x => x.name);

  it('update keeps the id and the creation time and changes the rest', () => {
    const { store, ids } = three();
    const later = new BankRulesStore({ scope: () => ({ companyId: 'co-1', employeeId: 'emp-1', accountId: 'acc-1' }), dp: () => 3, storage: () => (store as unknown as { storage(): Storage }).storage(), now: () => new Date('2027-01-01T00:00:00.000Z'), newId: testId });
    const res = later.update(ids[1], rawRule({ name: 'B2', match: { text: 'b2' } }));
    expect(res.ok && res.rule).toMatchObject({ id: ids[1], name: 'B2', createdAt: NOW, updatedAt: '2027-01-01T00:00:00.000Z' });
    expect(names(later)).toEqual(['A', 'B2', 'C']);
  });

  it('update of an unknown rule or with invalid data changes nothing', () => {
    const { store, ids } = three();
    expect(store.update('nope', rawRule())).toEqual({ ok: false, reason: 'NOT_FOUND' });
    expect(store.update(ids[0], rawRule({ name: '' }))).toMatchObject({ ok: false, reason: 'INVALID' });
    expect(names(store)).toEqual(['A', 'B', 'C']);
  });

  it('remove', () => {
    const { store, ids } = three();
    expect(store.remove(ids[1]).ok).toBe(true);
    expect(names(store)).toEqual(['A', 'C']);
    expect(store.remove(ids[1])).toEqual({ ok: false, reason: 'NOT_FOUND' });
  });

  it('move up and down; at an end it stays where it is and is still ok', () => {
    const { store, ids } = three();
    expect(store.move(ids[2], -1).ok).toBe(true);
    expect(names(store)).toEqual(['A', 'C', 'B']);
    expect(store.move(ids[0], 1).ok).toBe(true);
    expect(names(store)).toEqual(['C', 'A', 'B']);
    expect(store.move(ids[1], 1).ok).toBe(true);                     // B is last
    expect(store.move(store.rules()[0].id, -1).ok).toBe(true);       // C is first
    expect(names(store)).toEqual(['C', 'A', 'B']);
    expect(store.move('nope', 1)).toEqual({ ok: false, reason: 'NOT_FOUND' });
  });

  it('enable and disable', () => {
    const { r, store, ids } = three();
    expect(store.setEnabled(ids[0], false).ok).toBe(true);
    expect(store.rules()[0].enabled).toBe(false);
    expect(stored(r.storage).rules[0].enabled).toBe(false);
    expect(store.setEnabled(ids[0], true).ok).toBe(true);
    expect(store.rules()[0].enabled).toBe(true);
    expect(store.setEnabled('nope', true)).toEqual({ ok: false, reason: 'NOT_FOUND' });
  });

  it('replaceAll replaces everything, and one invalid rule refuses the whole change', () => {
    const { store } = three();
    expect(store.replaceAll([mkRule({ id: 'n1', name: 'N1', match: { text: 'n1' } }), mkRule({ id: 'n2', name: 'N2', match: { text: 'n2' } })]).ok).toBe(true);
    expect(names(store)).toEqual(['N1', 'N2']);
    const bad = store.replaceAll([mkRule({ id: 'n3', name: 'N3' }), { name: 'broken' }]);
    expect(bad).toMatchObject({ ok: false, reason: 'INVALID' });
    expect(names(store)).toEqual(['N1', 'N2']);
  });
});

describe('company decimals that differ from the stored ones', () => {
  it('an increase rescales the ranges exactly and says so', () => {
    const r = rig();
    put(r.storage, envelope([rawRule({ match: { text: 'x', minMinor: 1005, maxMinor: 2000 } })], { dp: 2 }));
    const store = r.make();                                                           // the company now has 3 decimals
    expect(store.rules()[0].match).toMatchObject({ minMinor: 10050, maxMinor: 20000 });
    expect(store.rescaled()).toBe(true);
    store.ackRescaled();
    expect(store.rescaled()).toBe(false);
  });

  it('a decrease rounds half up', () => {
    const r = rig();
    r.dp.v = 2;
    put(r.storage, envelope([rawRule({ match: { text: 'x', minMinor: 1005, maxMinor: 5000 } })], { dp: 3 }));
    const store = r.make();
    expect(store.rules()[0].match).toMatchObject({ minMinor: 101, maxMinor: 500 });
  });

  it('the same decimals: no change, no flag; the next write records the current decimals', () => {
    const r = rig();
    put(r.storage, envelope([rawRule({ match: { text: 'x', minMinor: 1005 } })], { dp: 2 }));
    r.dp.v = 3;
    const store = r.make();
    store.add(rawRule({ name: 'new', match: { text: 'new' } }));
    expect(stored(r.storage).dp).toBe(3);
    expect(stored(r.storage).rules[0].match.minMinor).toBe(10050);
    const equal = rig();
    put(equal.storage, envelope([rawRule()], { dp: 3 }));
    expect(equal.make().rescaled()).toBe(false);
  });
});
