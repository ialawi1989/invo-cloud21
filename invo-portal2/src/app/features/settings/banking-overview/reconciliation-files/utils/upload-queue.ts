import { computed, signal } from '@angular/core';

import { FileProblem, MAX_FILES_PER_RECONCILIATION, precheck } from './reconciliation-files.rules';
import { PendingFile, PendingState, ReconciliationFileKind, RunSummary, UploadOutcome, UploadTarget } from '../models/reconciliation-files.types';

// ────────────────────────────────────────────────────────────────────
// The upload queue: which files still have to reach the server, and what happened to each.
//
// The rules that matter, kept as pure functions so they can be tested without a component:
//  - a file is sent ONLY while it is `queued`, `failed` or `unknown`; an `uploaded` file is never sent again (no double save);
//  - one run at a time: a second call while a run is going does nothing;
//  - one request per file at a time (`uploading` is never picked up);
//  - "retry" is file-only: it sends the files that are not stored yet and does nothing else.
// ────────────────────────────────────────────────────────────────────

/** Files that still have to be sent. */
export function toSend(items: readonly PendingFile[]): PendingFile[] {
  return items.filter(i => i.state === 'queued' || i.state === 'failed' || i.state === 'unknown');
}

/** Files that are not safely stored (a leaving user must be warned about these). */
export function unfinished(items: readonly PendingFile[]): PendingFile[] {
  return items.filter(i => i.state !== 'uploaded');
}

export function patchItem(items: readonly PendingFile[], key: number, change: Partial<PendingFile>): PendingFile[] {
  return items.map(i => (i.key === key ? { ...i, ...change } : i));
}

/** The state an outcome puts a file in. */
export function applyOutcome(item: PendingFile, outcome: UploadOutcome): PendingFile {
  if (outcome.kind === 'uploaded') return { ...item, state: 'uploaded', message: '', stored: outcome.file };
  if (outcome.kind === 'failed') return { ...item, state: 'failed', message: outcome.message };
  return { ...item, state: 'unknown', message: '' };
}

const same = (a: File, b: File) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

/** Can this file join the queue? `stored` is how many files the period already holds. */
export function admission(items: readonly PendingFile[], file: File, kind: ReconciliationFileKind, stored: number): FileProblem | null {
  const p = precheck(file, kind);
  if (p) return p;
  if (items.some(i => i.kind === kind && i.state !== 'failed' && same(i.file, file))) return 'DUPLICATE';
  if (stored + unfinished(items).length >= MAX_FILES_PER_RECONCILIATION) return 'LIMIT';   // `stored` already counts the uploaded ones
  return null;
}

/** What the screens read and call. The service is passed in, so the whole thing runs without Angular's injector. */
export class UploadQueue {
  readonly items = signal<PendingFile[]>([]);
  readonly busy = signal(false);
  private nextKey = 1;
  private running = false;

  readonly unfinished = computed(() => unfinished(this.items()));
  readonly hasUnfinished = computed(() => this.unfinished().length > 0);
  /** Something was refused or got no answer: the retry button shows. */
  readonly needsRetry = computed(() => this.items().some(i => i.state === 'failed' || i.state === 'unknown'));

  constructor(private upload: (file: File, kind: ReconciliationFileKind, target: UploadTarget) => Promise<UploadOutcome>) {}

  /** Adds a file. Returns why it was refused, or null when it joined the queue. */
  add(file: File, kind: ReconciliationFileKind, stored = 0): FileProblem | null {
    const problem = admission(this.items(), file, kind, stored);
    if (problem) return problem;
    const item: PendingFile = { key: this.nextKey++, file, kind, state: 'queued', message: '', stored: null };
    this.items.update(list => [...list, item]);
    return null;
  }

  /** Drops a file that is not stored (queued, failed or unknown). A stored one is removed through the server, not here. */
  discard(key: number): void {
    this.items.update(list => list.filter(i => i.key !== key || i.state === 'uploaded' || i.state === 'uploading'));
  }

  clear(): void { this.items.set([]); }

  /** Forgets the files that are stored (the list from the server now shows them). */
  dropUploaded(): void { this.items.update(list => unfinished(list)); }

  /**
   * Sends every file that is not stored yet, one after another. Never saves anything else, so it is exactly the "retry the
   * file only" action. A run that is already going makes this call a no-op.
   */
  async run(target: UploadTarget): Promise<RunSummary> {
    if (this.running) return { skipped: true, uploaded: 0, failed: 0, unknown: 0 };
    this.running = true;
    this.busy.set(true);
    const summary: RunSummary = { skipped: false, uploaded: 0, failed: 0, unknown: 0 };
    try {
      for (const item of toSend(this.items())) {
        this.items.update(l => patchItem(l, item.key, { state: 'uploading' as PendingState, message: '' }));
        let outcome: UploadOutcome;
        try {
          outcome = await this.upload(item.file, item.kind, target);
        } catch {
          outcome = { kind: 'unknown' };            // an unexpected throw is "no answer", never "stored"
        }
        this.items.update(l => l.map(i => (i.key === item.key ? applyOutcome(i, outcome) : i)));
        if (outcome.kind === 'uploaded') summary.uploaded++;
        else if (outcome.kind === 'failed') summary.failed++;
        else summary.unknown++;
      }
    } finally {
      this.running = false;
      this.busy.set(false);
    }
    return summary;
  }
}
