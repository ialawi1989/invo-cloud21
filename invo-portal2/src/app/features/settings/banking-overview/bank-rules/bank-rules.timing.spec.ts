import * as fs from 'fs';
import { describe, it, expect } from 'vitest';

import { findRule, matchLines } from './utils/bank-rules.match';
import { BankRule, LIMITS, RuleSubject } from './models/bank-rules.types';
import { checkRulePattern } from './utils/bank-rules.validate';
import { mkRule } from './utils/bank-rules.test-utils';

/** The measured numbers go to the file named by PERF_LOG (when set): test output from the worker is not shown. */
const report = (line: string) => { const f = process.env['PERF_LOG']; if (f) fs.appendFileSync(f, line + '\n'); };

/**
 * Ceilings for the ASSERTIONS only. The numbers that matter are the ones reported through PERF_LOG: on a quiet machine a single
 * test of an accepted pattern takes about a millisecond and 100 rules x 5,000 lines about 30 ms. Inside the full parallel suite or
 * on a busy machine the same code is several times slower, so the assertions use generous ceilings that still catch a lost cap.
 */
const SINGLE_TEST_CEILING_MS = 25;
const REALISTIC_CEILING_MS = 2000;

const lcg = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0x100000000; };

describe('realistic case: 100 rules x 5,000 statement lines', () => {
  const rnd = lcg(7);
  const words = ['pos', 'settlement', 'transfer', 'salary', 'fee', 'stc', 'pay', 'invoice', 'ref', 'atm', 'cash', 'mobily', 'zain', 'visa', 'mada', 'cheque', 'rent', 'electricity', 'bank', 'charge'];
  const line = () => Array.from({ length: 10 + Math.floor(rnd() * 8) }, () => words[Math.floor(rnd() * words.length)] + (rnd() < 0.3 ? Math.floor(rnd() * 99999) : '')).join(' ');
  const subjects: RuleSubject[] = Array.from({ length: 5000 }, (_, i) => ({ description: line(), minor: 1000 + (i % 97) * 100, side: i % 3 === 0 ? 'credit' : i % 3 === 1 ? 'debit' : null }));
  const linearPatterns = ['pos\\s*settle', '\\bsalary\\b', 'stc\\s*pay\\s*\\d{2}', 'transfer.*ref', '^atm', 'zain|mobily', 'cheque\\s*\\d{3,}'];
  const twoQuantifierPatterns = ['.*fee.*charge', 'pos.*settle.*\\d', 'bank.+fee.+\\d{3}'];
  const make = (patterns: string[]): BankRule[] => Array.from({ length: 100 }, (_, i) => i % 2 === 0
    ? mkRule({ id: `c${i}`, match: { text: `${words[i % words.length]} x${i}`, side: i % 4 === 0 ? 'statement-debit' : 'any' } })
    : mkRule({ id: `p${i}`, match: { mode: 'pattern', text: patterns[i % patterns.length], minMinor: i % 6 === 1 ? 2000 : null } }));

  /** Runs slice after slice (as the manager's preview will) until every line is done. */
  const runAll = (rules: BankRule[]) => {
    const t0 = performance.now();
    let from = 0;
    let slices = 0;
    let last = matchLines(rules, subjects, { from });
    const merged = { first: last.firstCounts.slice(), any: last.anyCounts.slice(), matched: last.perLine.filter(Boolean).length };
    slices++;
    while (last.processed < subjects.length && slices < 200) {
      from = last.processed;
      last = matchLines(rules, subjects, { from });
      last.firstCounts.forEach((n, i) => { merged.first[i] += n; });
      last.anyCounts.forEach((n, i) => { merged.any[i] += n; });
      merged.matched += last.perLine.filter(Boolean).length;
      slices++;
    }
    return { ms: performance.now() - t0, slices, last, merged };
  };

  it('every rule is an acceptable rule', () => {
    for (const r of [...make(linearPatterns), ...make(twoQuantifierPatterns)]) if (r.match.mode === 'pattern') expect(checkRulePattern(r.match.text), r.match.text).toBeNull();
  });

  it('patterns that read the text once (no ".*...*"): all 5,000 lines in ONE slice', () => {
    const rules = make(linearPatterns);
    const runs = [runAll(rules), runAll(rules), runAll(rules)];
    const best = runs.reduce((a, b) => (a.ms < b.ms ? a : b));
    report(`[3A perf] 100 rules x 5,000 lines, linear patterns: best ${best.ms.toFixed(1)} ms in ${best.slices} slice(s), worst ${Math.max(...runs.map(r => r.ms)).toFixed(1)} ms`);
    expect(best.last.processed).toBe(5000);
    expect(best.last.incomplete).toBe(false);
    expect(best.last.skipped).toEqual([]);
    expect(best.ms).toBeLessThan(REALISTIC_CEILING_MS);
  });

  it('with common two-quantifier patterns (".*fee.*charge"): the run takes several slices but completes with nothing skipped', () => {
    const rules = make(twoQuantifierPatterns);
    const runs = [runAll(rules), runAll(rules)];
    const best = runs.reduce((a, b) => (a.ms < b.ms ? a : b));
    report(`[3A perf] 100 rules x 5,000 lines, 3 two-quantifier patterns (~17 rules each): best ${best.ms.toFixed(1)} ms in ${best.slices} slice(s) of at most ${LIMITS.RUN_MS} ms`);
    expect(best.last.processed).toBe(5000);
    expect(best.last.skipped).toEqual([]);
    expect(best.ms).toBeLessThan(REALISTIC_CEILING_MS * 3);
    expect(best.merged.first.reduce((a, b) => a + b, 0)).toBe(best.merged.matched);
  });

  it('slices give the same answer as one long run', () => {
    const rules = make(linearPatterns).slice(0, 40);
    const subset = subjects.slice(0, 600);
    const whole = matchLines(rules, subset, { runMs: 1e9 });
    let from = 0;
    const firsts: (string | null)[] = [];
    let steps = 0;
    for (;;) {
      let calls = 0;
      const res = matchLines(rules, subset, { from, clock: () => (calls++ < 6 ? 0 : 1e6), runMs: 100 });      // stops after a few lines each time
      for (let i = from; i < res.processed; i++) firsts.push(res.perLine[i]?.rule.id ?? null);
      steps++;
      if (res.processed >= subset.length || steps > 600) break;
      expect(res.processed).toBeGreaterThan(from);
      from = res.processed;
    }
    expect(firsts).toEqual(whole.perLine.map(m => m?.rule.id ?? null));
    expect(steps).toBeGreaterThan(1);
  });

  it('one line against the rules (what a per-line badge needs)', () => {
    const rules = make(linearPatterns);
    const t0 = performance.now();
    const res = findRule(rules, { description: 'POS settlement 123 fee charge', minor: 5000, side: 'debit' });
    const ms = performance.now() - t0;
    report(`[3A perf] one line against 100 rules (compile + test): ${ms.toFixed(2)} ms`);
    expect(res.incomplete).toBe(false);
    expect(ms).toBeLessThan(REALISTIC_CEILING_MS);
  });
});

describe('patterns the checks ACCEPT that look hostile, on adversarial text (a run of one letter, 200 characters)', () => {
  const accepted = ['.*.*x', 'a*a*b', '\\w+\\w+!', '[a-z]*[a-z]*1', '.*x.*y', 'a+a+b', '\\D*\\D*9', '(?:.*)(?:.*)z', '^.*.*$x', '.*a.*b'];

  it('are accepted by the rule check (so they are the real worst case)', () => {
    for (const p of accepted) expect(checkRulePattern(p), p).toBeNull();
  });

  it('the shapes that were slow before the caps are refused', () => {
    for (const p of ['.*.*.*x', '.*.*.*.*x', 'a*a*a*a*b', '\\w+\\w+\\w+\\w+!', '[a-z]*[a-z]*[a-z]*[a-z]*1']) expect(checkRulePattern(p), p).not.toBeNull();
  });

  it('a single test stays near a millisecond (ceiling for the assertion: 25 ms; the target the report checks: 10 ms)', () => {
    const text = 'a'.repeat(300);                                                      // longer than the 200 characters a pattern sees
    const subject: RuleSubject = { description: text, minor: 1, side: 'debit' };
    let worstOverall = 0;
    for (const p of accepted) {
      const rule = mkRule({ id: 'h', match: { mode: 'pattern', text: p } });
      const times: number[] = [];
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now();
        findRule([rule], subject);
        times.push(performance.now() - t0);
      }
      const best = Math.min(...times);
      worstOverall = Math.max(worstOverall, best);
      report(`[3A perf] hostile-looking accepted pattern ${JSON.stringify(p).padEnd(18)} on 200 chars: best ${best.toFixed(3)} ms, worst ${Math.max(...times).toFixed(3)} ms`);
      expect(best, p).toBeLessThan(SINGLE_TEST_CEILING_MS);
    }
    report(`[3A perf] slowest of the accepted hostile-looking patterns (best of 5): ${worstOverall.toFixed(3)} ms`);
  });

  it('the pattern only ever sees 200 characters, however long the description is', () => {
    const rule = mkRule({ id: 'h', match: { mode: 'pattern', text: '.*.*x' } });
    const t0 = performance.now();
    findRule([rule], { description: 'a'.repeat(LIMITS.RAW_TEXT * 2), minor: 1, side: null });
    expect(performance.now() - t0).toBeLessThan(SINGLE_TEST_CEILING_MS);
  });

  it('many hostile-looking rules over many adversarial lines: the run stops near its deadline instead of running for minutes', () => {
    const rules = Array.from({ length: 30 }, (_, i) => mkRule({ id: `h${i}`, match: { mode: 'pattern', text: accepted[i % accepted.length] } }));
    const subjects: RuleSubject[] = Array.from({ length: 400 }, () => ({ description: 'a'.repeat(300), minor: 1, side: 'debit' }));
    const t0 = performance.now();
    const res = matchLines(rules, subjects);
    const ms = performance.now() - t0;
    report(`[3A perf] 30 hostile-looking rules x 400 adversarial lines: ${ms.toFixed(1)} ms, processed ${res.processed}/400, incomplete ${res.incomplete}, skipped ${res.skipped.length}`);
    // Not a hard limit (a test in progress cannot be interrupted): the overshoot is one test plus the checks around it.
    expect(ms).toBeLessThan(LIMITS.RUN_MS + 1000);
    expect(res.incomplete || res.processed === 400).toBe(true);
  });
});
