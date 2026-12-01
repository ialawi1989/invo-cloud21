import { SavedHash, findHash, pushHash } from './duplicate-warning.rules';

const KEY_PREFIX = 'bank-reconciliation:file-hashes:v1:';

const defaultStorage = (): Storage | null => {
  try { return globalThis.localStorage ?? null; } catch { return null; }
};

const isEntry = (x: unknown): x is SavedHash => {
  const e = x as Partial<SavedHash> | null;
  return !!e && typeof e.hash === 'string' && /^[0-9a-f]{64}$/.test(e.hash) && typeof e.name === 'string' && typeof e.savedAt === 'string';
};

/**
 * Remembers which statement files were saved for an account, in THIS browser only: the hash, the file name and the time, never
 * the content. Every access is guarded: no storage, a storage that throws, or corrupt data all behave as "nothing remembered".
 */
export class FileHashStore {
  constructor(private storage: () => Storage | null = defaultStorage) {}

  private key = (accountId: string) => KEY_PREFIX + accountId;

  read(accountId: string): SavedHash[] {
    if (!accountId) return [];
    try {
      const raw = this.storage()?.getItem(this.key(accountId));
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(isEntry) : [];
    } catch {
      return [];
    }
  }

  find(accountId: string, hash: string | null): SavedHash | null {
    return findHash(this.read(accountId), hash);
  }

  /** Returns false when it could not be remembered (no storage, quota...). Never throws. */
  add(accountId: string, entry: SavedHash): boolean {
    if (!accountId) return false;
    try {
      const s = this.storage();
      if (!s) return false;
      s.setItem(this.key(accountId), JSON.stringify(pushHash(this.read(accountId), entry)));
      return true;
    } catch {
      return false;
    }
  }
}

/** Reads the bytes of a Blob (jsdom and old browsers lack Blob.arrayBuffer). */
function bytesOf(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result as ArrayBuffer);
    fr.onerror = () => reject(fr.error);
    fr.readAsArrayBuffer(blob);
  });
}

/** SHA-256 of the raw bytes as lower-case hex; null when crypto.subtle is missing or the read fails. */
export async function sha256Hex(blob: Blob): Promise<string | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const digest = await subtle.digest('SHA-256', await bytesOf(blob));
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}
