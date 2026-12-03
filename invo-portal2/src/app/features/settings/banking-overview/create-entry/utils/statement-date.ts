// ────────────────────────────────────────────────────────────────────
// Statement dates: everything that reads a date out of a bank file, or out of a server answer, and turns it into the
// one format the rest of the code and the backend use: `YYYY-MM-DD`.
//
// PURE and timezone-independent on purpose: no `new Date(string)` (it reads `2026-11-05` as UTC midnight but
// `05/11/2026` as US month-first, and shifts a day in some timezones), and no `toISOString()` (always UTC).
// Calendar dates are built from their parts; the only place a timezone matters is `serverDateToIso`, where the offset is
// an explicit argument.
// ────────────────────────────────────────────────────────────────────

/** Order of the three parts of a numeric date: year-month-day, day-month-year, month-day-year. */
export type DateOrder = 'ymd' | 'dmy' | 'mdy';

/**
 * A parsed statement date. `iso` is set when the text says which part is the day; when it cannot (`05/11/2026`: 5 Nov or
 * 11 May) `iso` is '' and `choices` holds both readings, day-first first. Callers must NOT pick one silently.
 */
export interface ParsedStatementDate {
  iso: string;
  choices: string[];
}

const pad2 = (n: number) => String(n).padStart(2, '0');
export const isoFromParts = (y: number, m: number, d: number): string => `${y}-${pad2(m)}-${pad2(d)}`;

const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const validParts = (y: number, m: number, d: number): boolean =>
  y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m);

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

/** `26` -> 2026, `85` -> 1985 (the usual two-digit pivot); four digits are kept. */
function toYear(text: string): number {
  const n = Number(text);
  if (text.length === 4) return n;
  return n < 70 ? 2000 + n : 1900 + n;
}

/** Excel's 1900 date system (the one files use): serial 1 is 1900-01-01; the fake 29 Feb 1900 (serial 60) does not exist. */
export function excelSerialToIso(serial: number): string {
  if (!Number.isFinite(serial) || serial < 1 || serial >= 2958466) return '';
  const whole = Math.floor(serial);
  if (whole === 60) return '';
  // From serial 61 on the epoch is 1899-12-30 (it absorbs the phantom leap day); before that it is 1899-12-31.
  const epoch = whole > 60 ? Date.UTC(1899, 11, 30) : Date.UTC(1899, 11, 31);
  const d = new Date(epoch + whole * 86_400_000);
  return isoFromParts(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** `2026-11-05 14:30:00`, `2026-11-05T00:00:00Z`, `05/11/2026 9:05 PM`: the time part is dropped, the calendar date is kept as written. */
function stripTime(s: string): string {
  return s.replace(/[T\s]+\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*(?:[AaPp][Mm])?\s*(?:Z|[+-]\d{2}:?\d{2})?$/, '').trim();
}

const TRIPLE = /^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})$/;

type Reading = { kind: 'sure'; iso: string } | { kind: 'ambiguous'; dmy: string; mdy: string } | null;

/** Reads a numeric `a/b/c` date. `forced` only matters when day and month cannot be told apart. */
function readTriple(s: string, forced: DateOrder | null): Reading {
  const m = TRIPLE.exec(s);
  if (!m) return null;
  const [a, b, c] = [m[1], m[2], m[3]];
  if (a.length === 4) {                                   // 2026-11-05, 2026/11/05
    const [y, mo, d] = [Number(a), Number(b), Number(c)];
    return validParts(y, mo, d) ? { kind: 'sure', iso: isoFromParts(y, mo, d) } : null;
  }
  if (c.length !== 4 && c.length !== 2) return null;
  const y = toYear(c);
  const [x, z] = [Number(a), Number(b)];
  const dmy = validParts(y, z, x) ? isoFromParts(y, z, x) : '';
  const mdy = validParts(y, x, z) ? isoFromParts(y, x, z) : '';
  if (dmy && !mdy) return { kind: 'sure', iso: dmy };      // 13/11/2026
  if (mdy && !dmy) return { kind: 'sure', iso: mdy };      // 11/13/2026
  if (!dmy || !mdy) return null;
  if (dmy === mdy) return { kind: 'sure', iso: dmy };      // 05/05/2026
  if (forced === 'dmy') return { kind: 'sure', iso: dmy };
  if (forced === 'mdy') return { kind: 'sure', iso: mdy };
  return { kind: 'ambiguous', dmy, mdy };
}

/**
 * Turns one cell into `YYYY-MM-DD`. Understands ISO and `yyyy-mm-dd hh:mm:ss`, `dd/mm/yyyy` and `mm/dd/yyyy` (see
 * {@link ParsedStatementDate}), `5 Jan 2024`, `Jan 5, 2024`, `20261105`, `261105` (YYMMDD), Excel serials (a number, or a
 * five-digit text) and `Date` objects (read by their LOCAL calendar day). Returns null when it is not a date.
 * `order` settles day-versus-month when the column was decided (see {@link detectDateOrder}) or the user chose.
 */
export function parseStatementDate(value: unknown, order: DateOrder | null = null): ParsedStatementDate | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : { iso: isoFromParts(value.getFullYear(), value.getMonth() + 1, value.getDate()), choices: [] };
  }
  if (typeof value === 'number') {
    const iso = excelSerialToIso(value);
    return iso ? { iso, choices: [] } : null;
  }
  if (typeof value !== 'string') return null;
  const s = stripTime(value.trim());
  if (!s) return null;

  if (/^\d{8}$/.test(s)) {
    const [y, mo, d] = [Number(s.slice(0, 4)), Number(s.slice(4, 6)), Number(s.slice(6))];
    return validParts(y, mo, d) ? { iso: isoFromParts(y, mo, d), choices: [] } : null;
  }
  if (/^\d{6}$/.test(s)) {                                // YYMMDD
    const [y, mo, d] = [toYear(s.slice(0, 2)), Number(s.slice(2, 4)), Number(s.slice(4))];
    return validParts(y, mo, d) ? { iso: isoFromParts(y, mo, d), choices: [] } : null;
  }
  if (/^\d{5}(?:\.\d+)?$/.test(s)) {                      // Excel serial written as text
    const iso = excelSerialToIso(Number(s));
    return iso ? { iso, choices: [] } : null;
  }

  // 05 Nov 2026, 05-Nov-2026, 5 November 2026
  let t = /^(\d{1,2})[ .\-/]+([A-Za-z]{3,9})\.?[ .\-/,]+(\d{2}|\d{4})$/.exec(s);
  if (t && MONTHS[t[2].toLowerCase()]) {
    const [y, mo, d] = [toYear(t[3]), MONTHS[t[2].toLowerCase()], Number(t[1])];
    return validParts(y, mo, d) ? { iso: isoFromParts(y, mo, d), choices: [] } : null;
  }
  // Nov 5, 2026
  t = /^([A-Za-z]{3,9})\.?[ .\-/]+(\d{1,2})(?:st|nd|rd|th)?[ .\-/,]+(\d{2}|\d{4})$/.exec(s);
  if (t && MONTHS[t[1].toLowerCase()]) {
    const [y, mo, d] = [toYear(t[3]), MONTHS[t[1].toLowerCase()], Number(t[2])];
    return validParts(y, mo, d) ? { iso: isoFromParts(y, mo, d), choices: [] } : null;
  }

  const r = readTriple(s, order === 'dmy' || order === 'mdy' ? order : null);
  if (!r) return null;
  return r.kind === 'sure' ? { iso: r.iso, choices: [] } : { iso: '', choices: [r.dmy, r.mdy] };
}

export interface DateColumnOrder {
  /** The order the whole column agrees on, or null when it cannot be told. */
  order: DateOrder | null;
  /** True when some values stay unresolved: ask the user instead of guessing. */
  ambiguous: boolean;
  /** True when the column mixes day-first and month-first proof (a broken file). */
  conflict: boolean;
}

/**
 * Decides day-first versus month-first from the WHOLE column, not one cell: a single `13/11/2026` proves day-first for every
 * other `05/11/2026` in that file. When no value proves it, the column is ambiguous and the user must choose.
 */
export function detectDateOrder(values: readonly unknown[]): DateColumnOrder {
  let dayFirst = 0;
  let monthFirst = 0;
  let unresolved = 0;
  let sawYmd = false;
  for (const raw of values) {
    if (typeof raw !== 'string') continue;
    const s = stripTime(raw.trim());
    const m = TRIPLE.exec(s);
    if (!m) continue;
    if (m[1].length === 4) { sawYmd = true; continue; }
    const r = readTriple(s, null);
    if (!r) continue;
    if (r.kind === 'ambiguous') { unresolved++; continue; }
    const [x, z] = [Number(m[1]), Number(m[2])];
    if (x > 12 && z <= 12) dayFirst++;
    else if (z > 12 && x <= 12) monthFirst++;
  }
  if (dayFirst && monthFirst) return { order: null, ambiguous: true, conflict: true };
  if (dayFirst) return { order: 'dmy', ambiguous: false, conflict: false };
  if (monthFirst) return { order: 'mdy', ambiguous: false, conflict: false };
  if (unresolved) return { order: null, ambiguous: true, conflict: false };
  return { order: sawYmd ? 'ymd' : null, ambiguous: false, conflict: false };
}

/**
 * A date that came FROM THE SERVER (ledger rows, lock dates). A bare `2026-11-05` is a calendar date and is returned as is.
 * A date-time (`2026-12-31T21:00:00.000Z`) is an instant: it is read in `offsetMinutes` (the company's / browser's
 * offset, `undefined` = this browser's own) so a UTC midnight does not land on the previous day. '' when unreadable.
 */
export function serverDateToIso(value: unknown, offsetMinutes?: number): string {
  if (value == null || value === '') return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    const [y, m, d] = value.trim().split('-').map(Number);
    return validParts(y, m, d) ? value.trim() : '';
  }
  const t = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(t.getTime())) return '';
  if (offsetMinutes === undefined) return isoFromParts(t.getFullYear(), t.getMonth() + 1, t.getDate());
  const shifted = new Date(t.getTime() + offsetMinutes * 60_000);
  return isoFromParts(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
}

/** Whole days between two `YYYY-MM-DD` dates (DST-proof: both are read as UTC midnights); Infinity when unreadable. */
export function daysBetween(a: string, b: string): number {
  const p = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8))) : NaN;
  const x = p(a); const y = p(b);
  return Number.isNaN(x) || Number.isNaN(y) ? Number.POSITIVE_INFINITY : Math.abs(Math.round((x - y) / 86_400_000));
}

/** `YYYY-MM-DD` plus `days` (UTC arithmetic: no DST, no timezone); '' when unreadable. */
export function addDaysIso(iso: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const d = new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8)) + days));
  return isoFromParts(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** The ledger's exclusive upper bound: the server adds one day to `toDate`, so a one-day query sends `from = to = day`. */
export const exclusiveToDate = (toIso: string): string => addDaysIso(toIso, 1);
