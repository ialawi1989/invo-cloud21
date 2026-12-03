import { webcrypto } from 'node:crypto';
import { vi } from 'vitest';

/**
 * Test helper: the test DOM has no crypto.subtle (a real browser does), and Node's WebCrypto refuses the buffers of the DOM's
 * realm, so this puts a thin stand-in in its place. Undo with vi.unstubAllGlobals().
 */
export function stubSubtleCrypto(): void {
  vi.stubGlobal('crypto', {
    subtle: { digest: (alg: string, data: ArrayBuffer) => webcrypto.subtle.digest(alg, Buffer.from(new Uint8Array(data))) },
  });
}

/** An in-memory Storage. */
export class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, v); }
}
