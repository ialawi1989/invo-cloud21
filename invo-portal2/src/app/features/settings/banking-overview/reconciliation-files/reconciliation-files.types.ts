/** What a stored file is for. Mirrors the backend's two kinds. */
export type ReconciliationFileKind = 'statement' | 'attachment';

/** A file the server holds (the answer of upload / list). */
export interface StoredFile {
  id: string;
  reconciliationId: string;
  kind: ReconciliationFileKind;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string | null;
}

/**
 * Where an upload goes. An existing period is addressed by id. A period that a save has JUST created is addressed by account +
 * start date, because the create call returns no id and the period start is unique per account (the server resolves it).
 */
export type UploadTarget =
  | { reconciliationId: string }
  | { accountId: string; from: string };

/**
 * The life of one file waiting to be stored:
 *  - `queued`: chosen, nothing sent yet;
 *  - `uploading`: one request in flight (never two for the same file);
 *  - `uploaded`: the server stored it (or already had the same bytes). Never sent again;
 *  - `failed`: the server ANSWERED with a refusal (its message is kept). Nothing was stored;
 *  - `unknown`: no usable answer (network / timeout). It may or may not be stored. Sending again is safe because the server
 *    never stores the same bytes twice for a period (it answers with the file it already holds).
 */
export type PendingState = 'queued' | 'uploading' | 'uploaded' | 'failed' | 'unknown';

export interface PendingFile {
  key: number;
  file: File;
  kind: ReconciliationFileKind;
  state: PendingState;
  /** The server's own words after a refusal. */
  message: string;
  stored: StoredFile | null;
}

/** How one upload ended, as the service reports it. */
export type UploadOutcome =
  | { kind: 'uploaded'; file: StoredFile }
  | { kind: 'failed'; message: string }
  | { kind: 'unknown' };

export interface RunSummary {
  /** The run did nothing because another run was already going. */
  skipped: boolean;
  uploaded: number;
  failed: number;
  unknown: number;
}
