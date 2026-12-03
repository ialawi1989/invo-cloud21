import { describe, it, expect, vi } from 'vitest';

import type { StatementLine } from '../../create-entry/models/create-entry.types';
import type { CsvRow } from '../../match-overlay/models/match-overlay.types';
import { matchLines } from './bank-rules.match';
import { RuleSubject } from '../models/bank-rules.types';
import { mkRule } from './bank-rules.test-utils';
import { EMPTY_LINES, collectRuleLines, subjectOf } from './rule-lines';
import { SAMPLE_COUNT, emptyPreview, runPreview } from './rule-preview';

const S = (description: string, minor = 1000, side: RuleSubject['side'] = 'debit'): RuleSubject => ({ description, minor, side });
const snap = (subjects: RuleSubject[], inBooks: (i: number) => boolean = () => true) => ({ subjects, notInBooks: subjects.map((_, i) => inBooks(i)) });
const pat = (id: string, text: string) => mkRule({ id, match: { mode: 'pattern', text } });
const stepClock = (step: number) => { let t = 0; return () => { t += step; return t; }; };
const noYield = () => Promise.resolve();

const rules = [
  mkRule({ id: 'pos', match: { text: 'pos' } }),
  mkRule({ id: 'fee', match: { text: 'fee' } }),
  mkRule({ id: 'both', match: { text: 'pos fee' } }),
  mkRule({ id: 'none', match: { text: 'nothing like this' } }),
];
const lines = snap([S('pos sale'), S('pos fee'), S('bank fee'), S('other'), S('pos fee again')], i => i !== 1);

describe('the preview equals matchLines on the same data', () => {
  it('counts per rule', async () => {
    const whole = matchLines(rules, lines.subjects);
    const p = await runPreview(rules, lines, { yieldFn: noYield });
    expect(p.matches).toEqual(whole.anyCounts);
    expect(p.wins).toEqual(whole.firstCounts);
    expect(p.total).toBe(5);
    expect(p.processed).toBe(5);
    expect(p.done).toBe(true);
    expect(p.incomplete).toBe(false);
    expect(p.skipped).toEqual([]);
    expect(p.invalid).toEqual([]);
  });

  it('"also matched by later rules" and "still not in books" per rule', async () => {
    const p = await runPreview(rules, lines, { yieldFn: noYield });
    expect(p.alsoLater).toEqual([2, 0, 0, 0]);                                    // 'pos fee' and 'pos fee again' also match the later rules
    expect(p.winsNotInBooks).toEqual([2, 1, 0, 0]);                               // line 1 is already created, so it is not "still not in books"
  });

  it('keeps up to 5 example descriptions per rule, from the lines it wins', async () => {
    expect(SAMPLE_COUNT).toBe(5);
    const many = snap(Array.from({ length: 9 }, (_, i) => S(`pos ${i}`)));
    const p = await runPreview([rules[0]], many, { yieldFn: noYield });
    expect(p.samples[0]).toEqual(['pos 0', 'pos 1', 'pos 2', 'pos 3', 'pos 4']);
    expect(p.wins[0]).toBe(9);
  });

  it('the wrong list gives different counts (the counts really come from the lines handed over)', async () => {
    const other = snap([S('something else')]);
    expect((await runPreview(rules, other, { yieldFn: noYield })).matches).toEqual([0, 0, 0, 0]);
  });

  it('no lines: done at once with zero counts; no rules: nothing to count', async () => {
    const none = await runPreview(rules, EMPTY_LINES, { yieldFn: noYield });
    expect(none).toMatchObject({ total: 0, processed: 0, done: true, incomplete: false });
    expect(none.matches).toEqual([0, 0, 0, 0]);
    expect((await runPreview([], lines, { yieldFn: noYield })).matches).toEqual([]);
  });
});

describe('slices', () => {
  it('a preview that needs several slices adds up to the same answer and gives the page a turn between slices', async () => {
    const big = snap(Array.from({ length: 60 }, (_, i) => S(i % 2 ? 'pos fee x' : 'bank fee y')));
    const whole = matchLines([rules[0], rules[1]], big.subjects, { runMs: 1e9 });
    const yieldFn = vi.fn(noYield);
    const progress: number[] = [];
    const p = await runPreview([rules[0], rules[1]], big, { yieldFn, guard: { clock: stepClock(1), runMs: 12 }, onProgress: s => progress.push(s.processed) });
    expect(progress.length).toBeGreaterThan(2);                                   // several slices
    expect(yieldFn).toHaveBeenCalledTimes(progress.length - 1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));                // progress only grows
    expect(p.processed).toBe(60);
    expect(p.done).toBe(true);
    expect(p.matches).toEqual(whole.anyCounts);
    expect(p.wins).toEqual(whole.firstCounts);
  });

  it('a cancelled preview stops and says it is incomplete', async () => {
    const big = snap(Array.from({ length: 60 }, () => S('pos fee x')));
    let slices = 0;
    const p = await runPreview([rules[0]], big, {
      yieldFn: noYield, guard: { clock: stepClock(1), runMs: 12 },
      onProgress: () => { slices++; }, cancelled: () => slices >= 2,
    });
    expect(p.incomplete).toBe(true);
    expect(p.done).toBe(false);
    expect(p.processed).toBeGreaterThan(0);
    expect(p.processed).toBeLessThan(60);
  });

  it('a slice that cannot finish even one line is given more time, and if it still cannot the preview stops honestly', async () => {
    const clock = stepClock(100);                                                 // every reading is 100 ms later: the first line itself looks too slow
    const p = await runPreview([pat('a', 'pos')], snap([S('pos 1'), S('pos 2')]), { yieldFn: noYield, guard: { clock, runMs: 5, testMs: 1e9 } });
    expect(p.incomplete).toBe(true);
    expect(p.done).toBe(false);
  });
});

describe('what the preview never hides', () => {
  it('a rule the time guard paused is listed as skipped (not as "no match")', async () => {
    const p = await runPreview([pat('slow', 'pos'), rules[1]], snap([S('pos 1'), S('pos 2'), S('pos 3')]), { yieldFn: noYield, guard: { clock: stepClock(6), testMs: 5, runMs: 1e9 } });
    expect(p.skipped).toEqual([0]);
    expect(p.matches[0]).toBe(1);                                                 // it answered once, then it was paused: the count is NOT complete
  });

  it('a rule with an unacceptable pattern is listed as invalid', async () => {
    const p = await runPreview([pat('bad', '(a+)+b'), rules[0]], snap([S('aab pos')]), { yieldFn: noYield });
    expect(p.invalid).toEqual([0]);
    expect(p.wins).toEqual([0, 1]);
  });

  it('skipped rules from every slice are collected', async () => {
    const big = snap(Array.from({ length: 40 }, () => S('pos fee')));
    const p = await runPreview([pat('slow', 'pos'), rules[1]], big, { yieldFn: noYield, guard: { clock: stepClock(6), testMs: 5, runMs: 40 } });
    expect(p.skipped).toContain(0);
    expect(p.processed).toBe(40);
  });
});

describe('the statement lines come through Create entry\'s own row-to-line function', () => {
  const rowA: CsvRow = { a: '1' };
  const rowB: CsvRow = { a: '2' };
  const rowC: CsvRow = { a: '3' };
  const line = (d: string, amount: number, direction: 'in' | 'out' | null): StatementLine => ({ key: d, date: '2026-11-05', amount, direction, reference: '', description: d });
  const byRow = new Map([[rowA, line('alpha', 12.5, 'out')], [rowB, line('beta', 0.1 + 0.2, 'in')], [rowC, line('gamma', 5, null)]]);

  it('collects matched and unmatched rows once each, in that order, with the not-in-books flag', () => {
    const snapshot = collectRuleLines({
      result: { matched: [{ file1: rowA }, { file1: rowA }], unmatchedFile1: [rowB, rowC] },     // rowA twice: a 1:n group
      notInBooksRows: new Set([rowB]),
      toLine: r => byRow.get(r)!, dp: 3,
    });
    expect(snapshot.subjects.map(s => s.description)).toEqual(['alpha', 'beta', 'gamma']);
    expect(snapshot.notInBooks).toEqual([false, true, false]);
  });

  it('sides and sizes: Credit for in, Debit for out, unknown for none; minor units are exact', () => {
    expect(subjectOf(line('x', 12.5, 'out'), 3)).toEqual({ description: 'x', minor: 12500, side: 'debit' });
    expect(subjectOf(line('x', 0.1 + 0.2, 'in'), 3)).toEqual({ description: 'x', minor: 300, side: 'credit' });
    expect(subjectOf(line('x', 5, null), 3).side).toBeNull();
  });

  it('no result: nothing', () => {
    expect(collectRuleLines({ result: null, notInBooksRows: null, toLine: r => byRow.get(r)!, dp: 3 })).toEqual(EMPTY_LINES);
    expect(emptyPreview(2, 5).total).toBe(5);
  });
});
