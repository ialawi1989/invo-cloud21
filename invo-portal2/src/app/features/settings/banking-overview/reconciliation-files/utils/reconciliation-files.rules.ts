import { ReconciliationFileKind } from '../models/reconciliation-files.types';

// ────────────────────────────────────────────────────────────────────
// Pure rules for reconciliation files. The SERVER is the authority (it checks the content, not just the name); these only
// spare the user a round trip and decide what the screens offer. Statement formats mirror the backend allowlist.
// ────────────────────────────────────────────────────────────────────

/** Statement formats the server stores (no macro workbooks). */
export const STATEMENT_EXTENSIONS = ['csv', 'tsv', 'txt', 'sta', 'mt940', '940', 'xlsx', 'xls', 'ods'] as const;
export const ATTACHMENT_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'heic', 'tiff', 'tif'] as const;

/** The server's default (BANKING_DOCUMENTS_MAX_MB). A larger limit on the server is simply not used by this check. */
export const CLIENT_MAX_BYTES = 10 * 1024 * 1024;
export const MAX_FILES_PER_RECONCILIATION = 20;

export type FileProblem = 'TYPE' | 'SIZE' | 'EMPTY' | 'LIMIT' | 'DUPLICATE';

/** The extension after the LAST dot, lower case; '' when there is none. */
export function extensionOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i < 0 || i === name.length - 1 ? '' : name.slice(i + 1).toLowerCase();
}

const allowed = (kind: ReconciliationFileKind): readonly string[] => (kind === 'statement' ? STATEMENT_EXTENSIONS : ATTACHMENT_EXTENSIONS);

/** Can this statement file be kept? (`.xlsm` and anything unknown cannot.) */
export function isStorableStatement(name: string): boolean {
  return (STATEMENT_EXTENSIONS as readonly string[]).includes(extensionOf(name));
}

/** Why a file should not even be sent, or null. */
export function precheck(file: { name: string; size: number }, kind: ReconciliationFileKind): FileProblem | null {
  if (!allowed(kind).includes(extensionOf(file.name))) return 'TYPE';
  if (file.size <= 0) return 'EMPTY';
  if (file.size > CLIENT_MAX_BYTES) return 'SIZE';
  return null;
}

/** "Keep the statement file": what the checkbox shows. */
export interface KeepFileState {
  /** Can the checkbox be ticked at all? */
  enabled: boolean;
  /** Will the file be sent after the save? A file that cannot be stored is never sent, whatever was ticked. */
  willKeep: boolean;
  /** Why it is disabled (shown as the explanation), or null. */
  reason: FileProblem | 'NO_FILE' | null;
}

export function keepFileState(file: { name: string; size: number } | null, wanted: boolean): KeepFileState {
  if (!file) return { enabled: false, willKeep: false, reason: 'NO_FILE' };
  const reason = precheck(file, 'statement');
  const enabled = reason === null;
  return { enabled, willKeep: enabled && wanted, reason };
}
