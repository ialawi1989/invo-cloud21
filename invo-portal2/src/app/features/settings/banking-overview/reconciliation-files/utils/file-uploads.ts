import { signal } from '@angular/core';

import { ReconciliationFilesService } from '../services/reconciliation-files.service';
import { ReconciliationFileKind, UploadTarget } from '../models/reconciliation-files.types';
import { UploadQueue } from './upload-queue';

/**
 * What a screen holds to get its files stored AFTER its own save: the queue, and where the files go.
 * The page and the reconciliation form both use this one class, so the "save first, then send the files, and stay if a file
 * did not make it" behaviour lives in one place.
 *
 * It never saves a reconciliation. `flush` only sends files, so calling it again after a failure is exactly "retry the file".
 */
export class FileUploads {
  readonly queue: UploadQueue;
  /** Where the last flush sent (and where "Retry upload" sends). Null before the first flush. */
  readonly target = signal<UploadTarget | null>(null);

  constructor(service: Pick<ReconciliationFilesService, 'upload'>) {
    this.queue = new UploadQueue((file, kind, target) => service.upload(file, kind, target));
  }

  /** True while a file is not safely stored: the user must be warned before leaving. */
  hasUnfinished(): boolean { return this.queue.hasUnfinished(); }

  /** Starts a new batch with one file (a new save replaces whatever an earlier, abandoned save left behind). Returns false if the queue refused it. */
  startWith(file: File, kind: ReconciliationFileKind): boolean {
    this.queue.clear();
    return this.queue.add(file, kind) === null;
  }

  /**
   * Sends every file that is not stored yet to `target`. Resolves true when nothing is left unstored (or there was nothing to
   * send), false when a file was refused or got no answer: the caller then stays on its screen and offers the file-only retry.
   */
  async flush(target: UploadTarget): Promise<boolean> {
    this.target.set(target);
    if (!this.queue.items().length) return true;
    await this.queue.run(target);
    return !this.queue.hasUnfinished();
  }
}
