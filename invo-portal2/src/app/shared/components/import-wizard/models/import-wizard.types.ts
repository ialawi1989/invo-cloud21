// ────────────────────────────────────────────────────────────────────
// Public types for `<app-import-wizard>`.
//
// A wizard instance is configured at open-time by the calling feature
// — the wizard owns the UI (upload → preview → options? → importing
// → complete), and the feature provides:
//
//   • the column schema (drives the CSV parser + preview table)
//   • the per-row validator
//   • optional import-mode radios for the Options step
//   • the submit fn (called with the rows that passed validation)
//
// Keeping the contract narrow makes this re-usable for any "paste/CSV
// → review → import" flow in the app.
// ────────────────────────────────────────────────────────────────────

/** Cell map keyed by `column.key`, all values trimmed. CSV is string-
 *  only at the wire — coerce inside `validate` / `submit`. */
export type ImportRow = Record<string, string>;

export interface ImportColumn {
  /** Stable key — also used as the CSV column name when the user
   *  uploads a file with a header row. */
  key:   string;
  /** Localised header shown in the preview table. Also accepted as
   *  a header-row match. */
  label: string;
}

export interface ImportMode {
  value:       string;
  label:       string;
  description: string;
  /** Renders a small warning chip next to the radio. Use for
   *  destructive modes ("override / replace all"). */
  warn?:       boolean;
}

/** One row (or record) the import could not write, with why. */
export interface ImportErrorItem {
  /** 1-based data row in the file, when the backend knows it. */
  row?:     number;
  name:     string;
  error:    string;
  /** Which part of a multi-part import (e.g. 'products', 'options'). */
  section?: string;
}

/** Per-part totals for imports that write several kinds of record. */
export interface ImportSectionCounts {
  key:     string;
  /** i18n key or plain label; the wizard translates it when it can. */
  label?:  string;
  created: number;
  updated: number;
  skipped: number;
  failed:  number;
}

export interface ImportSummaryCounts {
  total:      number;
  /** Everything written: `created + updated` when those are reported. */
  successful: number;
  failed:     number;
  skipped:    number;
  /** New records. Set (together with `updated`) when the backend can tell
   *  creates from updates — the Done step then shows "Created / Updated"
   *  instead of one "Imported" number. */
  created?:   number;
  /** Existing records that were matched and updated. */
  updated?:   number;
  /** Every row that was not imported, with its reason. Shown on the Done
   *  step and downloadable as CSV. */
  errors?:    ImportErrorItem[];
  sections?:  ImportSectionCounts[];
}

/** What to do with a row that matches a record that already exists. */
export type ImportOnExisting = 'update' | 'skip';
/** What an empty cell means on an existing record. */
export type ImportEmptyCells = 'keep' | 'clear';

/** Options-step toggles for "this row already exists" handling. */
export interface ImportExistingConfig {
  default?: ImportOnExisting;
  /** i18n key for the section title. Defaults to "Existing records". */
  label?: string;
  /** Also offer "Empty cells: Keep the current value / Clear the value". */
  emptyCells?: boolean;
  /** i18n key for the line under the empty-cells toggle. */
  emptyCellsHint?: string;
}

export interface ImportSubmitOptions {
  /** Line (1-based data row in the pasted / uploaded file) of each submitted row, in order.
   *  Backends number errors by position in the request; `toImportResult` maps that back. */
  lines:          number[];
  mode:           string;
  skipDuplicates: boolean;
  onExisting:     ImportOnExisting;
  emptyCells:     ImportEmptyCells;
}

export interface ImportSubmitResult {
  ok:    boolean;
  /** Inline error to surface on the Importing step. */
  msg?:  string;
  /** Counts shown on the Complete step. If omitted, the wizard
   *  derives them from the rows it sent. */
  result?: ImportSummaryCounts;
}

/** Upload a single non-tabular file (e.g. an Invo `.invobk` backup) instead of
 *  pasting / picking CSV rows. The Preview step lists `inspect()`'s sections. */
export interface ImportFileSource {
  /** `accept` attribute and the extension the file name must end with. */
  accept:    string;
  extension: string;
  /** i18n keys for the drop-zone texts. */
  dropTitle?: string;
  dropHint?:  string;
  /** Reads the file locally and says what is in it. Throw to reject it. */
  inspect: (file: File) => Promise<{ sections: { label: string; count: number }[] }>;
}

export interface ImportWizardConfig {
  /** Modal title. Leave undefined to fall back to a generic
   *  "Import" header. */
  title?: string;
  /** Optional one-line intro shown above the upload zone. */
  hint?:  string;
  /** Optional pill: "Importing into <name>". */
  scope?: { label: string; value: string };

  /** Column schema. Order = preview table column order and CSV
   *  cell index. */
  columns: ImportColumn[];

  /** Sample rows for the downloadable templates. First entry is
   *  treated as the header row and is also reused for both the
   *  CSV and XLSX downloads. */
  templateRows: (string | number)[][];
  /** Filename stem (no extension) for the downloaded templates. */
  templateName: string;

  /** Per-row validator. Return an `errors` array; non-empty
   *  flags the row as invalid (it won't be sent to `submit`). */
  validate?: (cells: ImportRow) => { errors: string[] };
  /** Returns a stable key per row used to detect duplicates.
   *  Default: the first column's value. Return `''` (or omit
   *  the column from `columns`) to disable dedup. */
  duplicateKey?: (cells: ImportRow) => string;

  /** Optional import-mode radio set. If empty/undefined, the
   *  Options step is skipped and submit runs directly. */
  modes?:       ImportMode[];
  defaultMode?: string;

  /** Adds the "Existing records: Update them / Skip them" choice (and
   *  optionally "Empty cells") to the Options step. Pair it with a backend
   *  that reports `created` / `updated` so the Done step can say which. */
  existing?: ImportExistingConfig;

  /** Called once before `submit`. Return a non-empty string to
   *  abort with that message (e.g. "an import is already in
   *  progress for this label"). */
  preflight?: () => Promise<string | null>;

  /** Switches the Upload step to a single-file drop zone. Use `submitFile`
   *  instead of `submit`; `columns` / `templateRows` are not used. */
  fileSource?: ImportFileSource;
  submitFile?: (file: File, opts: ImportSubmitOptions) => Promise<ImportSubmitResult>;
  checkFile?:  (file: File, opts: ImportSubmitOptions) => Promise<ImportSubmitResult>;

  /** Optional server-side dry run. When set, a Review step runs it after the
   *  options and shows what WILL be created / updated / skipped and which rows
   *  will fail, with reasons, before anything is written. Same contract as
   *  `submit`; the backend must not write. */
  check?: (rows: ImportRow[], opts: ImportSubmitOptions) => Promise<ImportSubmitResult>;

  /** Final submit. Receives the rows that passed validation
   *  (and weren't skipped as duplicates). */
  submit: (
    rows: ImportRow[],
    opts: ImportSubmitOptions,
  ) => Promise<ImportSubmitResult>;

  /** Optional Guidelines block rendered at the bottom of the
   *  Upload step. Each section is a titled bullet list (i18n
   *  keys); `tip` renders as a single blue tip box below. */
  notes?: {
    /** "Import Guidelines" header — i18n key. Defaults to a
     *  generic "Import Guidelines" if omitted. */
    title?:    string;
    sections?: { title: string; items: string[] }[];
    tip?:      string;
  };
}

/** Internal — what the wizard tracks per parsed row. */
export interface AnnotatedRow {
  cells:   ImportRow;
  /** 1-based line number in the source paste, for "row 5: Missing
   *  barcode" style error messages. */
  line:    number;
  status:  'valid' | 'invalid' | 'duplicate';
  errors:  string[];
}
