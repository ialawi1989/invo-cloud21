import { describe, it, expect } from 'vitest';

import { findRule, matchLines } from './utils/bank-rules.match';
import { LIMITS, RuleSubject } from './models/bank-rules.types';
import { mkRule } from './utils/bank-rules.test-utils';

// Phase 4B: a rule may now have TWO patterns (the description's and the reference's). The time guard must still bound the work.
const accepted = ['.*.*x', 'a*a*b', '\\w+\\w+!', '[a-z]*[a-z]*1', '.*x.*y', 'a+a+b', '\\D*\\D*9', '.*a.*b'];
const adversarial = (): RuleSubject => ({ description: 'a'.repeat(300), reference: 'a'.repeat(300), minor: 1, side: 'debit' });

describe('two patterns in one rule: the guard still bounds the time', () => {
  it('many hostile-looking two-pattern rules over adversarial lines stop near the deadline instead of running for minutes', () => {
    const rules = Array.from({ length: 30 }, (_, i) => mkRule({
      id: `h${i}`, match: { mode: 'pattern', text: accepted[i % accepted.length], reference: { mode: 'pattern', text: accepted[(i + 3) % accepted.length] } },
    }));
    const subjects = Array.from({ length: 400 }, adversarial);
    const t0 = performance.now();
    const res = matchLines(rules, subjects);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(LIMITS.RUN_MS + 1500);                       // not a hard limit: one test in progress cannot be interrupted
    expect(res.incomplete || res.processed === 400).toBe(true);
  });

  it('a pattern in the reference only is timed too: a line that took longer than one test pauses the rule, and says so', () => {
    let t = 0;
    const clock = () => (t += 10);                                         // every reading is 10 ms later: every line "took long"
    const rules = [mkRule({ id: 'slow', match: { text: 'a', reference: { mode: 'pattern', text: 'a+a+b' } } })];
    const res = matchLines(rules, [adversarial()], { clock, testMs: 5, runMs: 1e9 });
    expect(res.skipped).toEqual([{ index: 0, id: 'slow' }]);
  });

  it('both patterns of a rule are timed, one by one, to find the slow one', () => {
    const calls: string[] = [];
    let t = 0;
    const clock = () => { calls.push('c'); return (t += 10); };
    const rules = [mkRule({ id: 'two', match: { mode: 'pattern', text: 'a+a+b', reference: { mode: 'pattern', text: '\\w+\\w+!' } } })];
    const res = matchLines(rules, [adversarial()], { clock, testMs: 5, runMs: 1e9 });
    expect(res.skipped.map(s => s.id)).toEqual(['two']);
    expect(calls.length).toBeGreaterThan(4);
  });

  it('a skipped rule is never reported as "no match": findRule lists it, and a later rule can still match', () => {
    let t = 0;
    const clock = () => (t += 10);
    const rules = [
      mkRule({ id: 'slow', match: { text: '', reference: { mode: 'pattern', text: 'a+a+b' } } }),
      mkRule({ id: 'ok', match: { text: 'aaa' } }),
    ];
    const res = findRule(rules, adversarial(), { clock, testMs: 5, runMs: 1e9 });
    expect(res.skipped.map(s => s.id)).toEqual(['slow']);
    expect(res.match?.rule.id).toBe('ok');
  });

  it('words and a reference pattern: the word check runs first, so a line without the words never runs the pattern', () => {
    let tests = 0;
    const real = RegExp.prototype.test;
    RegExp.prototype.test = function patched(this: RegExp, s: string) { tests++; return real.call(this, s); };
    try {
      const rules = [mkRule({ id: 'w', match: { text: 'card | fee', reference: { mode: 'pattern', text: '^trx' } } })];
      matchLines(rules, []);                                              // compiling the rule runs a few tests of its own
      const compiling = tests;
      tests = 0;
      matchLines(rules, [{ description: 'card only', reference: 'trx-1', minor: 1, side: 'debit' }]);
      const without = tests - compiling;
      tests = 0;
      matchLines(rules, [{ description: 'card fee', reference: 'trx-1', minor: 1, side: 'debit' }]);
      expect(without).toBe(0);
      expect(tests - compiling).toBe(1);
      // A line with no reference never runs the reference pattern at all (it cannot match: a pattern that matches nothing is refused).
      tests = 0;
      matchLines(rules, [{ description: 'card fee', reference: '', minor: 1, side: 'debit' }, { description: 'card fee', minor: 1, side: 'debit' }]);
      expect(tests - compiling).toBe(0);
    } finally {
      RegExp.prototype.test = real;
    }
  });
});
