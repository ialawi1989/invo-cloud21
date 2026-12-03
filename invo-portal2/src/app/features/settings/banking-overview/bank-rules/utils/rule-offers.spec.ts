import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi } from 'vitest';

import type { StatementLine } from '../../create-entry/models/create-entry.types';
import { BankRule, LIMITS } from '../models/bank-rules.types';
import { mkRule } from './bank-rules.test-utils';
import { OfferRow, RuleOffers } from './rule-offers';
import { prefillOf } from './rule-prefill';

const line = (description: string, amount = 10, direction: 'in' | 'out' | null = 'out'): StatementLine =>
  ({ key: description, date: '2026-11-05', amount, direction, reference: '', description });
const row = (id: string, description: string, over: Partial<OfferRow> & { amount?: number; direction?: 'in' | 'out' | null } = {}): OfferRow =>
  ({ id, canCreate: over.canCreate ?? true, line: line(description, over.amount ?? 10, over.direction === undefined ? 'out' : over.direction) });
const pat = (id: string, text: string, over: Parameters<typeof mkRule>[0] = {}) => mkRule({ id, ...over, match: { mode: 'pattern', text, ...over.match } });
const stepClock = (step: number) => { let t = 0; return () => { t += step; return t; }; };

const make = (initialRules: BankRule[], initialRows: OfferRow[], extra: { guard?: object; yieldFn?: () => Promise<void> } = {}) => {
  const rules = signal(initialRules);
  const rows = signal(initialRows);
  const offers = TestBed.runInInjectionContext(() => new RuleOffers({ rules: () => rules(), rows: () => rows(), dp: () => 3, ...extra }));
  TestBed.tick();
  return { rules, rows, offers };
};
const settle = async () => { TestBed.tick(); await new Promise(r => setTimeout(r, 20)); TestBed.tick(); };

describe('which rule applies to which line', () => {
  it('the FIRST enabled matching rule wins, and only that one is offered', () => {
    const { offers } = make(
      [mkRule({ id: 'a', name: 'POS', match: { text: 'pos' } }), mkRule({ id: 'b', name: 'POS fee', match: { text: 'pos fee' } })],
      [row('r1', 'POS fee Nov'), row('r2', 'Bank charge')],
    );
    expect(offers.offerFor('r1')).toMatchObject({ index: 0, rule: { id: 'a' } });
    expect(offers.offerFor('r2')).toBeNull();
  });

  it('the order of the list is the priority', () => {
    const list = [mkRule({ id: 'a', match: { text: 'pos' } }), mkRule({ id: 'b', match: { text: 'pos fee' } })];
    expect(make([...list].reverse(), [row('r1', 'POS fee')]).offers.offerFor('r1')?.rule.id).toBe('b');
  });

  it('a disabled rule offers nothing (and does not hide a later rule)', () => {
    const { offers } = make([mkRule({ id: 'a', enabled: false, match: { text: 'pos' } }), mkRule({ id: 'b', match: { text: 'pos' } })], [row('r1', 'POS')]);
    expect(offers.offerFor('r1')?.rule.id).toBe('b');
    expect(make([mkRule({ id: 'a', enabled: false, match: { text: 'pos' } })], [row('r1', 'POS')]).offers.offerFor('r1')).toBeNull();
  });

  it('a side-scoped rule does not match a line whose side is unknown; an unscoped rule does', () => {
    const rows = [row('d', 'POS', { direction: 'out' }), row('c', 'POS', { direction: 'in' }), row('u', 'POS', { direction: null })];
    const scoped = make([mkRule({ id: 'a', match: { text: 'pos', side: 'statement-debit' } })], rows).offers;
    expect([scoped.offerFor('d')?.rule.id, scoped.offerFor('c'), scoped.offerFor('u')]).toEqual(['a', null, null]);
    const credit = make([mkRule({ id: 'a', match: { text: 'pos', side: 'statement-credit' } })], rows).offers;
    expect([credit.offerFor('d'), credit.offerFor('c')?.rule.id, credit.offerFor('u')]).toEqual([null, 'a', null]);
    const any = make([mkRule({ id: 'a', match: { text: 'pos' } })], rows).offers;
    expect(['d', 'c', 'u'].map(id => any.offerFor(id)?.rule.id)).toEqual(['a', 'a', 'a']);
  });

  it('only lines that can still be created get an offer (matched, tagged and already created lines are not in the list or are not creatable)', () => {
    const { offers } = make([mkRule({ id: 'a', match: { text: 'pos' } })], [row('ok', 'POS'), row('created', 'POS', { canCreate: false })]);
    expect(offers.offerFor('ok')).not.toBeNull();
    expect(offers.offerFor('created')).toBeNull();
    expect(offers.offerFor('not-in-the-list')).toBeNull();
    expect(offers.groups().map(g => g.rowIds)).toEqual([['ok']]);
  });

  it('amount ranges are exact in minor units (0.1 + 0.2 is 0.300)', () => {
    const rule = mkRule({ id: 'a', match: { text: 'pos', minMinor: 300, maxMinor: 300 } });
    const { offers } = make([rule], [row('exact', 'POS', { amount: 0.1 + 0.2 }), row('off', 'POS', { amount: 0.301 })]);
    expect(offers.offerFor('exact')?.rule.id).toBe('a');
    expect(offers.offerFor('off')).toBeNull();
  });

  it('groups: one per rule, in priority order, with exactly the creatable lines that rule wins', () => {
    const { offers } = make(
      [mkRule({ id: 'a', name: 'A', match: { text: 'pos' } }), mkRule({ id: 'b', name: 'B', match: { text: 'fee' } })],
      [row('1', 'pos one'), row('2', 'bank fee'), row('3', 'pos two'), row('4', 'other'), row('5', 'pos fee')],
    );
    expect(offers.groups().map(g => [g.rule.id, g.rowIds])).toEqual([['a', ['1', '3', '5']], ['b', ['2']]]);
  });

  it('no enabled rule, no lines: no offers and no pause notice', () => {
    expect(make([], [row('1', 'pos')]).offers.groups()).toEqual([]);
    expect(make([mkRule({ id: 'a', match: { text: 'pos' } })], []).offers.groups()).toEqual([]);
    expect(make([mkRule({ id: 'a', enabled: false, match: { text: 'pos' } })], [row('1', 'pos')]).offers.state().incomplete).toBe(false);
  });
});

describe('matching runs once per change, not per cell', () => {
  it('reading offers any number of times starts nothing; a change of the lines or of the rules starts exactly one run', async () => {
    const { rules, rows, offers } = make([mkRule({ id: 'a', match: { text: 'pos' } })], [row('1', 'pos'), row('2', 'pos')]);
    expect(offers.runCount).toBe(1);
    for (let i = 0; i < 50; i++) { offers.offerFor('1'); offers.offerFor('2'); offers.groups(); }
    TestBed.tick();
    expect(offers.runCount).toBe(1);
    rows.set([row('1', 'pos'), row('2', 'pos'), row('3', 'pos')]);
    await settle();
    expect(offers.runCount).toBe(2);
    rules.set([mkRule({ id: 'b', match: { text: 'pos' } })]);
    await settle();
    expect(offers.runCount).toBe(3);
    expect(offers.offerFor('3')?.rule.id).toBe('b');
    await settle();
    expect(offers.runCount).toBe(3);                                         // nothing changed: no run
  });

  it('a lines change that does not change what can be created restarts nothing visible but is still one run', async () => {
    const { rows, offers } = make([mkRule({ id: 'a', match: { text: 'pos' } })], [row('1', 'pos')]);
    rows.set([row('1', 'pos'), row('2', 'zzz', { canCreate: false })]);
    await settle();
    expect(offers.runCount).toBe(2);
    expect(offers.offerFor('1')).not.toBeNull();
  });
});

describe('the time guard: paused rules offer nothing, and are never "no match"', () => {
  it('a rule paused by the guard offers nothing and is listed', () => {
    const { offers } = make(
      [pat('slow', 'pos'), mkRule({ id: 'b', match: { text: 'fee' } })],
      [row('1', 'pos one'), row('2', 'pos two'), row('3', 'bank fee')],
      { guard: { clock: stepClock(6), testMs: 5, runMs: 1e9 } },
    );
    expect(offers.pausedRules().map(r => r.id)).toEqual(['slow']);
    expect(offers.offerFor('1')).toBeNull();                                  // it answered once, then it was paused: still no action from it
    expect(offers.offerFor('2')).toBeNull();
    expect(offers.groups().map(g => g.rule.id)).not.toContain('slow');
  });

  it('a line that a paused EARLIER rule might have taken first gets no offer from a later rule', () => {
    const { offers } = make(
      [pat('slow', 'zzz'), mkRule({ id: 'b', match: { text: 'fee' } })],
      [row('1', 'bank fee')],
      { guard: { clock: stepClock(6), testMs: 5, runMs: 1e9 } },
    );
    expect(offers.pausedRules().map(r => r.id)).toEqual(['slow']);
    expect(offers.offerFor('1')).toBeNull();                                  // rule 0's answer is unknown, so the priority of rule 1 is unknown
  });

  it('a paused LATER rule does not take away the offer of an earlier rule', () => {
    const { offers } = make(
      [mkRule({ id: 'a', match: { text: 'fee' } }), pat('slow', 'zzz')],
      [row('1', 'bank fee')],
      { guard: { clock: stepClock(6), testMs: 5, runMs: 1e9 } },
    );
    expect(offers.pausedRules().map(r => r.id)).toEqual(['slow']);
    expect(offers.offerFor('1')?.rule.id).toBe('a');
  });

  it('a rule with an unacceptable pattern never matches and is reported separately', () => {
    const { offers } = make([pat('bad', '(a+)+b'), mkRule({ id: 'b', match: { text: 'pos' } })], [row('1', 'aaab pos')]);
    expect(offers.state().invalidRules.map(r => r.id)).toEqual(['bad']);
    expect(offers.offerFor('1')?.rule.id).toBe('b');
  });
});

describe('slices', () => {
  it('a long list is matched in slices and the offers grow until it is complete', async () => {
    const many = Array.from({ length: 120 }, (_, i) => row(`r${i}`, i % 2 ? 'pos fee x' : 'bank y'));
    const yieldFn = vi.fn(() => Promise.resolve());
    const { offers } = make([mkRule({ id: 'a', match: { text: 'pos' } })], many, { guard: { clock: stepClock(1), runMs: 20 }, yieldFn });
    await settle();
    expect(yieldFn).toHaveBeenCalled();
    expect(offers.state()).toMatchObject({ processed: 120, total: 120, incomplete: false });
    expect(offers.groups()[0].rowIds).toHaveLength(60);
  });

  it('while slices are still running the state says it is incomplete (the menu shows how far it got)', async () => {
    const many = Array.from({ length: 120 }, (_, i) => row(`r${i}`, 'pos'));
    let release: () => void = () => undefined;
    const yieldFn = () => new Promise<void>(res => { release = res; });
    const { offers } = make([mkRule({ id: 'a', match: { text: 'pos' } })], many, { guard: { clock: stepClock(1), runMs: 20 }, yieldFn });
    expect(offers.state().incomplete).toBe(true);
    expect(offers.state().processed).toBeGreaterThan(0);
    expect(offers.state().processed).toBeLessThan(120);
    for (let i = 0; i < 200 && offers.state().incomplete; i++) { release(); await new Promise(r => setTimeout(r, 0)); }
    expect(offers.state().incomplete).toBe(false);
  });

  it('a newer change cancels an older run (its late slices never overwrite the answer)', async () => {
    const many = Array.from({ length: 120 }, (_, i) => row(`r${i}`, 'pos'));
    const { rows, offers } = make([mkRule({ id: 'a', match: { text: 'pos' } })], many, { guard: { clock: stepClock(1), runMs: 20 }, yieldFn: () => Promise.resolve() });
    rows.set([row('only', 'pos')]);
    await settle();
    expect(offers.state().total).toBe(1);
    expect([...offers.state().byRow.keys()]).toEqual(['only']);
  });

  it('the guard defaults are the 3A ones', () => {
    expect([LIMITS.TEST_MS, LIMITS.RUN_MS]).toEqual([5, 150]);
  });
});

describe('the prefill a rule suggests', () => {
  it('carries the rule\'s type, account, description and name; VAT only for an Expense', () => {
    const expense = mkRule({ id: 'a', name: 'Card fees', action: { type: 'expense', description: 'Card fee', vatTaxId: 't1', offsetAccount: { id: 'e1', name: 'Bank charges', code: '5100' } } });
    expect(prefillOf(expense)).toEqual({ type: 'expense', offsetAccountId: 'e1', offsetAccountName: 'Bank charges', description: 'Card fee', vatTaxId: 't1', ruleName: 'Card fees' });
    const journal = { ...expense, action: { ...expense.action, type: 'journal' as const } };
    expect(prefillOf(journal)).toMatchObject({ type: 'journal', vatTaxId: null });
    expect(prefillOf(mkRule({ id: 'b' })).description).toBeNull();
  });
});
