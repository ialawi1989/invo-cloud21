import { cleanLabel, normaliseText } from './bank-rules.normalise';

// ────────────────────────────────────────────────────────────────────
// Phase 4B: the words of a 'contains' condition. One text holds up to 5 words or phrases that must ALL appear (AND). They are
// separated by a pipe, `|`. A literal pipe is written `\|` and a literal backslash `\\` (any other backslash is just a backslash).
// No OR, no nesting. Pure functions: the validator, the matcher, the editor and the migration all use these and nothing else to read
// or write the separator, so the format lives in one place.
// ────────────────────────────────────────────────────────────────────

export const WORD_SEPARATOR = '|';

/** Splits on every `|` that is not escaped. `\|` gives a literal pipe, `\\` a literal backslash; the pieces are NOT cleaned here. */
export function splitWords(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];
    if (c === '\\' && (next === '|' || next === '\\')) { cur += next; i++; } else if (c === '|') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}

/**
 * The words of a text, cleaned (invisible characters out, spaces collapsed): empty pieces are dropped and a word that repeats an
 * earlier one (after the matcher's own normalisation: case, Arabic marks, digits) is dropped. The count the 5-word limit applies to
 * is the length of this list.
 */
export function parseWords(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const piece of splitWords(text)) {
    const word = cleanLabel(piece);
    const key = normaliseText(word);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(word);
  }
  return out;
}

/** One word as it is written inside a text: its backslashes and pipes escaped. */
export const escapeWord = (word: string): string => word.replace(/\\/g, '\\\\').replace(/\|/g, '\\|');

/** The text that holds these words (the inverse of {@link parseWords} for a list of clean, distinct words). */
export const joinWords = (words: readonly string[]): string => words.map(escapeWord).join(' ' + WORD_SEPARATOR + ' ');

/** The normalised needles the matcher looks for: one per word. */
export const needlesOf = (text: string): string[] => parseWords(text).map(normaliseText);
