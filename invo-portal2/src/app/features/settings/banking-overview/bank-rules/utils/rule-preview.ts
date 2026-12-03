import { GuardOptions, matchLines } from './bank-rules.match';
import { BankRule, LIMITS } from '../models/bank-rules.types';
import { RuleLinesSnapshot } from './rule-lines';

/** How many example descriptions a rule shows. */
export const SAMPLE_COUNT = 5;

/** The state of a preview, per rule in list order. Every number only ever grows as slices finish. */
export interface PreviewState {
  total: number;
  /** Lines checked so far (absolute). */
  processed: number;
  /** All slices finished. */
  done: boolean;
  /** The preview stopped before every line was checked (cancelled, or a line was too slow to finish). */
  incomplete: boolean;
  /** Per rule: lines it matches (whether or not an earlier rule wins them). */
  matches: number[];
  /** Per rule: lines it wins, that is the lines it would act on (first matching enabled rule). */
  wins: number[];
  /** Per rule: of its wins, how many are still not in books. */
  winsNotInBooks: number[];
  /** Per rule: lines it wins that ALSO match a later rule. */
  alsoLater: number[];
  /** Per rule: up to SAMPLE_COUNT descriptions of lines it wins. */
  samples: string[][];
  /** Rules the time guard paused: their counts are NOT complete (never "no match"). */
  skipped: number[];
  /** Rules whose pattern is not accepted: they never match. */
  invalid: number[];
}

export function emptyPreview(ruleCount: number, total: number): PreviewState {
  const zeros = () => new Array<number>(ruleCount).fill(0);
  return {
    total, processed: 0, done: total === 0, incomplete: false,
    matches: zeros(), wins: zeros(), winsNotInBooks: zeros(), alsoLater: zeros(),
    samples: Array.from({ length: ruleCount }, () => []), skipped: [], invalid: [],
  };
}

export interface PreviewOptions {
  /** Called after every slice with the totals so far. */
  onProgress?: (state: PreviewState) => void;
  /** Checked between slices: true stops the preview (an older preview superseded by a newer one). */
  cancelled?: () => boolean;
  /** Gives the page a turn between slices. Default: a macrotask. */
  yieldFn?: () => Promise<void>;
  guard?: GuardOptions;
}

const nextTurn = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/**
 * Runs the rules over the statement's lines in SLICES (`matchLines` with `from`/`processed`), handing the page a turn between slices,
 * so no step blocks it for much more than the guard's 150 ms. The counts add up across slices. Rules the guard paused and rules with an
 * unacceptable pattern are reported, never counted as "no match". If a single line cannot be finished within a slice the slice is given
 * more time a few times; if it still cannot, the preview stops and says so (incomplete).
 */
export async function runPreview(rules: readonly BankRule[], lines: RuleLinesSnapshot, opts: PreviewOptions = {}): Promise<PreviewState> {
  const total = lines.subjects.length;
  const state = emptyPreview(rules.length, total);
  const skipped = new Set<number>();
  const invalid = new Set<number>();
  const yieldFn = opts.yieldFn ?? nextTurn;
  let from = 0;
  let extra = 0;
  while (from < total) {
    if (opts.cancelled?.()) { state.incomplete = true; return finish(state, skipped, invalid); }
    const baseMs = opts.guard?.runMs ?? LIMITS.RUN_MS;
    const res = matchLines(rules, lines.subjects, { ...opts.guard, from, runMs: baseMs * 2 ** extra });
    res.skipped.forEach(s => skipped.add(s.index));
    res.invalid.forEach(s => invalid.add(s.index));
    if (res.processed <= from) {
      // Not one line finished inside the slice: allow more time (up to 8x), then give up honestly.
      if (++extra > 3) { state.incomplete = true; return finish(state, skipped, invalid); }
      continue;
    }
    extra = 0;
    for (let i = from; i < res.processed; i++) {
      const hit = res.perLine[i];
      if (!hit) continue;
      state.wins[hit.index]++;
      if (lines.notInBooks[i]) state.winsNotInBooks[hit.index]++;
      if (hit.alsoLater > 0) state.alsoLater[hit.index]++;
      const samples = state.samples[hit.index];
      if (samples.length < SAMPLE_COUNT) samples.push(lines.subjects[i].description);
    }
    res.anyCounts.forEach((n, i) => { state.matches[i] += n; });
    from = res.processed;
    state.processed = from;
    state.done = from >= total;
    opts.onProgress?.(finish({ ...state }, skipped, invalid));
    if (from < total) await yieldFn();
  }
  return finish(state, skipped, invalid);
}

function finish(state: PreviewState, skipped: ReadonlySet<number>, invalid: ReadonlySet<number>): PreviewState {
  state.skipped = [...skipped].sort((a, b) => a - b);
  state.invalid = [...invalid].sort((a, b) => a - b);
  state.done = !state.incomplete && state.processed >= state.total;
  return state;
}
