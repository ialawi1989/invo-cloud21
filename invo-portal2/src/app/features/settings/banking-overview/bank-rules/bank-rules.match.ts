import { normaliseText } from './bank-rules.normalise';
import { BankRule, LIMITS, RuleSubject } from './bank-rules.types';
import { checkRulePattern } from './bank-rules.validate';

// ────────────────────────────────────────────────────────────────────
// The matcher. Pure. A rule matches a line when ALL of these hold:
//   - side: 'any' matches every line (including one whose side is unknown); a side-scoped rule needs the same side and never
//     matches an unknown side;
//   - amount: inside the inclusive range, in integer minor units;
//   - text: 'contains' looks for the normalised text inside the FULL normalised description; 'pattern' runs the regular expression
//     on the first LIMITS.PATTERN_TEXT characters of the NORMALISED description (the pattern itself is not normalised).
// First enabled match wins; the order of the list is the priority.
//
// Time guard. A regular expression cannot be interrupted on the main thread, so this is NOT a hard time limit: a test is timed AFTER
// it ran. A rule whose single test took longer than TEST_MS is skipped for the rest of the run and listed; the run stops at RUN_MS
// and says it is incomplete (the clock is read once per line and once per 8 pattern tests). What is bounded is the overshoot of a
// few tests, and a single test's length is kept near a millisecond by the pattern rules (at most 2 unbounded quantifiers, 200
// characters). A test that never ends cannot be stopped.
// ────────────────────────────────────────────────────────────────────

export interface PreparedSubject {
  /** The normalised description. */
  text: string;
  /** The part pattern rules see. */
  cut: string;
  minor: number;
  side: RuleSubject['side'];
}

export function prepareSubject(s: RuleSubject): PreparedSubject {
  const text = normaliseText((s.description ?? '').slice(0, LIMITS.RAW_TEXT));
  return { text, cut: text.slice(0, LIMITS.PATTERN_TEXT), minor: s.minor, side: s.side };
}

interface Compiled {
  rule: BankRule;
  index: number;
  /** contains: the normalised needle. */
  needle: string;
  /** pattern: the compiled expression (null when the pattern is not acceptable: such a rule never matches). */
  rx: RegExp | null;
  invalid: boolean;
}

export interface GuardOptions {
  clock?: () => number;
  testMs?: number;
  runMs?: number;
}

export interface LinesOptions extends GuardOptions {
  /**
   * Start at this line (default 0): a run that stopped at its deadline reports `processed`, and the caller carries on from there in
   * its next slice. Rules the guard skipped in an earlier slice are tested again in the new one (a slice has its own guard).
   */
  from?: number;
}

export interface SkippedRule { index: number; id: string }

/** The clock is read only every this-many pattern tests inside a line (reading it for every test costs more than the tests). */
const CHECK_EVERY = 8;

class Run {
  readonly start: number;
  readonly slow = new Set<number>();
  incomplete = false;
  patternTests = 0;
  readonly clock: () => number;
  readonly testMs: number;
  readonly runMs: number;
  constructor(o: GuardOptions = {}) {
    this.clock = o.clock ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    this.testMs = o.testMs ?? LIMITS.TEST_MS;
    this.runMs = o.runMs ?? LIMITS.RUN_MS;
    this.start = this.clock();
  }
  expired(): boolean { return this.clock() - this.start > this.runMs; }
}

function compile(rules: readonly BankRule[]): Compiled[] {
  return rules.map((rule, index) => {
    if (rule.match.mode === 'contains') return { rule, index, needle: normaliseText(rule.match.text), rx: null, invalid: false };
    // A stored or imported pattern is checked again here: a hand-edited store can never put an unchecked pattern to work.
    if (checkRulePattern(rule.match.text)) return { rule, index, needle: '', rx: null, invalid: true };
    try { return { rule, index, needle: '', rx: new RegExp(rule.match.text.trim(), 'i'), invalid: false }; } catch { return { rule, index, needle: '', rx: null, invalid: true }; }
  });
}

/** The side and amount conditions (cheap). */
function scopeMatches(rule: BankRule, s: PreparedSubject): boolean {
  const m = rule.match;
  if (m.side === 'statement-debit' && s.side !== 'debit') return false;
  if (m.side === 'statement-credit' && s.side !== 'credit') return false;
  if (m.minMinor !== null && s.minor < m.minMinor) return false;
  if (m.maxMinor !== null && s.minor > m.maxMinor) return false;
  return true;
}

/** One rule against one prepared line. `undefined` = the rule was skipped (slow) and the answer is unknown. */
function test(c: Compiled, s: PreparedSubject, run: Run, tried: Compiled[]): boolean | undefined {
  if (!c.rule.enabled || c.invalid) return false;
  if (run.slow.has(c.index)) return undefined;
  if (!scopeMatches(c.rule, s)) return false;
  if (c.rx === null) return s.text.includes(c.needle);
  tried.push(c);
  const hit = c.rx.test(s.cut);
  if (++run.patternTests % CHECK_EVERY === 0 && run.expired()) run.incomplete = true;
  return hit;
}

/**
 * One line against the rules, in order. The line is timed as a whole (two clock readings, so the guard costs next to nothing); only
 * when the whole line took longer than one test may, the pattern rules it tried are timed ONE BY ONE to find the slow one(s).
 * A single test longer than the limit makes its line longer than the limit, so it is always found this way.
 */
function evalLine(compiled: Compiled[], s: PreparedSubject, run: Run, firstOnly: boolean): number[] {
  const tried: Compiled[] = [];
  const hits: number[] = [];
  const t0 = run.clock();
  for (const c of compiled) {
    if (test(c, s, run, tried) === true) { hits.push(c.index); if (firstOnly) break; }
    if (run.incomplete) break;
  }
  if (run.clock() - t0 > run.testMs) {
    for (const c of tried) {
      if (run.slow.has(c.index)) continue;
      const a0 = run.clock();
      c.rx!.test(s.cut);
      if (run.clock() - a0 > run.testMs) run.slow.add(c.index);
    }
  }
  return hits;
}

const skippedOf = (compiled: Compiled[], run: Run): SkippedRule[] =>
  [...run.slow].sort((a, b) => a - b).map(index => ({ index, id: compiled[index].rule.id }));

export interface RuleHit { rule: BankRule; index: number }

export interface FindResult {
  match: RuleHit | null;
  /** Rules the time guard skipped: "no match" is NOT known for them. */
  skipped: SkippedRule[];
  incomplete: boolean;
}

/** The first enabled rule that matches one line. */
export function findRule(rules: readonly BankRule[], subject: RuleSubject, opts?: GuardOptions): FindResult {
  const compiled = compile(rules);
  const run = new Run(opts);
  const hits = evalLine(compiled, prepareSubject(subject), run, true);
  const match = hits.length ? { rule: compiled[hits[0]].rule, index: hits[0] } : null;
  return { match, skipped: skippedOf(compiled, run), incomplete: run.incomplete };
}

export interface LineMatch extends RuleHit {
  /** How many LATER enabled rules also match this line. */
  alsoLater: number;
}

export interface LinesResult {
  /** Per line, in input order: the first match, or null (no match, or not processed, see `processed`). */
  perLine: (LineMatch | null)[];
  /** Per rule (list order): how many lines it matches FIRST (the line it would act on). */
  firstCounts: number[];
  /** Per rule: how many lines it matches at all (including lines an earlier rule wins). */
  anyCounts: number[];
  /** The index after the last line fully evaluated (absolute, so a next slice can start there); below the line count means the run stopped early. */
  processed: number;
  incomplete: boolean;
  /** Rules the time guard skipped during the run. */
  skipped: SkippedRule[];
  /** Rules whose pattern is not acceptable (never matched). */
  invalid: SkippedRule[];
}

/** Every enabled rule against every line: the first match, how many later rules agree, and the per-rule counts (for the preview). */
export function matchLines(rules: readonly BankRule[], subjects: readonly RuleSubject[], opts?: LinesOptions): LinesResult {
  const compiled = compile(rules);
  const run = new Run(opts);
  const perLine: (LineMatch | null)[] = new Array(subjects.length).fill(null);
  const firstCounts = rules.map(() => 0);
  const anyCounts = rules.map(() => 0);
  const from = Math.max(0, Math.min(subjects.length, Math.floor(opts?.from ?? 0)));
  let processed = from;
  for (let i = from; i < subjects.length; i++) {
    if (run.expired()) { run.incomplete = true; break; }
    const s = prepareSubject(subjects[i]);
    const hits = evalLine(compiled, s, run, false);
    if (run.incomplete) break;                                                 // the line in progress is dropped, counted nowhere
    hits.forEach(h => { anyCounts[h]++; });
    if (hits.length) { perLine[i] = { rule: rules[hits[0]], index: hits[0], alsoLater: hits.length - 1 }; firstCounts[hits[0]]++; }
    processed = i + 1;
  }
  return {
    perLine, firstCounts, anyCounts, processed, incomplete: run.incomplete || processed < subjects.length,
    skipped: skippedOf(compiled, run),
    invalid: compiled.filter(c => c.invalid).map(c => ({ index: c.index, id: c.rule.id })),
  };
}
