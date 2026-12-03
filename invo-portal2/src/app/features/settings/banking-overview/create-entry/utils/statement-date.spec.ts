import { describe, it, expect } from 'vitest';

import { parseMt940 } from '../../pages/file-reconciliation/utils/file-reconciliation-mt940';
import {
  addDaysIso, daysBetween, detectDateOrder, excelSerialToIso, exclusiveToDate, parseStatementDate, serverDateToIso,
} from './statement-date';

describe('parseStatementDate: sure readings', () => {
  const cases: [string, string, string | null][] = [
    // [description, input, expected ISO]
    ['ISO date', '2026-11-05', '2026-11-05'],
    ['ISO with slashes', '2026/11/05', '2026-11-05'],
    ['text yyyy-mm-dd hh:mm:ss (Excel export format)', '2026-11-05 14:30:00', '2026-11-05'],
    ['ISO date-time at UTC midnight is NOT shifted', '2026-11-05T00:00:00.000Z', '2026-11-05'],
    ['ISO date-time late evening is NOT shifted', '2026-11-05T23:59:59Z', '2026-11-05'],
    ['ISO with offset', '2026-11-05T21:30:00+03:00', '2026-11-05'],
    ['day-first proven by the day (13)', '13/11/2026', '2026-11-13'],
    ['month-first proven by the day (13)', '11/13/2026', '2026-11-13'],
    ['same day and month', '05/05/2026', '2026-05-05'],
    ['dotted', '31.12.2026', '2026-12-31'],
    ['1 January', '01/01/2027', '2027-01-01'],
    ['31 December', '31/12/2026', '2026-12-31'],
    ['with a time and PM', '25/11/2026 9:05 PM', '2026-11-25'],
    ['compact yyyymmdd', '20261105', '2026-11-05'],
    ['YYMMDD', '261105', '2026-11-05'],
    ['month name, day first', '5 Jan 2024', '2024-01-05'],
    ['month name with dashes', '05-Nov-2026', '2026-11-05'],
    ['month name first', 'Jan 5, 2024', '2024-01-05'],
    ['long month', '5 November 2026', '2026-11-05'],
    ['two-digit year, 2000s', '25/11/26', '2026-11-25'],
    ['two-digit year, 1900s', '25/11/85', '1985-11-25'],
    ['leap day', '29/02/2028', '2028-02-29'],
    ['Excel serial as text', '45292', '2024-01-01'],
    ['not a date', 'hello', null],
    ['impossible day', '31/04/2026', null],
    ['not a leap year', '29/02/2027', null],
    ['month 13 both ways', '13/13/2026', null],
    ['empty', '', null],
    ['whitespace', '   ', null],
  ];
  it.each(cases)('%s', (_name, input, expected) => {
    const r = parseStatementDate(input);
    expect(r ? r.iso : null).toBe(expected);
    if (r) expect(r.choices).toEqual([]);
  });
});

describe('parseStatementDate: day versus month', () => {
  it('05/11/2026 is ambiguous: no guess, both readings offered (day-first first)', () => {
    expect(parseStatementDate('05/11/2026')).toEqual({ iso: '', choices: ['2026-11-05', '2026-05-11'] });
    expect(parseStatementDate('05-11-2026 10:00')).toEqual({ iso: '', choices: ['2026-11-05', '2026-05-11'] });
  });
  it('a decided column order settles it', () => {
    expect(parseStatementDate('05/11/2026', 'dmy')).toEqual({ iso: '2026-11-05', choices: [] });
    expect(parseStatementDate('05/11/2026', 'mdy')).toEqual({ iso: '2026-05-11', choices: [] });
  });
  it('the order never overrides a value that proves its own order', () => {
    expect(parseStatementDate('13/11/2026', 'mdy')?.iso).toBe('2026-11-13');
    expect(parseStatementDate('2026-11-05', 'mdy')?.iso).toBe('2026-11-05');
  });
});

describe('parseStatementDate: other inputs', () => {
  it('Excel serial numbers', () => {
    expect(parseStatementDate(45292)?.iso).toBe('2024-01-01');
    expect(parseStatementDate(44927)?.iso).toBe('2023-01-01');
    expect(parseStatementDate(45292.75)?.iso).toBe('2024-01-01');       // the time of day is ignored
  });
  it('a Date object is read by its local calendar day, at midnight and just before it', () => {
    expect(parseStatementDate(new Date(2026, 11, 31, 0, 0, 0))?.iso).toBe('2026-12-31');
    expect(parseStatementDate(new Date(2026, 11, 31, 23, 59, 59))?.iso).toBe('2026-12-31');
    expect(parseStatementDate(new Date(2027, 0, 1, 0, 0, 0))?.iso).toBe('2027-01-01');
    expect(parseStatementDate(new Date('nope'))).toBeNull();
  });
  it('other types are not dates', () => {
    expect(parseStatementDate(null)).toBeNull();
    expect(parseStatementDate(undefined)).toBeNull();
    expect(parseStatementDate({})).toBeNull();
  });
});

describe('excelSerialToIso', () => {
  it.each([
    [1, '1900-01-01'], [59, '1900-02-28'], [61, '1900-03-01'], [44927, '2023-01-01'], [45292, '2024-01-01'], [45657, '2024-12-31'],
  ])('serial %i is %s', (serial, iso) => expect(excelSerialToIso(serial)).toBe(iso));
  it('the phantom 29 Feb 1900 and out-of-range serials are nothing', () => {
    expect(excelSerialToIso(60)).toBe('');
    expect(excelSerialToIso(0)).toBe('');
    expect(excelSerialToIso(-5)).toBe('');
    expect(excelSerialToIso(NaN)).toBe('');
    expect(excelSerialToIso(3_000_000)).toBe('');
  });
});

describe('detectDateOrder: decided from the whole column', () => {
  it('one day above 12 in the day position proves day-first for the whole column', () => {
    expect(detectDateOrder(['05/11/2026', '13/11/2026', '02/12/2026'])).toEqual({ order: 'dmy', ambiguous: false, conflict: false });
  });
  it('one day above 12 in the month position proves month-first', () => {
    expect(detectDateOrder(['05/11/2026', '11/13/2026'])).toEqual({ order: 'mdy', ambiguous: false, conflict: false });
  });
  it('no proof at all: ambiguous, nothing decided', () => {
    expect(detectDateOrder(['05/11/2026', '02/12/2026'])).toEqual({ order: null, ambiguous: true, conflict: false });
  });
  it('proof of both orders is a conflict, not a guess', () => {
    expect(detectDateOrder(['13/11/2026', '11/13/2026'])).toEqual({ order: null, ambiguous: true, conflict: true });
  });
  it('values that are the same either way do not make a column ambiguous', () => {
    expect(detectDateOrder(['05/05/2026', '11/11/2026']).ambiguous).toBe(false);
  });
  it('year-first and non-numeric columns need no order', () => {
    expect(detectDateOrder(['2026-11-05', '2026-12-31 10:00:00'])).toEqual({ order: 'ymd', ambiguous: false, conflict: false });
    expect(detectDateOrder(['5 Jan 2024', 'Jan 6, 2024'])).toEqual({ order: null, ambiguous: false, conflict: false });
    expect(detectDateOrder([])).toEqual({ order: null, ambiguous: false, conflict: false });
  });
  it('blank and non-string cells are skipped', () => {
    expect(detectDateOrder(['', null, undefined, 45292, '13/11/2026']).order).toBe('dmy');
  });
});

describe('serverDateToIso: a server date-time is an instant, read in an explicit offset', () => {
  it('a bare calendar date is returned as is', () => {
    expect(serverDateToIso('2026-11-05')).toBe('2026-11-05');
    expect(serverDateToIso('2026-11-05', 180)).toBe('2026-11-05');
    expect(serverDateToIso('2026-11-05', -300)).toBe('2026-11-05');       // a calendar date is never shifted by an offset
    expect(serverDateToIso('2026-02-30')).toBe('');
  });
  it('UTC+3: 21:00Z on 31 Dec is already 1 Jan', () => {
    expect(serverDateToIso('2026-12-31T21:00:00.000Z', 180)).toBe('2027-01-01');
    expect(serverDateToIso('2026-12-31T20:59:59.000Z', 180)).toBe('2026-12-31');
  });
  it('UTC midnight: 05 Nov in UTC, 05 Nov in UTC+3, but 04 Nov west of UTC', () => {
    expect(serverDateToIso('2026-11-05T00:00:00.000Z', 0)).toBe('2026-11-05');
    expect(serverDateToIso('2026-11-05T00:00:00.000Z', 180)).toBe('2026-11-05');
    expect(serverDateToIso('2026-11-05T00:00:00.000Z', -300)).toBe('2026-11-04');
  });
  it('a server midnight sent as the previous evening (UTC) is the right day in UTC+3', () => {
    expect(serverDateToIso('2026-11-04T21:00:00.000Z', 180)).toBe('2026-11-05');
  });
  it('without an offset it uses this machine\'s own calendar day', () => {
    const t = new Date(2026, 10, 5, 0, 30);          // 00:30 local
    expect(serverDateToIso(t.toISOString())).toBe('2026-11-05');
    expect(serverDateToIso(t)).toBe('2026-11-05');
  });
  it('junk is empty', () => {
    expect(serverDateToIso(null)).toBe('');
    expect(serverDateToIso('')).toBe('');
    expect(serverDateToIso('not a date')).toBe('');
  });
});

describe('calendar arithmetic', () => {
  it('adds days across month and year ends', () => {
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysIso('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDaysIso('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDaysIso('2026-11-10', -3)).toBe('2026-11-07');
    expect(addDaysIso('nope', 1)).toBe('');
  });
  it('is not moved by daylight saving: the spring-forward week is still 7 days', () => {
    expect(daysBetween('2026-03-22', '2026-03-29')).toBe(7);
    expect(daysBetween('2026-10-25', '2026-11-01')).toBe(7);
    expect(daysBetween('2026-11-10', '2026-11-10')).toBe(0);
    expect(daysBetween('x', '2026-11-10')).toBe(Number.POSITIVE_INFINITY);
  });
  it('the ledger re-query bound: the server adds one day to toDate, so a one-day window is from = to = the day', () => {
    expect(exclusiveToDate('2026-11-10')).toBe('2026-11-11');       // what the server turns toDate 2026-11-10 into
    expect(exclusiveToDate('2026-12-31')).toBe('2027-01-01');
    expect(exclusiveToDate('2028-02-28')).toBe('2028-02-29');
  });
});

/** The existing MT940 parser already reads YYMMDD and the MMDD entry date; these pin its behaviour at the year boundary. */
describe('MT940 dates (existing parser)', () => {
  const stmt = (lines: string[]) => [':20:S', ':25:BH00BBKU00100000000000', ':28C:1/1', ':60F:C261230BHD0,000', ...lines, ':62F:C270102BHD1,000', '-'].join('\r\n');
  it.each([
    ['value 31 Dec, entry 01 Jan wraps forward', ':61:2612310101C1,000NTRFA//B', '2027-01-01', '2026-12-31'],
    ['value 01 Jan, entry 31 Dec wraps back', ':61:2701011231C1,000NTRFA//B', '2026-12-31', '2027-01-01'],
    ['no entry date: the value date', ':61:261231C1,000NTRFA//B', '2026-12-31', '2026-12-31'],
    ['an ordinary day', ':61:2611051105C1,000NTRFA//B', '2026-11-05', '2026-11-05'],
  ])('%s', (_name, line, entry, value) => {
    const r = parseMt940(stmt([line]));
    expect(r.rows[0]['Transaction Date']).toBe(entry);
    expect(r.rows[0]['Value Date']).toBe(value);
  });
});
