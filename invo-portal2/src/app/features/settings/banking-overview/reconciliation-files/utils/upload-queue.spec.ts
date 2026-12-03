import { describe, it, expect, vi } from 'vitest';
import { UploadQueue, admission, toSend, unfinished } from './upload-queue';
import { PendingFile, StoredFile, UploadOutcome } from '../models/reconciliation-files.types';

const stored = (id = 'f1'): StoredFile => ({ id, reconciliationId: 'r1', kind: 'statement', fileName: 'a.csv', contentType: 'text/csv', sizeBytes: 3, uploadedAt: null });
const file = (name = 'a.csv', size = 3) => new File([new Uint8Array(size)], name, { lastModified: 1 });
const target = { reconciliationId: 'r1' };

const make = (outcomes: Array<UploadOutcome | Error>) => {
  const upload = vi.fn(async () => { const o = outcomes.shift()!; if (o instanceof Error) throw o; return o; });
  return { q: new UploadQueue(upload), upload };
};

describe('UploadQueue', () => {
  it('a queued file goes queued -> uploading -> uploaded and is then never sent again', async () => {
    const { q, upload } = make([{ kind: 'uploaded', file: stored() }]);
    expect(q.add(file(), 'statement')).toBeNull();
    expect(q.items()[0].state).toBe('queued');
    const p = q.run(target);
    expect(q.items()[0].state).toBe('uploading');
    expect(q.busy()).toBe(true);
    expect(await p).toEqual({ skipped: false, uploaded: 1, failed: 0, unknown: 0 });
    expect(q.items()[0]).toMatchObject({ state: 'uploaded', stored: { id: 'f1' } });
    expect(q.busy()).toBe(false);
    await q.run(target);                                   // a second run: nothing is left to send
    expect(upload).toHaveBeenCalledTimes(1);               // no double save
  });

  it('the upload receives the file, its kind and the target', async () => {
    const { q, upload } = make([{ kind: 'uploaded', file: stored() }]);
    const f = file('b.pdf');
    q.add(f, 'attachment');
    await q.run({ accountId: 'bank-1', from: '2026-11-01' });
    expect(upload).toHaveBeenCalledWith(f, 'attachment', { accountId: 'bank-1', from: '2026-11-01' });
  });

  it('a refusal keeps the server words, and the file is retried by the next run (file only)', async () => {
    const { q, upload } = make([{ kind: 'failed', message: 'File too big' }, { kind: 'uploaded', file: stored() }]);
    q.add(file(), 'statement');
    expect(await q.run(target)).toMatchObject({ failed: 1, uploaded: 0 });
    expect(q.items()[0]).toMatchObject({ state: 'failed', message: 'File too big' });
    expect(q.needsRetry()).toBe(true);
    expect(q.hasUnfinished()).toBe(true);
    expect(await q.run(target)).toMatchObject({ uploaded: 1 });
    expect(q.items()[0]).toMatchObject({ state: 'uploaded', message: '' });
    expect(upload).toHaveBeenCalledTimes(2);
    expect(q.hasUnfinished()).toBe(false);
  });

  it('no answer is `unknown` (not failed, not uploaded) and may be retried', async () => {
    const { q } = make([{ kind: 'unknown' }, { kind: 'uploaded', file: stored() }]);
    q.add(file(), 'statement');
    expect(await q.run(target)).toMatchObject({ unknown: 1 });
    expect(q.items()[0].state).toBe('unknown');
    expect(q.needsRetry()).toBe(true);
    await q.run(target);
    expect(q.items()[0].state).toBe('uploaded');
  });

  it('an unexpected throw counts as "no answer", never as stored', async () => {
    const { q } = make([new Error('boom')]);
    q.add(file(), 'statement');
    expect(await q.run(target)).toMatchObject({ unknown: 1, uploaded: 0 });
    expect(q.items()[0].state).toBe('unknown');
    expect(q.busy()).toBe(false);
  });

  it('one run at a time: a second call while one is going does nothing', async () => {
    let release!: (o: UploadOutcome) => void;
    const upload = vi.fn(() => new Promise<UploadOutcome>(r => { release = r; }));
    const q = new UploadQueue(upload);
    q.add(file(), 'statement');
    const first = q.run(target);
    const second = await q.run(target);
    expect(second.skipped).toBe(true);
    expect(upload).toHaveBeenCalledTimes(1);
    release({ kind: 'uploaded', file: stored() });
    await first;
    expect(q.items()[0].state).toBe('uploaded');
  });

  it('files are sent one after another, each with its own result', async () => {
    const { q, upload } = make([{ kind: 'uploaded', file: stored('1') }, { kind: 'failed', message: 'no' }, { kind: 'unknown' }]);
    q.add(file('a.csv'), 'statement'); q.add(file('b.pdf'), 'attachment'); q.add(file('c.png'), 'attachment');
    expect(await q.run(target)).toMatchObject({ uploaded: 1, failed: 1, unknown: 1 });
    expect(q.items().map(i => i.state)).toEqual(['uploaded', 'failed', 'unknown']);
    expect(upload).toHaveBeenCalledTimes(3);
  });

  it('only the files that are not stored are sent again', async () => {
    const { q, upload } = make([{ kind: 'uploaded', file: stored('1') }, { kind: 'failed', message: 'x' }, { kind: 'uploaded', file: stored('2') }]);
    q.add(file('a.csv'), 'statement'); q.add(file('b.pdf'), 'attachment');
    await q.run(target);
    await q.run(target);
    expect(upload.mock.calls.map((c: any[]) => c[0].name)).toEqual(['a.csv', 'b.pdf', 'b.pdf']);
  });

  it('discard drops a file that is not stored but never a stored one', async () => {
    const { q } = make([{ kind: 'uploaded', file: stored() }]);
    q.add(file('a.csv'), 'statement');
    const first = q.items()[0];
    await q.run(target);
    q.discard(first.key);                                  // uploaded: stays
    expect(q.items()).toHaveLength(1);
    const { q: q2 } = make([]);
    q2.add(file('c.pdf'), 'attachment');
    q2.discard(q2.items()[0].key);
    expect(q2.items()).toHaveLength(0);
  });

  it('discard never drops a file that is being sent', async () => {
    let release!: (o: UploadOutcome) => void;
    const q = new UploadQueue(() => new Promise<UploadOutcome>(r => { release = r; }));
    q.add(file(), 'statement');
    const running = q.run(target);
    q.discard(q.items()[0].key);
    expect(q.items()).toHaveLength(1);
    release({ kind: 'uploaded', file: stored() });
    await running;
  });

  it('dropUploaded forgets stored files only', async () => {
    const { q } = make([{ kind: 'uploaded', file: stored() }, { kind: 'failed', message: 'x' }]);
    q.add(file('a.csv'), 'statement'); q.add(file('b.pdf'), 'attachment');
    await q.run(target);
    q.dropUploaded();
    expect(q.items().map(i => i.file.name)).toEqual(['b.pdf']);
  });

  it('clear empties it', () => {
    const { q } = make([]);
    q.add(file(), 'statement');
    q.clear();
    expect(q.items()).toEqual([]);
    expect(q.hasUnfinished()).toBe(false);
  });
});

describe('admission', () => {
  const item = (f: File, state: PendingFile['state'] = 'queued', kind: PendingFile['kind'] = 'statement'): PendingFile => ({ key: 1, file: f, kind, state, message: '', stored: null });

  it('refuses a type and an empty file before anything is sent', () => {
    expect(admission([], file('a.exe'), 'statement', 0)).toBe('TYPE');
    expect(admission([], file('a.csv', 0), 'statement', 0)).toBe('EMPTY');
  });
  it('the same file twice is a duplicate, but a failed one may be added again', () => {
    expect(admission([item(file())], file(), 'statement', 0)).toBe('DUPLICATE');
    expect(admission([item(file(), 'failed')], file(), 'statement', 0)).toBeNull();
    expect(admission([item(file(), 'queued', 'attachment')], file(), 'statement', 0)).toBeNull();
  });
  it('at most 20 files per reconciliation, counting what is stored', () => {
    expect(admission([], file(), 'statement', 19)).toBeNull();
    expect(admission([], file(), 'statement', 20)).toBe('LIMIT');
    const waiting = Array.from({ length: 5 }, (_, i) => item(file(`f${i}.csv`)));
    expect(admission(waiting, file('x.csv'), 'statement', 15)).toBe('LIMIT');
    expect(admission(waiting, file('x.csv'), 'statement', 14)).toBeNull();
  });
});

describe('selectors', () => {
  const it2 = (state: PendingFile['state']): PendingFile => ({ key: 1, file: file(), kind: 'statement', state, message: '', stored: null });
  it('toSend: queued, failed, unknown; never uploaded or uploading', () => {
    expect(toSend((['queued', 'failed', 'unknown', 'uploaded', 'uploading'] as const).map(it2)).map(i => i.state)).toEqual(['queued', 'failed', 'unknown']);
  });
  it('unfinished: everything not uploaded', () => {
    expect(unfinished((['queued', 'uploading', 'uploaded'] as const).map(it2)).map(i => i.state)).toEqual(['queued', 'uploading']);
  });
});
