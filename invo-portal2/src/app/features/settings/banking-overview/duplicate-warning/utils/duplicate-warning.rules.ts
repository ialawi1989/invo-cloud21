// ────────────────────────────────────────────────────────────────────
// Duplicate statement warning: the pure rules. A warning only. Nothing here blocks anything.
//   - overlap: the statement's date range (min..max of its readable dates) against the from..to of the account's saved periods,
//     INCLUSIVELY (a period that ends on the statement's first day overlaps; one day apart does not);
//   - same file: a list of remembered file hashes, newest last, at most HASH_CAP per account.
// ────────────────────────────────────────────────────────────────────

export interface DateRange { from: string; to: string }

/** A saved period of the account, as the list call returns it (any status). */
export interface PeriodLike { id: string; from: string | null; to: string | null; status: string }

/** What is remembered of a saved statement file: the hash, the file name and when it was saved. Never the content. */
export interface SavedHash { hash: string; name: string; savedAt: string }

/** At most this many remembered files per account; the oldest is dropped. */
export const HASH_CAP = 50;
/** How many overlapping periods the banner names before "and N more". */
export const OVERLAP_LIST_CAP = 3;

const ISO = /^(\d{4})-(\d{2})-(\d{2})/;

/** `yyyy-MM-dd` of a real calendar day from a date or a date-time text; null for anything else. */
export function dayOf(text: string | null | undefined): string | null {
  const m = typeof text === 'string' ? ISO.exec(text.trim()) : null;
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** The first and last readable day of a statement; null when no date can be read. */
export function statementRange(dates: readonly (string | null | undefined)[]): DateRange | null {
  let from: string | null = null;
  let to: string | null = null;
  for (const raw of dates) {
    const d = dayOf(raw);
    if (!d) continue;
    if (from === null || d < from) from = d;
    if (to === null || d > to) to = d;
  }
  return from && to ? { from, to } : null;
}

/** The periods that overlap the range, inclusive at both ends, oldest first. A period without readable bounds is skipped. */
export function overlappingPeriods(range: DateRange | null, periods: readonly PeriodLike[]): PeriodLike[] {
  if (!range) return [];
  return periods
    .filter(p => {
      const from = dayOf(p.from);
      const to = dayOf(p.to);
      return !!from && !!to && from <= range.to && to >= range.from;
    })
    .sort((a, b) => (dayOf(a.from)! < dayOf(b.from)! ? -1 : dayOf(a.from)! > dayOf(b.from)! ? 1 : 0));
}

/** The first `cap` items and how many were left out. */
export function capList<T>(items: readonly T[], cap = OVERLAP_LIST_CAP): { shown: T[]; more: number } {
  return { shown: items.slice(0, cap), more: Math.max(0, items.length - cap) };
}

/** Adds a file to the remembered list (newest last). The same hash is moved, not repeated; beyond the cap the oldest go. */
export function pushHash(entries: readonly SavedHash[], entry: SavedHash, cap = HASH_CAP): SavedHash[] {
  const next = [...entries.filter(e => e.hash !== entry.hash), entry];
  return next.length > cap ? next.slice(next.length - cap) : next;
}

/** The remembered entry with this hash, if any. */
export function findHash(entries: readonly SavedHash[], hash: string | null): SavedHash | null {
  if (!hash) return null;
  for (let i = entries.length - 1; i >= 0; i--) if (entries[i].hash === hash) return entries[i];
  return null;
}
