import { computed, effect, signal, untracked } from '@angular/core';

import type { StatementLine } from '../../create-entry/models/create-entry.types';
import { GuardOptions, LineMatch, matchLines } from './bank-rules.match';
import { BankRule, LIMITS } from '../models/bank-rules.types';
import { subjectOf } from './rule-lines';

/** One "Not in books" line as the offers read it (the Create entry view row). */
export interface OfferRow {
  id: string;
  canCreate: boolean;
  line: StatementLine;
}

/** The rule that applies to a line (first enabled match wins) and its place in the list. */
export interface RuleOffer {
  rule: BankRule;
  index: number;
}

/** The creatable lines ONE rule applies to (what "Create all from rule" works on). */
export interface OfferGroup {
  rule: BankRule;
  index: number;
  rowIds: string[];
}

export interface OffersState {
  byRow: ReadonlyMap<string, RuleOffer>;
  groups: OfferGroup[];
  /** Rules the time guard paused: nothing is offered from them, and a line a paused earlier rule might have taken gets no offer. */
  pausedRules: BankRule[];
  invalidRules: BankRule[];
  /** Lines checked so far / lines to check; the matching runs in slices. */
  processed: number;
  total: number;
  incomplete: boolean;
}

export const NO_OFFERS: OffersState = { byRow: new Map(), groups: [], pausedRules: [], invalidRules: [], processed: 0, total: 0, incomplete: false };

export interface OffersDeps {
  rules: () => readonly BankRule[];
  /** The Create entry view rows (read inside a computed, so it must read signals). */
  rows: () => readonly OfferRow[];
  dp: () => number;
  guard?: GuardOptions;
  yieldFn?: () => Promise<void>;
}

const nextTurn = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/**
 * Which saved rule applies to which "Not in books" line. The matching runs ONCE per change of the rules or of the lines (not per cell
 * that is drawn), through the 3A matcher and its slicing contract, and the cells and the menu only read the answer. Only lines the
 * Create entry list still lets the user create get an offer, so matched lines and lines already created never do. An offer is only a
 * suggestion: nothing is created from here. Must be created where `effect()` works (a field initialiser).
 */
export class RuleOffers {
  readonly state = signal<OffersState>(NO_OFFERS);
  private token = 0;
  private runs = 0;

  private readonly input = computed(() => ({ rules: this.deps.rules(), rows: this.deps.rows().filter(r => r.canCreate) }));

  constructor(private deps: OffersDeps) {
    effect(() => {
      const { rules, rows } = this.input();
      untracked(() => { void this.run(rules, rows); });
    });
  }

  /** How many times the matching was started (a change of the rules or of the lines starts one; drawing cells does not). */
  get runCount(): number { return this.runs; }

  readonly groups = computed(() => this.state().groups);
  readonly pausedRules = computed(() => this.state().pausedRules);

  offerFor(rowId: string): RuleOffer | null {
    return this.state().byRow.get(rowId) ?? null;
  }

  private async run(rules: readonly BankRule[], rows: readonly OfferRow[]): Promise<void> {
    const mine = ++this.token;
    this.runs++;
    if (!rows.length || !rules.some(r => r.enabled)) { this.state.set(NO_OFFERS); return; }
    const dp = this.deps.dp();
    const subjects = rows.map(r => subjectOf(r.line, dp));
    const hits: (LineMatch | null)[] = new Array(rows.length).fill(null);
    const paused = new Set<number>();
    const invalid = new Set<number>();
    const baseMs = this.deps.guard?.runMs ?? LIMITS.RUN_MS;
    let from = 0;
    let extra = 0;
    while (from < rows.length) {
      if (mine !== this.token) return;
      const res = matchLines(rules, subjects, { ...this.deps.guard, from, runMs: baseMs * 2 ** extra });
      res.skipped.forEach(s => paused.add(s.index));
      res.invalid.forEach(s => invalid.add(s.index));
      if (res.processed <= from) {
        if (++extra > 3) { this.publish(rules, rows, hits, from, paused, invalid, true); return; }   // one line could not be finished: say so
        continue;
      }
      extra = 0;
      for (let i = from; i < res.processed; i++) hits[i] = res.perLine[i];
      from = res.processed;
      this.publish(rules, rows, hits, from, paused, invalid, false);
      if (from < rows.length) await (this.deps.yieldFn ?? nextTurn)();
    }
  }

  private publish(rules: readonly BankRule[], rows: readonly OfferRow[], hits: (LineMatch | null)[], processed: number,
                  paused: ReadonlySet<number>, invalid: ReadonlySet<number>, stalled: boolean): void {
    const firstPaused = paused.size ? Math.min(...paused) : Infinity;
    const byRow = new Map<string, RuleOffer>();
    const groups = new Map<number, OfferGroup>();
    for (let i = 0; i < processed; i++) {
      const hit = hits[i];
      // A paused rule gives no offer, and a line that a paused EARLIER rule might have taken first gets none either (its priority is unknown).
      if (!hit || paused.has(hit.index) || hit.index > firstPaused) continue;
      byRow.set(rows[i].id, { rule: hit.rule, index: hit.index });
      const g = groups.get(hit.index) ?? { rule: hit.rule, index: hit.index, rowIds: [] };
      g.rowIds.push(rows[i].id);
      groups.set(hit.index, g);
    }
    this.state.set({
      byRow,
      groups: [...groups.values()].sort((a, b) => a.index - b.index),
      pausedRules: [...paused].sort((a, b) => a - b).map(i => rules[i]),
      invalidRules: [...invalid].sort((a, b) => a - b).map(i => rules[i]),
      processed, total: rows.length, incomplete: stalled || processed < rows.length,
    });
  }
}
