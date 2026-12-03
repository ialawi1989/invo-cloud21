// ────────────────────────────────────────────────────────────────────
// Reference extraction — CORE SLICE (Phase 1A).
//
// Some banks leave the Reference column empty and put the reference
// inside the free-text description (MT940 :86:, CSV, Excel). This pure
// module derives a candidate reference from that text. It never touches
// the matching engine: a caller uses the value to PRE-FILL a field.
//
// This slice ships the bank presets + the exclusions + the pick rule.
// Keyword / custom-regex / heuristic modes, the preview panel and the
// "override existing" switch belong to Phase R and build on `extractReference`.
// ────────────────────────────────────────────────────────────────────

/** One bank profile. Adding a bank is one entry here. */
export interface ReferencePreset {
  id: string;
  label: string;
  /** Regex source (no delimiters). */
  pattern: string;
  /** Regex flags; `g` is always added. */
  flags?: string;
}

/** Plain exported constant: add a bank by appending one entry. */
export const REFERENCE_PRESETS: readonly ReferencePreset[] = [
  { id: 'bbk', label: 'BBK', pattern: '\\b601[A-Z0-9]{9,14}\\b' },
];

/** Which candidate wins when a line has several. */
export type PickRule = 'first' | 'last' | 'longest';

export interface ExtractOptions {
  /** Presets to try, in order. Defaults to {@link REFERENCE_PRESETS}. */
  presets?: readonly ReferencePreset[];
  pick?: PickRule;
  /** The bank account's own number: never a reference. */
  accountNumber?: string | null;
}

export interface ExtractResult {
  /** The chosen reference, or '' when nothing usable was found. */
  value: string;
  /** `preset:<id>` of the winning candidate, or null. */
  source: string | null;
  /** Every usable candidate, in text order (de-duplicated), including the chosen one. */
  candidates: string[];
}

/** The description is capped before any regex runs (bounded runtime on hostile input). */
export const MAX_DESCRIPTION_LENGTH = 1000;

const EMPTY: ExtractResult = { value: '', source: null, candidates: [] };

/** Text spans that can never hold a reference: IBANs, phone numbers, dates and amounts. */
const EXCLUSION_PATTERNS: readonly RegExp[] = [
  /\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/g,                          // IBAN
  /(?:PHONE|TEL|MOBILE|MOB)[\s:./-]*\+?\d[\d\s-]{5,}\d(?![A-Za-z0-9])/gi, // "PHONE: 3612 3456" (stops before a following word such as "601FIO...")
  /\+\d{6,}/g,                                                  // international number
  /\b\d{8}\b/g,                                                 // 8-digit mobile / compact date
  /\b\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}\b/g,                       // 2026-11-20, 20/11/2026
  /\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b|\b\d+\.\d{2,3}\b/g,         // 1,250.500 / 12.500
];

export const PLACEHOLDERS = new Set(['nonref', 'none', 'noref', 'n/a', 'na', 'null', 'nil', '-', '--', '.']);

interface Span { start: number; end: number }

function exclusionSpans(text: string): Span[] {
  const spans: Span[] = [];
  for (const re of EXCLUSION_PATTERNS) {
    const rx = new RegExp(re.source, re.flags);
    for (const m of text.matchAll(rx)) spans.push({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
  }
  return spans;
}

const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end;
const alnum = (s: string) => s.replace(/[^A-Za-z0-9]/g, '').toLowerCase();

/**
 * Finds the reference inside a free-text description using the bank presets.
 * Exclusions apply to every candidate: IBANs, phone numbers, dates, amounts, placeholders
 * (NONREF / NONE …) and the account number. When several candidates remain the {@link PickRule}
 * decides (default: first); all of them stay in `candidates` for a preview.
 */
export function extractReference(text: string | null | undefined, options: ExtractOptions = {}): ExtractResult {
  if (typeof text !== 'string' || !text) return EMPTY;
  const input = text.length > MAX_DESCRIPTION_LENGTH ? text.slice(0, MAX_DESCRIPTION_LENGTH) : text;
  const presets = options.presets ?? REFERENCE_PRESETS;
  const spans = exclusionSpans(input);
  const account = options.accountNumber ? alnum(options.accountNumber) : '';

  const found: { value: string; source: string; at: number }[] = [];
  for (const preset of presets) {
    let rx: RegExp;
    try {
      rx = new RegExp(preset.pattern, (preset.flags ?? '').replace(/g/g, '') + 'g');
    } catch { continue; }
    for (const m of input.matchAll(rx)) {
      const value = (m[1] ?? m[0]).trim();
      const at = m.index ?? 0;
      if (!value) continue;
      const span = { start: at, end: at + m[0].length };
      if (spans.some(s => overlaps(s, span))) continue;
      if (PLACEHOLDERS.has(value.toLowerCase())) continue;
      if (account && alnum(value) === account) continue;
      found.push({ value, source: `preset:${preset.id}`, at });
    }
  }
  if (!found.length) return EMPTY;

  found.sort((a, b) => a.at - b.at);
  const seen = new Set<string>();
  const unique = found.filter(f => (seen.has(f.value) ? false : (seen.add(f.value), true)));
  const rule = options.pick ?? 'first';
  const chosen = rule === 'last' ? unique[unique.length - 1]
    : rule === 'longest' ? unique.reduce((best, f) => (f.value.length > best.value.length ? f : best), unique[0])
    : unique[0];
  return { value: chosen.value, source: chosen.source, candidates: unique.map(f => f.value) };
}
