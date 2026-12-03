import { describe, it, expect, vi } from 'vitest';
import { FileUploads } from './file-uploads';
import { StoredFile, UploadOutcome } from '../models/reconciliation-files.types';

const stored: StoredFile = { id: 'f1', reconciliationId: 'r1', kind: 'statement', fileName: 'a.csv', contentType: 'text/csv', sizeBytes: 3, uploadedAt: null };
const file = (name = 'a.csv') => new File(['abc'], name, { lastModified: 1 });

const make = (outcomes: UploadOutcome[]) => {
  const upload = vi.fn(async () => outcomes.shift()!);
  return { u: new FileUploads({ upload } as any), upload };
};

describe('FileUploads', () => {
  it('nothing queued: flush is true and sends nothing', async () => {
    const { u, upload } = make([]);
    expect(await u.flush({ reconciliationId: 'r1' })).toBe(true);
    expect(upload).not.toHaveBeenCalled();
  });

  it('stored: true, the target is remembered, nothing is left unfinished', async () => {
    const { u, upload } = make([{ kind: 'uploaded', file: stored }]);
    expect(u.startWith(file(), 'statement')).toBe(true);
    expect(await u.flush({ accountId: 'bank-1', from: '2026-11-01' })).toBe(true);
    expect(upload).toHaveBeenCalledWith(expect.any(File), 'statement', { accountId: 'bank-1', from: '2026-11-01' });
    expect(u.target()).toEqual({ accountId: 'bank-1', from: '2026-11-01' });
    expect(u.hasUnfinished()).toBe(false);
  });

  it('a refusal: false, the file stays (leaving must warn), and a second flush is the file-only retry', async () => {
    const { u, upload } = make([{ kind: 'failed', message: 'bad' }, { kind: 'uploaded', file: stored }]);
    u.startWith(file(), 'statement');
    expect(await u.flush({ reconciliationId: 'r1' })).toBe(false);
    expect(u.hasUnfinished()).toBe(true);
    expect(await u.flush({ reconciliationId: 'r1' })).toBe(true);
    expect(upload).toHaveBeenCalledTimes(2);                 // the same file, twice; nothing else
    expect(u.hasUnfinished()).toBe(false);
  });

  it('no answer is also "not stored": false', async () => {
    const { u } = make([{ kind: 'unknown' }]);
    u.startWith(file(), 'statement');
    expect(await u.flush({ reconciliationId: 'r1' })).toBe(false);
    expect(u.hasUnfinished()).toBe(true);
  });

  it('an already stored file is not sent again by a later flush', async () => {
    const { u, upload } = make([{ kind: 'uploaded', file: stored }]);
    u.startWith(file(), 'statement');
    await u.flush({ reconciliationId: 'r1' });
    await u.flush({ reconciliationId: 'r1' });
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('startWith replaces whatever an earlier, abandoned batch left', () => {
    const { u } = make([]);
    u.startWith(file('old.csv'), 'statement');
    u.startWith(file('new.csv'), 'statement');
    expect(u.queue.items().map(i => i.file.name)).toEqual(['new.csv']);
  });

  it('startWith says no to a file the queue refuses', () => {
    const { u } = make([]);
    expect(u.startWith(file('a.exe'), 'statement')).toBe(false);
    expect(u.hasUnfinished()).toBe(false);
  });
});
