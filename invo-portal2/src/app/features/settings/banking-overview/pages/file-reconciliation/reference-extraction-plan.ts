import { ParsedCsv } from './file-reconciliation-csv';
import { CsvRow } from './file-reconciliation-engine';
import {
  ExtractResult, MAX_DESCRIPTION_LENGTH, PLACEHOLDERS, PickRule, REFERENCE_PRESETS, ReferencePreset, extractReference,
} from './reference-extraction';

// ────────────────────────────────────────────────────────────────────
// Phase R: derive a reference from the description BEFORE matching, for any file type.
//
// Nothing here touches the matching engine. The derived value is written into a NEW column ("Reference (extracted)") of a COPY
// of the parsed file; the original cells are never changed. The caller then points the reference mapping at that column.
// Matching stays exact (lower(trim())): an extracted value is only useful when it equals the ledger's reference.
// Everything is pure and runs in the browser.
// ────────────────────────────────────────────────────────────────────

/** Name of the column that receives the references (existing ones kept, empty ones filled). */
export const EXTRACTED_COLUMN = 'Reference (extracted)';

/** A user pattern longer than this is refused. */
export const MAX_PATTERN_LENGTH = 200;

/** Most reference values one Run sends to the server (it de-duplicates and sends 1000 at a time). */
export const MAX_REFERENCE_LOOKUPS = 20_000;

/** How many lines the preview shows. */
export const PREVIEW_LINES = 20;

export type ExtractMode = 'preset' | 'keyword' | 'regex' | 'heuristic';

export interface ExtractConfig {
  mode: ExtractMode;
  /** Preset mode: one bank profile, or '' for all of them. */
  presetId: string;
  /** Keyword mode: labels separated by commas, for example `Ref, Reference, REF NO, TRN, RRN, Cheque No`. */
  keyword: string;
  /** Regex mode: the user's pattern (first capture group, else the whole match). */
  pattern: string;
  pick: PickRule;
  /** Replace a reference the cell already has. Off by default: nothing is overwritten silently. */
  override: boolean;
  /** The column holding the text; null = every column of the line. */
  source: string | null;
  accountNumber?: string | null;
}

export const DEFAULT_KEYWORDS = 'Ref, Reference, REF NO, TRN, RRN, Cheque No';

export const DEFAULT_CONFIG: ExtractConfig = {
  mode: 'preset', presetId: '', keyword: DEFAULT_KEYWORDS, pattern: '', pick: 'first', override: false, source: null,
};

// ─── User patterns ───────────────────────────────────────────────────

export type PatternError = 'EMPTY' | 'TOO_LONG' | 'INVALID' | 'UNSAFE' | 'MATCHES_EMPTY';

/** A group that contains `+` or `*` and is itself repeated: `(a+)+`, `(.*)*`, `(\w+\s?)*`. */
const NESTED_QUANTIFIER = /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)\s*(?:[+*]|\{\d+,\d*\})/;
/** A repeated group of alternatives, which can overlap: `(a|aa)+`, `(x|x?)*`. */
const REPEATED_ALTERNATION = /\((?:[^()\\]|\\.)*\|(?:[^()\\]|\\.)*\)\s*(?:[+*]|\{\d+,\d*\})/;
/** A back-reference (`\1`) makes the match time unpredictable. */
const BACK_REFERENCE = /\\[1-9]/;

/**
 * Whether a user pattern is acceptable. Besides being valid and short, it must not be one of the shapes that make a regular
 * expression take exponential time on a long line: a repeated group that itself repeats, a repeated group of overlapping
 * alternatives, or a back-reference. This is a conservative check on the pattern's TEXT (it refuses some safe patterns, and does not
 * prove the rest safe); the description is also cut to 1000 characters before any pattern runs. A pattern that matches the empty
 * string is refused too: it would "find" a reference in every line.
 */
export function checkPattern(pattern: string): PatternError | null {
  const p = pattern.trim();
  if (!p) return 'EMPTY';
  if (p.length > MAX_PATTERN_LENGTH) return 'TOO_LONG';
  let rx: RegExp;
  try { rx = new RegExp(p, 'i'); } catch { return 'INVALID'; }
  if (NESTED_QUANTIFIER.test(p) || REPEATED_ALTERNATION.test(p) || BACK_REFERENCE.test(p)) return 'UNSAFE';
  if (rx.test('')) return 'MATCHES_EMPTY';
  return null;
}

// ─── The four modes ──────────────────────────────────────────────────

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Longest label first, so "REF NO" wins over "REF". Spaces inside a label match any run of spaces. */
export function keywordLabels(keyword: string): string[] {
  return keyword.split(/[,;]/).map(k => k.trim()).filter(k => k.length > 0 && k.length <= 40).slice(0, 10).sort((a, b) => b.length - a.length);
}

/** "After keyword": the text right after one of the labels, up to the next space or delimiter. */
export function keywordPreset(keyword: string): ReferencePreset | null {
  const labels = keywordLabels(keyword);
  if (!labels.length) return null;
  const alternatives = labels.map(l => escapeRegex(l).replace(/\s+/g, '\\s+')).join('|');
  return {
    id: 'keyword', label: 'Keyword', flags: 'i',
    pattern: `(?:^|[^A-Za-z0-9])(?:${alternatives})(?![A-Za-z0-9])\\s*[:#=.\\-]?\\s*([^\\s,;|()]{2,39}[^\\s,;|().:])`,
  };
}

/** Opt-in guess: a token of 8 to 24 letters or digits that has at least one digit. */
export const HEURISTIC_PRESET: ReferencePreset = { id: 'heuristic', label: 'Any token', pattern: '\\b(?=[A-Za-z0-9]*\\d)[A-Za-z0-9]{8,24}\\b' };

function presetsFor(cfg: ExtractConfig): ReferencePreset[] {
  switch (cfg.mode) {
    case 'preset': return cfg.presetId ? REFERENCE_PRESETS.filter(p => p.id === cfg.presetId) : [...REFERENCE_PRESETS];
    case 'keyword': { const k = keywordPreset(cfg.keyword); return k ? [k] : []; }
    case 'regex': return checkPattern(cfg.pattern) === null ? [{ id: 'regex', label: 'Custom', pattern: cfg.pattern.trim(), flags: 'i' }] : [];
    case 'heuristic': return [HEURISTIC_PRESET];
  }
}

/** Finds the reference(s) in one text. Every mode keeps the exclusions: IBANs, phone numbers, dates, amounts, placeholders, the account number. */
export function extractWithConfig(text: string, cfg: ExtractConfig): ExtractResult {
  const presets = presetsFor(cfg);
  if (!presets.length) return { value: '', source: null, candidates: [] };
  return extractReference(text, { presets, pick: cfg.pick, accountNumber: cfg.accountNumber });
}

// ─── Plan and apply ──────────────────────────────────────────────────

export interface ExtractionRow {
  /** What was searched (cut to the safety limit). */
  text: string;
  /** What the reference cell held before. */
  existing: string;
  /** What the extractor found ('' when nothing). */
  found: string;
  candidates: string[];
  /** The value the new column will hold. */
  final: string;
  /** `extracted` = the new value comes from the text; `kept` = the existing reference stays; `none` = nothing. */
  outcome: 'extracted' | 'kept' | 'none';
}

export interface ExtractionPlan {
  rows: ExtractionRow[];
  total: number;
  /** Lines that get a reference from the text. */
  filled: number;
  /** Lines that already had a reference and keep it. */
  kept: number;
  /** Lines with more than one candidate (the pick rule chose one). */
  multi: number;
  /** Set when the custom pattern cannot be used: nothing is extracted then. */
  patternError: PatternError | null;
}

/** True for an empty cell and for placeholders such as `-`, `N/A`, `NONREF`. */
export function isBlankReference(value: string): boolean {
  const s = value.trim();
  return !s || /^[-–—._\s]*$/.test(s) || PLACEHOLDERS.has(s.toLowerCase());
}

function textOf(row: CsvRow, source: string | null): string {
  const raw = source ? (row[source] ?? '') : Object.values(row).filter(v => v && v.trim()).join(' ');
  return raw.length > MAX_DESCRIPTION_LENGTH ? raw.slice(0, MAX_DESCRIPTION_LENGTH) : raw;
}

/**
 * What applying the config to this file would do, line by line. A reference the cell already has is kept unless `override` is on;
 * an empty or placeholder cell takes the extracted value.
 */
export function planExtraction(file: ParsedCsv, referenceCol: string | null, cfg: ExtractConfig): ExtractionPlan {
  const patternError = cfg.mode === 'regex' ? checkPattern(cfg.pattern) : null;
  const rows: ExtractionRow[] = file.rows.map(row => {
    const text = textOf(row, cfg.source);
    const existing = referenceCol ? (row[referenceCol] ?? '').trim() : '';
    const r = extractWithConfig(text, cfg);
    const has = !isBlankReference(existing);
    if (has && !(cfg.override && r.value)) {
      return { text, existing, found: r.value, candidates: r.candidates, final: existing, outcome: 'kept' as const };
    }
    return r.value
      ? { text, existing, found: r.value, candidates: r.candidates, final: r.value, outcome: 'extracted' as const }
      : { text, existing, found: '', candidates: r.candidates, final: '', outcome: 'none' as const };
  });
  return {
    rows,
    total: rows.length,
    filled: rows.filter(r => r.outcome === 'extracted').length,
    kept: rows.filter(r => r.outcome === 'kept').length,
    multi: rows.filter(r => r.candidates.length > 1).length,
    patternError,
  };
}

/** A COPY of the file with the extra column. The original cells are untouched, so applying again starts from the original. */
export function applyExtraction(file: ParsedCsv, plan: ExtractionPlan): ParsedCsv {
  const headers = file.headers.includes(EXTRACTED_COLUMN) ? [...file.headers] : [...file.headers, EXTRACTED_COLUMN];
  const rows = file.rows.map((r, i) => ({ ...r, [EXTRACTED_COLUMN]: plan.rows[i]?.final ?? '' }));
  return { ...file, headers, rows };
}

/** The first lines of the plan for the preview. */
export const previewRows = (plan: ExtractionPlan): ExtractionRow[] => plan.rows.slice(0, PREVIEW_LINES);

/** Best guess of the column that holds the free text (null = use every column). */
export function guessTextColumn(headers: readonly string[]): string | null {
  const hints = ['description', 'details', 'narration', 'narrative', 'memo', 'particulars', 'remarks', 'note'];
  for (const hint of hints) {
    const h = headers.find(x => x.toLowerCase().split(/[^a-z0-9]+/).includes(hint));
    if (h) return h;
  }
  return null;
}

/** The reference values a Run would look up: non-empty, de-duplicated, capped. Only the chosen value per line, never the extras. */
export function lookupValues(rows: readonly CsvRow[], referenceCol: string): string[] {
  const out = new Set<string>();
  for (const r of rows) {
    const v = (r[referenceCol] ?? '').trim();
    if (v) out.add(v);
    if (out.size >= MAX_REFERENCE_LOOKUPS) break;
  }
  return [...out];
}
