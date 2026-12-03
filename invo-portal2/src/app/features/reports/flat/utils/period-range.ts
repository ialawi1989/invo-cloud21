/** The dates a period row covers: a day, a month written "March/2026" or a year, never wider than the report's own range. */
export function periodRange(value: unknown, kind: 'day' | 'month' | 'year', from?: string | null, to?: string | null): { from: string; to: string } | null {
  let start: Date;
  let end: Date;
  if (kind === 'day') {
    start = end = new Date(value as string);
  } else if (kind === 'year') {
    const y = Number(value);
    start = new Date(y, 0, 1);
    end = new Date(y, 11, 31);
  } else {
    // the backend pads the month name with spaces: "March    /2026"
    const [name, year] = String(value).split('/');
    const month = MONTHS.indexOf(name?.trim().toLowerCase());
    if (month < 0) return null;
    start = new Date(Number(year), month, 1);
    end = new Date(Number(year), month + 1, 0);
  }
  if (!value || isNaN(start.getTime()) || isNaN(end.getTime())) return null;
  let a = iso(start);
  let b = iso(end);
  if (from && a < from.slice(0, 10)) a = from.slice(0, 10);
  if (to && b > to.slice(0, 10)) b = to.slice(0, 10);
  return a <= b ? { from: a, to: b } : null;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const iso = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
