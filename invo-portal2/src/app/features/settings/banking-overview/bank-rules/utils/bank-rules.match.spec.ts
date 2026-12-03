import { describe, it, expect } from 'vitest';

import { findRule, matchLines, prepareSubject } from './bank-rules.match';
import { rescaleMinor, rescaleRule, subjectFromAmount } from './bank-rules.money';
import { LIMITS, RuleSubject } from '../models/bank-rules.types';
import { mkRule } from './bank-rules.test-utils';

const S = (description: string, minor = 1000, side: RuleSubject['side'] = 'debit'): RuleSubject => ({ description, minor, side });
const hit = (rules: ReturnType<typeof mkRule>[], s: RuleSubject) => findRule(rules, s).match?.rule.id ?? null;

describe('contains', () => {
  it('looks for the normalised text inside the normalised description', () => {
    const rules = [mkRule({ id: 'a', match: { text: 'POS  Settlement' } })];
    expect(hit(rules, S('Daily pos settlement 123'))).toBe('a');
    expect(hit(rules, S('DAILY POS\tSETTLEMENT'))).toBe('a');
    expect(hit(rules, S('pos refund'))).toBeNull();
  });

  it('Arabic: diacritics and tatweel do not matter, digits are digits, letters are not folded', () => {
    expect(hit([mkRule({ id: 'a', match: { text: 'مدى' } })], S('شراء مَـدَى'))).toBe('a');
    expect(hit([mkRule({ id: 'a', match: { text: '500' } })], S('دفعة ٥٠٠'))).toBe('a');
    expect(hit([mkRule({ id: 'a', match: { text: 'احمد' } })], S('تحويل أحمد'))).toBeNull();
  });

  it('uses the FULL normalised text (a match far beyond 200 characters is found)', () => {
    const long = 'x '.repeat(300) + 'needle';
    expect(hit([mkRule({ id: 'a', match: { text: 'needle' } })], S(long))).toBe('a');
  });

  it('is not a pattern: regular expression characters are literal', () => {
    expect(hit([mkRule({ id: 'a', match: { text: 'a.c' } })], S('abc'))).toBeNull();
    expect(hit([mkRule({ id: 'a', match: { text: 'a.c' } })], S('a.c'))).toBe('a');
  });
});

describe('pattern', () => {
  const P = (id: string, text: string, over: Parameters<typeof mkRule>[0] = {}) => mkRule({ id, ...over, match: { mode: 'pattern', text, ...over.match } });

  it('runs on the normalised text, case-insensitively', () => {
    expect(hit([P('a', 'POS\\s*SETTLE')], S('Daily  Pos  Settlement'))).toBe('a');
    expect(hit([P('a', '\\d{3}')], S('ref ١٢٣'))).toBe('a');                // Arabic-Indic digits are ASCII by then
  });

  it('tests only the first 200 characters of the normalised text', () => {
    expect(LIMITS.PATTERN_TEXT).toBe(200);
    const edge = P('a', '^.{199}x');
    expect(hit([edge], S('a'.repeat(199) + 'x'))).toBe('a');                                  // the 200th character is seen
    expect(hit([edge], S('a'.repeat(200) + 'x'))).toBeNull();                                 // the 201st is not
    expect(hit([P('b', 'late')], S('a'.repeat(250) + ' late'))).toBeNull();
    expect(hit([P('b', 'early')], S('early ' + 'a'.repeat(250)))).toBe('b');
  });

  it('the pattern is applied as written (it is not normalised)', () => {
    expect(hit([P('a', 'Pos')], S('POS'))).toBe('a');                                         // the i flag
    expect(hit([P('a', 'مَدى')], S('مدى'))).toBeNull();                                        // a pattern with diacritics does not see the stripped text
  });

  it('a pattern that is not acceptable never matches (a hand-edited store cannot run it)', () => {
    const unsafe = P('a', '(a+)+b');
    const three = P('b', '.*.*.*x');
    const broken = P('c', '(');
    for (const r of [unsafe, three, broken]) expect(hit([r], S('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaab x'))).toBeNull();
    const res = matchLines([unsafe, three, broken, mkRule({ id: 'd' })], [S('pos')]);
    expect(res.invalid.map(i => i.id)).toEqual(['a', 'b', 'c']);
    expect(res.perLine[0]?.rule.id).toBe('d');
  });
});

describe('side scope', () => {
  const rules = (side: 'any' | 'statement-debit' | 'statement-credit') => [mkRule({ id: 'a', match: { text: 'x', side } })];

  it('any matches every side, including an unknown one', () => {
    for (const side of ['debit', 'credit', null] as const) expect(hit(rules('any'), S('x', 1, side))).toBe('a');
  });

  it('a statement Debit rule matches only a statement Debit, and never an unknown side', () => {
    expect(hit(rules('statement-debit'), S('x', 1, 'debit'))).toBe('a');
    expect(hit(rules('statement-debit'), S('x', 1, 'credit'))).toBeNull();
    expect(hit(rules('statement-debit'), S('x', 1, null))).toBeNull();
  });

  it('a statement Credit rule matches only a statement Credit, and never an unknown side', () => {
    expect(hit(rules('statement-credit'), S('x', 1, 'credit'))).toBe('a');
    expect(hit(rules('statement-credit'), S('x', 1, 'debit'))).toBeNull();
    expect(hit(rules('statement-credit'), S('x', 1, null))).toBeNull();
  });
});

describe('amount range', () => {
  const range = (minMinor: number | null, maxMinor: number | null) => [mkRule({ id: 'a', match: { text: 'x', minMinor, maxMinor } })];

  it('is inclusive at both ends and one minor unit outside is out', () => {
    expect(hit(range(100, 500), S('x', 100))).toBe('a');
    expect(hit(range(100, 500), S('x', 99))).toBeNull();
    expect(hit(range(100, 500), S('x', 500))).toBe('a');
    expect(hit(range(100, 500), S('x', 501))).toBeNull();
    expect(hit(range(100, 500), S('x', 300))).toBe('a');
  });

  it('either end may be open', () => {
    expect(hit(range(100, null), S('x', 99))).toBeNull();
    expect(hit(range(100, null), S('x', 10 ** 12))).toBe('a');
    expect(hit(range(null, 500), S('x', 501))).toBeNull();
    expect(hit(range(null, 500), S('x', 0))).toBe('a');
    expect(hit(range(null, null), S('x', 12345))).toBe('a');
  });

  it('a range of one value', () => {
    expect(hit(range(250, 250), S('x', 250))).toBe('a');
    expect(hit(range(250, 250), S('x', 251))).toBeNull();
  });

  it('works in integer minor units: 0.1 + 0.2 is exactly 0.300 (three decimals)', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    const subject = subjectFromAmount('x', 0.1 + 0.2, 'debit', 3);
    expect(subject.minor).toBe(300);
    expect(hit(range(300, 300), subject)).toBe('a');
    expect(subjectFromAmount('x', '1.005', 'credit', 2).minor).toBe(101);                    // half up
    expect(subjectFromAmount('x', -5.5, 'debit', 1).minor).toBe(55);                         // the sign is the side, not the size
  });
});

describe('order, disabled rules and the index', () => {
  const rules = [
    mkRule({ id: 'a', match: { text: 'pos' } }),
    mkRule({ id: 'b', match: { text: 'pos fee' } }),
    mkRule({ id: 'c', match: { text: 'fee' } }),
  ];

  it('the first matching rule wins and the index is its place in the list', () => {
    const res = findRule(rules, S('pos fee'));
    expect(res.match?.rule.id).toBe('a');
    expect(res.match?.index).toBe(0);
    expect(findRule([...rules].reverse(), S('pos fee')).match?.rule.id).toBe('c');             // the order IS the priority
    expect(findRule(rules, S('bank fee')).match).toMatchObject({ index: 2 });
  });

  it('a disabled rule is skipped', () => {
    const off = [mkRule({ id: 'a', enabled: false, match: { text: 'pos' } }), rules[1]];
    expect(hit(off, S('pos fee'))).toBe('b');
    expect(hit([off[0]], S('pos fee'))).toBeNull();
  });

  it('no rules, no match', () => {
    expect(findRule([], S('x')).match).toBeNull();
  });

  it('prepareSubject: normalises, and bounds the raw text', () => {
    expect(prepareSubject(S('  POS  ')).text).toBe('pos');
    expect(prepareSubject(S('a'.repeat(LIMITS.RAW_TEXT + 500))).text).toHaveLength(LIMITS.RAW_TEXT);
    expect(prepareSubject(S('a'.repeat(500))).cut).toHaveLength(LIMITS.PATTERN_TEXT);
  });
});

describe('matchLines: per-line first match, counts, "also matched by later rules"', () => {
  const rules = [
    mkRule({ id: 'pos', match: { text: 'pos' } }),
    mkRule({ id: 'fee', match: { text: 'fee' } }),
    mkRule({ id: 'off', enabled: false, match: { text: 'zzz' } }),
    mkRule({ id: 'both', match: { text: 'pos fee' } }),
  ];
  const lines = [S('pos sale'), S('pos fee'), S('bank fee'), S('other'), S('pos fee again')];
  const res = matchLines(rules, lines);

  it('lists the first match of every line (null when nothing matches)', () => {
    expect(res.perLine.map(m => m?.rule.id ?? null)).toEqual(['pos', 'pos', 'fee', null, 'pos']);
    expect(res.perLine.map(m => m?.index ?? null)).toEqual([0, 0, 1, null, 0]);
  });

  it('counts per rule: first matches and all matches', () => {
    expect(res.firstCounts).toEqual([3, 1, 0, 0]);
    expect(res.anyCounts).toEqual([3, 3, 0, 2]);
  });

  it('says how many LATER rules also match the line', () => {
    expect(res.perLine.map(m => m?.alsoLater ?? null)).toEqual([0, 2, 0, null, 2]);
  });

  it('a complete run says so and lists nothing skipped', () => {
    expect(res.processed).toBe(5);
    expect(res.incomplete).toBe(false);
    expect(res.skipped).toEqual([]);
    expect(res.invalid).toEqual([]);
  });

  it('can start at a later line (a next slice): earlier lines are not read or counted, processed is absolute', () => {
    const tail = matchLines(rules, lines, { from: 2 });
    expect(tail.perLine.map(m => m?.rule.id ?? null)).toEqual([null, null, 'fee', null, 'pos']);
    expect(tail.firstCounts).toEqual([1, 1, 0, 0]);
    expect(tail.anyCounts).toEqual([1, 2, 0, 1]);
    expect(tail.processed).toBe(5);
    expect(tail.incomplete).toBe(false);
    expect(matchLines(rules, lines, { from: 5 }).processed).toBe(5);
    expect(matchLines(rules, lines, { from: 99 }).processed).toBe(5);
    expect(matchLines(rules, lines, { from: -3 }).processed).toBe(5);
  });

  it('works on an empty list of lines and of rules', () => {
    expect(matchLines(rules, []).perLine).toEqual([]);
    expect(matchLines([], lines).perLine).toEqual([null, null, null, null, null]);
  });
});

describe('the time guard (a clock that moves a fixed step on every reading)', () => {
  const pat = (id: string, text: string) => mkRule({ id, match: { mode: 'pattern', text } });
  const stepClock = (step: number) => { let t = 0; return () => { t += step; return t; }; };

  it('a rule whose single test is slower than the limit is skipped for the rest of the run, and listed', () => {
    const rules = [pat('slow', 'pos'), mkRule({ id: 'b', match: { text: 'pos' } })];
    const res = matchLines(rules, [S('pos 1'), S('pos 2'), S('pos 3')], { clock: stepClock(6), testMs: 5, runMs: 10_000 });
    expect(res.skipped).toEqual([{ index: 0, id: 'slow' }]);
    expect(res.anyCounts[0]).toBe(1);                                                     // it answered once (that test ran), then was skipped
    expect(res.anyCounts[1]).toBe(3);                                                     // the other rule carries on
    expect(res.perLine[0]?.rule.id).toBe('slow');
    expect(res.perLine[1]?.rule.id).toBe('b');
    expect(res.incomplete).toBe(false);
  });

  it('a test exactly at the limit is not slow, one over is', () => {
    const rules = [pat('a', 'pos')];
    expect(matchLines(rules, [S('pos'), S('pos')], { clock: stepClock(5), testMs: 5, runMs: 10_000 }).skipped).toEqual([]);
    expect(matchLines(rules, [S('pos'), S('pos')], { clock: stepClock(5.5), testMs: 5, runMs: 10_000 }).skipped).toHaveLength(1);
  });

  it('findRule reports the skipped rule too', () => {
    const res = findRule([pat('a', 'zzz'), pat('b', 'pos')], S('pos'), { clock: stepClock(6), testMs: 5, runMs: 10_000 });
    expect(res.match?.rule.id).toBe('b');
    expect(res.skipped.map(s => s.id)).toEqual(['a', 'b']);
  });

  it('the run stops at the deadline and says it is incomplete; later lines are not claimed as "no match"', () => {
    const rules = [pat('a', 'pos')];
    const lines = Array.from({ length: 50 }, (_, i) => S(`pos ${i}`));
    const res = matchLines(rules, lines, { clock: stepClock(1), testMs: 5, runMs: 20 });
    expect(res.incomplete).toBe(true);
    expect(res.processed).toBeGreaterThan(0);
    expect(res.processed).toBeLessThan(50);
    expect(res.perLine.slice(0, res.processed).every(m => m !== null)).toBe(true);
    expect(res.perLine.slice(res.processed).every(m => m === null)).toBe(true);
    expect(res.anyCounts[0]).toBe(res.processed);                                         // the line in progress is not counted
  });

  it('a rule skipped in one slice is tested again in the next (each slice has its own guard)', () => {
    const rules = [pat('slow', 'pos'), mkRule({ id: 'b', match: { text: 'zzz' } })];
    const lines = [S('pos 1'), S('pos 2'), S('pos 3'), S('pos 4')];
    const first = matchLines(rules, lines, { clock: stepClock(6), testMs: 5, runMs: 10_000 });
    expect(first.skipped.map(s => s.id)).toEqual(['slow']);
    expect(first.perLine.map(m => m?.rule.id ?? null)).toEqual(['slow', null, null, null]);        // after the first line it was skipped: "no match" is NOT known
    const next = matchLines(rules, lines, { from: 1 });                                            // the real clock: the same rule answers again
    expect(next.skipped).toEqual([]);
    expect(next.perLine.slice(1).map(m => m?.rule.id ?? null)).toEqual(['slow', 'slow', 'slow']);
    expect(next.processed).toBe(4);
    expect(next.incomplete).toBe(false);
  });

  it('a fast run with the real clock is complete', () => {
    const res = matchLines([pat('a', 'pos'), mkRule({ id: 'b', match: { text: 'fee' } })], [S('pos'), S('fee')]);
    expect(res.incomplete).toBe(false);
    expect(res.skipped).toEqual([]);
  });

  it('the limits are the agreed ones', () => {
    expect([LIMITS.TEST_MS, LIMITS.RUN_MS, LIMITS.PATTERN_TEXT, LIMITS.MAX_UNBOUNDED]).toEqual([5, 150, 200, 2]);
  });
});

describe('rescaling an amount range between company decimals', () => {
  it('growing is exact', () => {
    expect(rescaleMinor(1005, 2, 3)).toBe(10050);
    expect(rescaleMinor(0, 2, 3)).toBe(0);
    expect(rescaleMinor(7, 0, 3)).toBe(7000);
  });

  it('shrinking rounds half up', () => {
    expect(rescaleMinor(1005, 3, 2)).toBe(101);
    expect(rescaleMinor(1004, 3, 2)).toBe(100);
    expect(rescaleMinor(1500, 3, 0)).toBe(2);
    expect(rescaleMinor(1499, 3, 0)).toBe(1);
  });

  it('the same decimals change nothing; both ends of a rule are rescaled and open ends stay open', () => {
    expect(rescaleMinor(123, 3, 3)).toBe(123);
    const r = rescaleRule(mkRule({ match: { minMinor: 1005, maxMinor: null } }), 2, 3);
    expect(r.match.minMinor).toBe(10050);
    expect(r.match.maxMinor).toBeNull();
    const same = mkRule();
    expect(rescaleRule(same, 3, 3)).toBe(same);
  });
});
