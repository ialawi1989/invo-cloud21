import { describe, it, expect } from 'vitest';

import { DateOrderChoice, NO_DATE_ORDER, normaliseStatementDates, resolveDateOrder, statementDateIso } from './date-order';

const rows = (...dates: (string | undefined)[]): Record<string, string>[] => dates.map((d, i): Record<string, string> => (d === undefined ? { Id: String(i) } : { Id: String(i), Date: d }));

describe('resolveDateOrder: Auto decides from the WHOLE column', () => {
  it.each<[string, string[], string | null, boolean, boolean]>([
    // name, column, order, needsChoice, conflict
    ['one 13/11 proves day first for every other cell', ['05/11/2026', '13/11/2026', '06/11/2026'], 'dmy', false, false],
    ['one 11/13 proves month first for every other cell', ['05/11/2026', '11/13/2026', '06/11/2026'], 'mdy', false, false],
    ['a column with no proof at all is ambiguous', ['05/11/2026', '06/11/2026', '07/11/2026'], null, true, false],
    ['a single ambiguous cell is ambiguous', ['05/11/2026'], null, true, false],
    ['day and month that are the same cannot be misread', ['05/05/2026', '06/06/2026'], null, false, false],
    ['ISO dates are year first and never ambiguous', ['2026-11-05', '2026-11-13'], 'ymd', false, false],
    ['mixed proof (a broken file) is a conflict and needs a choice', ['13/11/2026', '11/13/2026', '05/11/2026'], null, true, true],
    ['named months carry no ambiguity', ['5 Nov 2026', 'Nov 6, 2026'], null, false, false],
    ['an empty column needs nothing', [], null, false, false],
    ['blank cells are ignored', ['', '  ', '13/11/2026'], 'dmy', false, false],
  ])('%s', (_n, column, order, needsChoice, conflict) => {
    const info = resolveDateOrder(column, 'auto', false);
    expect(info.order).toBe(order);
    expect(info.inferred).toBe(order);
    expect(info.needsChoice).toBe(needsChoice);
    expect(info.conflict).toBe(conflict);
    expect(info.hidden).toBe(false);
  });

  it.each<[DateOrderChoice, string]>([['dmy', 'dmy'], ['mdy', 'mdy']])('the choice %s wins and unblocks an ambiguous column', (choice, order) => {
    const info = resolveDateOrder(['05/11/2026', '06/11/2026'], choice, false);
    expect(info).toMatchObject({ order, inferred: null, needsChoice: false, hidden: false });
  });

  it('a choice wins even against the column\'s own proof, and the proof is still reported', () => {
    const info = resolveDateOrder(['13/11/2026', '05/11/2026'], 'mdy', false);
    expect(info.order).toBe('mdy');
    expect(info.inferred).toBe('dmy');
  });

  it('a choice resolves a conflict', () => {
    const info = resolveDateOrder(['13/11/2026', '11/13/2026'], 'dmy', false);
    expect(info).toMatchObject({ order: 'dmy', needsChoice: false, conflict: true });
  });

  it('MT940 (fixed YYMMDD) is hidden and never asks, whatever the values look like', () => {
    expect(resolveDateOrder(['05/11/2026', '06/11/2026'], 'auto', true)).toMatchObject({ hidden: true, needsChoice: false, conflict: false });
    expect(resolveDateOrder(['2026-11-05'], 'auto', true)).toMatchObject({ hidden: true, needsChoice: false, order: 'ymd' });
  });

  it('with no column there is nothing to decide', () => {
    expect(NO_DATE_ORDER).toEqual({ order: null, inferred: null, conflict: false, needsChoice: false, hidden: true });
  });
});

describe('statementDateIso: one cell', () => {
  it.each<[unknown, 'dmy' | 'mdy' | 'ymd' | null, string | null]>([
    ['05/11/2026', 'dmy', '2026-11-05'],
    ['05/11/2026', 'mdy', '2026-05-11'],
    ['05/11/2026', null, null],                    // ambiguous and undecided: never guessed
    ['13/11/2026', 'mdy', '2026-11-13'],           // proof beats the choice for THIS cell
    ['11/13/2026', 'dmy', '2026-11-13'],
    ['2026-11-05', null, '2026-11-05'],
    ['2026-11-05 14:30:00', null, '2026-11-05'],
    ['5 Nov 2026', null, '2026-11-05'],
    ['20261105', null, '2026-11-05'],
    ['31/02/2026', 'dmy', null],                   // not a day
    ['not a date', 'dmy', null],
    ['', 'dmy', null],
    [undefined, 'dmy', null],
  ])('%j with %s -> %s', (value, order, expected) => {
    expect(statementDateIso(value, order)).toBe(expected);
  });
});

describe('normaliseStatementDates: the rows the engine receives', () => {
  it('rewrites day-first dates as yyyy-MM-dd', () => {
    const out = normaliseStatementDates(rows('05/11/2026', '13/11/2026', '28/02/2027'), 'Date', 'dmy');
    expect(out.rows.map(r => r['Date'])).toEqual(['2026-11-05', '2026-11-13', '2027-02-28']);
    expect(out).toMatchObject({ converted: 3, unreadable: 0 });
  });

  it('rewrites month-first dates as yyyy-MM-dd', () => {
    const out = normaliseStatementDates(rows('05/11/2026', '11/13/2026'), 'Date', 'mdy');
    expect(out.rows.map(r => r['Date'])).toEqual(['2026-05-11', '2026-11-13']);
  });

  it('the same text gives a different day under a different order', () => {
    expect(normaliseStatementDates(rows('03/04/2026'), 'Date', 'dmy').rows[0]['Date']).toBe('2026-04-03');
    expect(normaliseStatementDates(rows('03/04/2026'), 'Date', 'mdy').rows[0]['Date']).toBe('2026-03-04');
  });

  it('a date that is already yyyy-MM-dd is left alone: same object, not counted', () => {
    const input = rows('2026-11-05');
    const out = normaliseStatementDates(input, 'Date', null);
    expect(out.rows[0]).toBe(input[0]);
    expect(out).toMatchObject({ converted: 0, unreadable: 0 });
  });

  it('a time part is dropped', () => {
    expect(normaliseStatementDates(rows('2026-11-05 14:30:00', '05/11/2026 09:15'), 'Date', 'dmy').rows.map(r => r['Date'])).toEqual(['2026-11-05', '2026-11-05']);
  });

  it('unreadable cells stay exactly as written and are counted', () => {
    const out = normaliseStatementDates(rows('05/11/2026', 'Total', '31/02/2026', 'see note'), 'Date', 'dmy');
    expect(out.rows.map(r => r['Date'])).toEqual(['2026-11-05', 'Total', '31/02/2026', 'see note']);
    expect(out).toMatchObject({ converted: 1, unreadable: 3 });
  });

  it('while the order is undecided an ambiguous date is left as written and counted (never guessed)', () => {
    const out = normaliseStatementDates(rows('05/11/2026', '13/11/2026'), 'Date', null);
    expect(out.rows.map(r => r['Date'])).toEqual(['05/11/2026', '2026-11-13']);
    expect(out).toMatchObject({ converted: 1, unreadable: 1 });
  });

  it('blank and missing cells are not dates and are not counted', () => {
    const out = normaliseStatementDates(rows('', '   ', undefined, '05/11/2026'), 'Date', 'dmy');
    expect(out).toMatchObject({ converted: 1, unreadable: 0 });
    expect(out.rows[0]['Date']).toBe('');
    expect(out.rows[2]).not.toHaveProperty('Date');
  });

  it('only the date column changes; every other cell is kept', () => {
    const out = normaliseStatementDates([{ Date: '05/11/2026', Ref: 'A-1', Amount: '5.000' }], 'Date', 'dmy');
    expect(out.rows[0]).toEqual({ Date: '2026-11-05', Ref: 'A-1', Amount: '5.000' });
  });

  it('the date goes back into the column it came from, whatever that column is called', () => {
    const out = normaliseStatementDates([{ When: '05/11/2026', Ref: 'A' }], 'When', 'dmy');
    expect(out.rows[0]).toEqual({ When: '2026-11-05', Ref: 'A' });
  });

  it('the input rows are never changed', () => {
    const input = rows('05/11/2026');
    normaliseStatementDates(input, 'Date', 'dmy');
    expect(input[0]['Date']).toBe('05/11/2026');
  });

  it('no date column: nothing is converted, nothing is counted', () => {
    const input = rows('05/11/2026');
    const out = normaliseStatementDates(input, null, 'dmy');
    expect(out.rows).toEqual(input);
    expect(out).toMatchObject({ converted: 0, unreadable: 0 });
  });

  it('a Date object cell is read by its calendar day, whatever the order', () => {
    const d = new Date(2026, 10, 5);
    const out = normaliseStatementDates([{ Date: d as unknown as string }], 'Date', 'mdy');
    expect(out.rows[0]['Date']).toBe('2026-11-05');
  });
});
