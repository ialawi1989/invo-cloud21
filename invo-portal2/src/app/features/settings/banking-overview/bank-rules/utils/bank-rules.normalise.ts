// Normalisation of rule text and statement text, applied to BOTH before matching:
//   NFKC; strip bidi override/isolate/embedding and zero-width controls; lowercase; strip Arabic diacritics and tatweel;
//   Arabic-Indic and Extended Arabic-Indic digits to ASCII; collapse whitespace.
// Arabic LETTERS are not folded (alef variants, ya / alef maqsura, ta marbuta stay as they are).

/** Zero-width, bidi (LRM RLM LRE RLE PDF LRO RLO, isolates) and invisible formatting characters, soft hyphen, BOM, and other C0 controls. */
// eslint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;

/** Arabic small marks and harakat, superscript alef, Quranic marks, and tatweel. */
const ARABIC_MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED\u0640]/g;

const ARABIC_INDIC = /[\u0660-\u0669]/g;
const EXTENDED_ARABIC_INDIC = /[\u06F0-\u06F9]/g;

/** Removes the invisible and control characters and collapses whitespace: for names and descriptions that are DISPLAYED. */
export function cleanLabel(text: string): string {
  return text.replace(CONTROLS, '').replace(/\s+/g, ' ').trim();
}

/** The same invisible characters removed, nothing else changed: for a pattern's source (whitespace inside a pattern is the user's). */
export function stripInvisible(text: string): string {
  return text.replace(CONTROLS, '');
}

export function normaliseText(text: string): string {
  return text
    .normalize('NFKC')
    .replace(CONTROLS, '')
    .toLowerCase()                                              // locale-independent: no Turkish dotless i
    .replace(ARABIC_MARKS, '')
    .replace(ARABIC_INDIC, c => String(c.charCodeAt(0) - 0x0660))
    .replace(EXTENDED_ARABIC_INDIC, c => String(c.charCodeAt(0) - 0x06f0))
    .replace(/\s+/g, ' ')
    .trim();
}
