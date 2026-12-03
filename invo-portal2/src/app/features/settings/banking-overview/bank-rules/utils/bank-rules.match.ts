import { normaliseText } from './bank-rules.normalise';
import { BankRule, LIMITS, RuleMode, RuleSubject } from '../models/bank-rules.types';
import { checkRulePattern } from './bank-rules.validate';
import { needlesOf } from './bank-rules.words';

// ────────────────────────────────────────────────────────────────────
// The matcher. Pure. A rule matches a line when ALL of these hold:
//   - side: 'any' matches every line (including one whose side is unknown); a side-scoped rule needs the same side and never
//     matches an unknown side;
//   - amount: inside the inclusive range, in integer minor units;
//   - description (when set): 'contains' looks for EVERY word (up to 5, AND) inside the FULL normalised description; 'pattern' runs
//     the regular expression on the first LIMITS.PATTERN_TEXT characters of the NORMALISED description (the pattern itself is not
//     normalised);
//   - reference (when set, Phase 4B): the same two modes on the line's normalised REFERENCE. A line with no reference never matches a
//     rule that has a reference condition. Description and reference combine with AND.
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
  /** The normalised reference ('' when the line has none) and the part pattern rules see of it. */
  ref: string;
  refCut: string;
  minor: number;
  side: RuleSubject['side'];
}

export function prepareSubject(s: RuleSubject): PreparedSubject {
  const text = normaliseText((s.description ?? '').slice(0, LIMITS.RAW_TEXT));
  const ref = normaliseText((s.reference ?? '').slice(0, LIMITS.RAW_TEXT));
  return { text, cut: text.slice(0, LIMITS.PATTERN_TEXT), ref, refCut: ref.slice(0, LIMITS.PATTERN_TEXT), minor: s.minor, side: s.side };
}

/** One compiled text condition: contains = every needle must appear; pattern = the expression. */
interface CondC {
  needles: string[];
  rx: RegExp | null;
}

interface Compiled {
  rule: BankRule;
  index: number;
  /** The description condition (null = not set) and the reference condition (null = not set). */
  desc: CondC | null;
  ref: CondC | null;
  /** A condition that cannot be used (a pattern that is not acceptable, nothing to look for): such a rule never matches. */
  invalid: boolean;
}

/** A pattern test that was run, kept so a slow line can be timed test by test. */
interface Tried { index: number; rx: RegExp; cut: string }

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

/** null = the condition is not set; 'invalid' = it cannot be used. */
function compileCondition(mode: RuleMode, text: string): CondC | null | 'invalid' {
  if (!text) return null;
  if (mode === 'contains') {
    const needles = needlesOf(text);
    return needles.length ? { needles, rx: null } : 'invalid';
  }
  // A stored or imported pattern is checked again here: a hand-edited store can never put an unchecked pattern to work.
  if (checkRulePattern(text)) return 'invalid';
  try { return { needles: [], rx: new RegExp(text.trim(), 'i') }; } catch { return 'invalid'; }
}

function compile(rules: readonly BankRule[]): Compiled[] {
  return rules.map((rule, index) => {
    const desc = compileCondition(rule.match.mode, rule.match.text);
    const ref = rule.match.reference ? compileCondition(rule.match.reference.mode, rule.match.reference.text) : null;
    if (desc === 'invalid' || ref === 'invalid' || (desc === null && ref === null)) return { rule, index, desc: null, ref: null, invalid: true };
    return { rule, index, desc, ref, invalid: false };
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
function test(c: Compiled, s: PreparedSubject, run: Run, tried: Tried[]): boolean | undefined {
  if (!c.rule.enabled || c.invalid) return false;
  if (run.slow.has(c.index)) return undefined;
  if (!scopeMatches(c.rule, s)) return false;
  if (c.ref && !s.ref) return false;                                           // no reference on the line: a reference rule cannot match
  const parts: [CondC, string, string][] = [];
  if (c.desc) parts.push([c.desc, s.text, s.cut]);
  if (c.ref) parts.push([c.ref, s.ref, s.refCut]);
  // AND. The cheap word conditions first, so the pattern tests only run for lines that already passed them.
  for (const [cond, text] of parts) if (cond.rx === null && !cond.needles.every(n => text.includes(n))) return false;
  for (const [cond, , cut] of parts) {
    if (cond.rx === null) continue;
    tried.push({ index: c.index, rx: cond.rx, cut });
    const hit = cond.rx.test(cut);
    if (++run.patternTests % CHECK_EVERY === 0 && run.expired()) run.incomplete = true;
    if (!hit || run.incomplete) return hit;
  }
  return true;
}

/**
 * One line against the rules, in order. The line is timed as a whole (two clock readings, so the guard costs next to nothing); only
 * when the whole line took longer than one test may, the pattern rules it tried are timed ONE BY ONE to find the slow one(s).
 * A single test longer than the limit makes its line longer than the limit, so it is always found this way.
 */
function evalLine(compiled: Compiled[], s: PreparedSubject, run: Run, firstOnly: boolean): number[] {
  const tried: Tried[] = [];
  const hits: number[] = [];
  const t0 = run.clock();
  for (const c of compiled) {
    if (test(c, s, run, tried) === true) { hits.push(c.index); if (firstOnly) break; }
    if (run.incomplete) break;
  }
  if (run.clock() - t0 > run.testMs) {
    for (const u of tried) {
      if (run.slow.has(u.index)) continue;
      const a0 = run.clock();
      u.rx.test(u.cut);
      if (run.clock() - a0 > run.testMs) run.slow.add(u.index);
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
