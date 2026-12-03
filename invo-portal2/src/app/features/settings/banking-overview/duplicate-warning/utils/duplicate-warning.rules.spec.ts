import { describe, it, expect } from 'vitest';

import { HASH_CAP, OVERLAP_LIST_CAP, PeriodLike, SavedHash, capList, dayOf, findHash, overlappingPeriods, pushHash, statementRange } from './duplicate-warning.rules';

const P = (id: string, from: string | null, to: string | null, status = 'reconciled'): PeriodLike => ({ id, from, to, status });
const R = (from: string, to: string) => ({ from, to });
const hash = (n: number) => n.toString(16).padStart(64, '0');
const H = (n: number): SavedHash => ({ hash: hash(n), name: `f${n}.csv`, savedAt: `2026-11-${String(n % 28 + 1).padStart(2, '0')}T10:00:00.000Z` });

describe('dayOf / statementRange', () => {
  it('reads real calendar days only', () => {
    expect(dayOf('2026-11-05')).toBe('2026-11-05');
    expect(dayOf('2026-11-05T10:00:00Z')).toBe('2026-11-05');
    expect(dayOf('2026-02-30')).toBeNull();
    expect(dayOf('05/11/2026')).toBeNull();
    expect(dayOf('')).toBeNull();
    expect(dayOf(null)).toBeNull();
    expect(dayOf(undefined)).toBeNull();
  });

  it('is min..max of the readable dates; unreadable and null dates are ignored', () => {
    expect(statementRange(['2026-11-10', null, '2026-11-02', 'garbage', '', '2026-11-30', undefined])).toEqual(R('2026-11-02', '2026-11-30'));
  });

  it('is null when no date can be read', () => {
    expect(statementRange([])).toBeNull();
    expect(statementRange([null, '', 'x', '05/11/2026'])).toBeNull();
  });

  it('a single day is a one-day range', () => {
    expect(statementRange(['2026-11-05'])).toEqual(R('2026-11-05', '2026-11-05'));
  });
});

describe('overlap with saved periods', () => {
  const range = R('2026-11-10', '2026-11-20');

  it('is INCLUSIVE: a period ending on the first day, or starting on the last day, overlaps', () => {
    expect(overlappingPeriods(range, [P('a', '2026-11-01', '2026-11-10')]).map(p => p.id)).toEqual(['a']);
    expect(overlappingPeriods(range, [P('b', '2026-11-20', '2026-11-30')]).map(p => p.id)).toEqual(['b']);
  });

  it('one day apart does not overlap (either side)', () => {
    expect(overlappingPeriods(range, [P('a', '2026-11-01', '2026-11-09')])).toEqual([]);
    expect(overlappingPeriods(range, [P('b', '2026-11-21', '2026-11-30')])).toEqual([]);
  });

  it('a period inside the range, around it, or equal to it overlaps', () => {
    const ids = overlappingPeriods(range, [P('in', '2026-11-12', '2026-11-13'), P('around', '2026-10-01', '2026-12-31'), P('same', '2026-11-10', '2026-11-20')]).map(p => p.id);
    expect(ids.sort()).toEqual(['around', 'in', 'same']);
  });

  it('any status counts (saved, in progress, reconciled, empty)', () => {
    const list = ['', 'in-progress', 'reconciled', 'weird'].map((s, i) => P(`p${i}`, '2026-11-12', '2026-11-13', s));
    expect(overlappingPeriods(range, list)).toHaveLength(4);
  });

  it('a period with a null or unreadable bound is skipped, never an error', () => {
    expect(overlappingPeriods(range, [P('a', null, '2026-11-15'), P('b', '2026-11-15', null), P('c', 'x', 'y'), P('d', null, null)])).toEqual([]);
  });

  it('reads date-times from the server as days', () => {
    expect(overlappingPeriods(range, [P('a', '2026-11-01T00:00:00.000Z', '2026-11-10T23:59:59.000Z')])).toHaveLength(1);
  });

  it('no range (undecided dates, no readable date) or no periods: nothing', () => {
    expect(overlappingPeriods(null, [P('a', '2026-11-12', '2026-11-13')])).toEqual([]);
    expect(overlappingPeriods(range, [])).toEqual([]);
  });

  it('lists the oldest period first', () => {
    const ids = overlappingPeriods(range, [P('late', '2026-11-18', '2026-11-19'), P('early', '2026-11-11', '2026-11-12')]).map(p => p.id);
    expect(ids).toEqual(['early', 'late']);
  });

  it('capList keeps a few and counts the rest', () => {
    expect(OVERLAP_LIST_CAP).toBe(3);
    expect(capList([1, 2, 3])).toEqual({ shown: [1, 2, 3], more: 0 });
    expect(capList([1, 2, 3, 4])).toEqual({ shown: [1, 2, 3], more: 1 });
    expect(capList([1, 2, 3, 4, 5, 6, 7])).toEqual({ shown: [1, 2, 3], more: 4 });
  });
});

describe('remembered hashes', () => {
  it('the cap is 50', () => {
    expect(HASH_CAP).toBe(50);
  });

  it('50 entries are all kept; the 51st drops the OLDEST', () => {
    let list: SavedHash[] = [];
    for (let i = 1; i <= 50; i++) list = pushHash(list, H(i));
    expect(list).toHaveLength(50);
    expect(list[0].hash).toBe(hash(1));
    list = pushHash(list, H(51));
    expect(list).toHaveLength(50);
    expect(list[0].hash).toBe(hash(2));
    expect(list[49].hash).toBe(hash(51));
    expect(findHash(list, hash(1))).toBeNull();
    expect(findHash(list, hash(2))).not.toBeNull();
  });

  it('saving the same file again moves it to the newest place instead of repeating it', () => {
    let list = pushHash(pushHash(pushHash([], H(1)), H(2)), H(3));
    list = pushHash(list, { ...H(1), savedAt: '2027-01-01T00:00:00.000Z' });
    expect(list.map(e => e.hash)).toEqual([hash(2), hash(3), hash(1)]);
    expect(findHash(list, hash(1))!.savedAt).toBe('2027-01-01T00:00:00.000Z');
  });

  it('finds only an equal hash (never a different one, never null)', () => {
    const list = [H(1), H(2)];
    expect(findHash(list, hash(2))!.name).toBe('f2.csv');
    expect(findHash(list, hash(3))).toBeNull();
    expect(findHash(list, null)).toBeNull();
    expect(findHash(list, '')).toBeNull();
  });
});
