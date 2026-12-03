import { webcrypto } from 'node:crypto';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';

import { HASH_CAP, SavedHash } from './duplicate-warning.rules';
import { FileHashStore, sha256Hex } from './duplicate-warning.store';

class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

const hash = (n: number) => n.toString(16).padStart(64, '0');
const H = (n: number, name = `f${n}.csv`): SavedHash => ({ hash: hash(n), name, savedAt: '2026-11-05T10:00:00.000Z' });

afterEach(() => vi.unstubAllGlobals());

describe('FileHashStore', () => {
  it('remembers a file for ONE account only', () => {
    const s = new MemoryStorage();
    const store = new FileHashStore(() => s);
    expect(store.add('acc-1', H(1))).toBe(true);
    expect(store.find('acc-1', hash(1))).toMatchObject({ name: 'f1.csv' });
    expect(store.find('acc-2', hash(1))).toBeNull();                          // another account never sees it
    expect(store.read('acc-2')).toEqual([]);
  });

  it('the same hash in two accounts is two separate memories', () => {
    const s = new MemoryStorage();
    const store = new FileHashStore(() => s);
    store.add('acc-1', H(1, 'one.csv'));
    store.add('acc-2', H(1, 'two.csv'));
    expect(store.find('acc-1', hash(1))!.name).toBe('one.csv');
    expect(store.find('acc-2', hash(1))!.name).toBe('two.csv');
  });

  it('keeps 50 per account and drops the oldest beyond that', () => {
    const s = new MemoryStorage();
    const store = new FileHashStore(() => s);
    for (let i = 1; i <= HASH_CAP + 5; i++) store.add('acc-1', H(i));
    const list = store.read('acc-1');
    expect(list).toHaveLength(HASH_CAP);
    expect(store.find('acc-1', hash(1))).toBeNull();
    expect(store.find('acc-1', hash(5))).toBeNull();
    expect(store.find('acc-1', hash(6))).not.toBeNull();
    expect(store.find('acc-1', hash(HASH_CAP + 5))).not.toBeNull();
  });

  it('writes only the hash, the file name and the time (never content)', () => {
    const s = new MemoryStorage();
    const store = new FileHashStore(() => s);
    store.add('acc-1', H(1));
    const stored = JSON.parse(s.getItem(s.key(0)!)!) as Record<string, unknown>[];
    expect(Object.keys(stored[0]).sort()).toEqual(['hash', 'name', 'savedAt']);
  });

  it('corrupt data reads as nothing remembered (and a later save repairs it)', () => {
    const s = new MemoryStorage();
    const store = new FileHashStore(() => s);
    store.add('acc-1', H(1));
    const key = s.key(0)!;
    for (const bad of ['{not json', '{"a":1}', '"text"', 'null', '[1,2]', '[{"hash":5}]', '[{"hash":"zz","name":"x","savedAt":"y"}]']) {
      s.setItem(key, bad);
      expect(store.read('acc-1')).toEqual([]);
      expect(store.find('acc-1', hash(1))).toBeNull();
    }
    expect(store.add('acc-1', H(2))).toBe(true);
    expect(store.read('acc-1')).toHaveLength(1);
  });

  it('keeps the valid entries of a partly damaged list', () => {
    const s = new MemoryStorage();
    const store = new FileHashStore(() => s);
    store.add('acc-1', H(1));
    s.setItem(s.key(0)!, JSON.stringify([H(1), { hash: 'bad' }, H(2)]));
    expect(store.read('acc-1').map(e => e.hash)).toEqual([hash(1), hash(2)]);
  });

  it('no storage at all: nothing remembered, nothing thrown', () => {
    const store = new FileHashStore(() => null);
    expect(store.add('acc-1', H(1))).toBe(false);
    expect(store.read('acc-1')).toEqual([]);
    expect(store.find('acc-1', hash(1))).toBeNull();
  });

  it('a storage that throws (private mode, quota, blocked) is silent', () => {
    const throwing = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('quota'); } } as unknown as Storage;
    const store = new FileHashStore(() => throwing);
    expect(store.add('acc-1', H(1))).toBe(false);
    expect(store.read('acc-1')).toEqual([]);
    const getter = new FileHashStore(() => { throw new Error('blocked'); });
    expect(() => getter.read('acc-1')).not.toThrow();
  });

  it('no account: nothing is read or written', () => {
    const s = new MemoryStorage();
    const store = new FileHashStore(() => s);
    expect(store.add('', H(1))).toBe(false);
    expect(s.length).toBe(0);
    expect(store.read('')).toEqual([]);
  });
});

describe('sha256Hex', () => {
  // The test DOM has no crypto.subtle; a real browser does. Node's WebCrypto stands in for it.
  // (The test DOM hands over buffers of its own realm, which Node's WebCrypto refuses; a node Buffer copy is accepted.)
  beforeEach(() => {
    vi.stubGlobal('crypto', { subtle: { digest: (alg: string, data: ArrayBuffer) => webcrypto.subtle.digest(alg, Buffer.from(new Uint8Array(data))) } });
  });
  const file = (text: string) => new Blob([text]);

  it('is the SHA-256 of the raw bytes (known vector)', async () => {
    expect(await sha256Hex(file('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('differs for different content and agrees for identical content', async () => {
    const a = await sha256Hex(file('statement one'));
    expect(a).toBe(await sha256Hex(file('statement one')));
    expect(a).not.toBe(await sha256Hex(file('statement two')));
  });

  it('hashes BYTES: a file name or timestamp does not matter, one changed byte does', async () => {
    const a = await sha256Hex(new File(['x,y\n1,2\n'], 'a.csv'));
    const b = await sha256Hex(new File(['x,y\n1,2\n'], 'renamed.csv', { lastModified: 5 }));
    expect(a).toBe(b);
    expect(a).not.toBe(await sha256Hex(new File(['x,y\n1,3\n'], 'a.csv')));
  });

  it('crypto.subtle missing: null, silently', async () => {
    vi.stubGlobal('crypto', {});
    expect(await sha256Hex(file('abc'))).toBeNull();
    vi.stubGlobal('crypto', undefined);
    expect(await sha256Hex(file('abc'))).toBeNull();
  });

  it('a digest that fails: null, silently', async () => {
    vi.stubGlobal('crypto', { subtle: { digest: () => Promise.reject(new Error('no')) } });
    expect(await sha256Hex(file('abc'))).toBeNull();
  });
});
