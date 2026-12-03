import { describe, it, expect } from 'vitest';

import { findRule, matchLines } from './utils/bank-rules.match';
import { BankRule, RuleMatch, RuleSubject } from './models/bank-rules.types';
import { mkRule } from './utils/bank-rules.test-utils';

const S = (description: string, reference: string | null | undefined, minor = 1000, side: RuleSubject['side'] = 'debit'): RuleSubject => ({ description, reference, minor, side });
const ids = (rules: BankRule[], s: RuleSubject) => findRule(rules, s).match?.rule.id ?? null;
/** A rule with a description condition (default text 'pos') and optionally a reference condition. */
const R = (id: string, match: Partial<RuleMatch>) => mkRule({ id, match });

describe('Phase 4B matching: several words (AND)', () => {
  const rules = [R('a', { text: 'card | fee | visa' })];

  it('every word must appear', () => {
    expect(ids(rules, S('visa card annual fee', ''))).toBe('a');
    expect(ids(rules, S('FEE for VISA CARD', ''))).toBe('a');
  });

  it('one missing word fails the match', () => {
    expect(ids(rules, S('visa card', ''))).toBeNull();
    expect(ids(rules, S('card fee', ''))).toBeNull();
    expect(ids(rules, S('fee visa', ''))).toBeNull();
  });

  it('the words may be anywhere and in any order; a phrase is looked for as a whole', () => {
    expect(ids([R('p', { text: 'annual fee | visa' })], S('visa  annual   fee', ''))).toBe('p');
    expect(ids([R('p', { text: 'annual fee | visa' })], S('annual card fee visa', ''))).toBeNull();
  });

  it('five words are used, and they all count', () => {
    const five = [R('f', { text: 'a1 | b2 | c3 | d4 | e5' })];
    expect(ids(five, S('a1 b2 c3 d4 e5', ''))).toBe('f');
    expect(ids(five, S('a1 b2 c3 d4', ''))).toBeNull();
  });

  it('a literal | is looked for as a pipe', () => {
    expect(ids([R('l', { text: 'a\\|b' })], S('x a|b y', ''))).toBe('l');
    expect(ids([R('l', { text: 'a\\|b' })], S('a b', ''))).toBeNull();
  });

  it('there is no OR: words are never alternatives', () => {
    expect(ids([R('o', { text: 'salary | bonus' })], S('salary only', ''))).toBeNull();
  });

  it('a text of only separators looks for nothing and never matches (not everything)', () => {
    expect(ids([R('e', { text: '|||' })], S('anything', 'ref'))).toBeNull();
  });
});

describe('Phase 4B matching: the reference condition', () => {
  it('a reference condition alone', () => {
    const rules = [R('r', { text: '', reference: { mode: 'contains', text: 'TRX-9' } })];
    expect(ids(rules, S('whatever', 'trx-9001'))).toBe('r');
    expect(ids(rules, S('whatever', 'TRX-1'))).toBeNull();
  });

  it('a description condition alone still works and ignores the reference', () => {
    const rules = [R('d', { text: 'pos' })];
    expect(ids(rules, S('pos sale', 'anything'))).toBe('d');
    expect(ids(rules, S('pos sale', null))).toBe('d');
    expect(ids(rules, S('pos sale', undefined))).toBe('d');
  });

  it('both are set: AND (one failing is enough to fail)', () => {
    const rules = [R('b', { text: 'pos', reference: { mode: 'contains', text: 'trx' } })];
    expect(ids(rules, S('pos sale', 'TRX-1'))).toBe('b');
    expect(ids(rules, S('pos sale', 'inv-1'))).toBeNull();
    expect(ids(rules, S('atm cash', 'TRX-1'))).toBeNull();
  });

  it('a line with no reference never matches a rule that has a reference condition', () => {
    const rules = [R('r', { text: '', reference: { mode: 'contains', text: 'trx' } }), R('both', { text: 'pos', reference: { mode: 'contains', text: 'trx' } })];
    for (const ref of [null, undefined, '', '   ']) {
      expect(ids(rules, S('pos trx', ref))).toBeNull();
    }
    // a reference PATTERN must not match the empty reference either
    expect(ids([R('p', { text: '', reference: { mode: 'pattern', text: '^trx' } })], S('x', ''))).toBeNull();
  });

  it('the reference is normalised like the description (case, Arabic digits, invisible characters)', () => {
    const rules = [R('n', { text: '', reference: { mode: 'contains', text: 'ref 500' } })];
    expect(ids(rules, S('x', 'REF ٥٠٠'))).toBe('n');
    expect(ids(rules, S('x', 'ref' + String.fromCharCode(0x200b) + ' 500'))).toBe('n');
  });

  it('the reference condition takes words too (all must appear)', () => {
    const rules = [R('w', { text: '', reference: { mode: 'contains', text: 'inv | 2026' } })];
    expect(ids(rules, S('x', 'INV-2026-11'))).toBe('w');
    expect(ids(rules, S('x', 'INV-2025-11'))).toBeNull();
  });

  it('a reference pattern runs on the normalised reference', () => {
    const rules = [R('p', { text: '', reference: { mode: 'pattern', text: '^trx-\\d{3}$' } })];
    expect(ids(rules, S('x', 'TRX-123'))).toBe('p');
    expect(ids(rules, S('x', 'TRX-12'))).toBeNull();
    expect(ids(rules, S('x', 'TRX-٥٦٧'))).toBe('p');                      // Arabic digits are digits
  });

  it('a description pattern AND a reference pattern', () => {
    const rules = [R('pp', { text: 'pos\\s*settle', mode: 'pattern', reference: { mode: 'pattern', text: '^trx' } })];
    expect(ids(rules, S('Daily POS settlement', 'TRX-1'))).toBe('pp');
    expect(ids(rules, S('Daily POS settlement', 'INV-1'))).toBeNull();
    expect(ids(rules, S('atm', 'TRX-1'))).toBeNull();
  });

  it('the scope still applies: side and amount range', () => {
    const rules = [R('s', { text: '', reference: { mode: 'contains', text: 'trx' }, side: 'statement-credit', minMinor: 500, maxMinor: 2000 })];
    expect(ids(rules, S('x', 'trx', 1000, 'credit'))).toBe('s');
    expect(ids(rules, S('x', 'trx', 1000, 'debit'))).toBeNull();
    expect(ids(rules, S('x', 'trx', 3000, 'credit'))).toBeNull();
    expect(ids(rules, S('x', 'trx', 1000, null))).toBeNull();
  });

  it('a rule with neither condition never matches (and is reported invalid)', () => {
    const none = [R('n', { text: '' })];
    expect(ids(none, S('x', 'y'))).toBeNull();
    expect(matchLines(none, [S('x', 'y')]).invalid).toEqual([{ index: 0, id: 'n' }]);
  });

  it('a reference pattern that is not acceptable makes the rule invalid, never matching', () => {
    const bad = [R('bad', { text: 'pos', reference: { mode: 'pattern', text: '(a+)+b' } })];
    expect(ids(bad, S('pos', 'aaab'))).toBeNull();
    expect(matchLines(bad, [S('pos', 'aaab')]).invalid.map(i => i.id)).toEqual(['bad']);
  });

  it('first enabled match wins, with reference rules in the order; disabled ones are skipped', () => {
    const rules = [
      mkRule({ id: 'off', enabled: false, match: { text: '', reference: { mode: 'contains', text: 'trx' } } }),
      R('ref', { text: '', reference: { mode: 'contains', text: 'trx' } }),
      R('desc', { text: 'pos' }),
    ];
    expect(ids(rules, S('pos sale', 'TRX-1'))).toBe('ref');
    const res = matchLines(rules, [S('pos sale', 'TRX-1'), S('pos sale', '')]);
    expect(res.perLine[0]).toMatchObject({ index: 1, alsoLater: 1 });
    expect(res.perLine[1]).toMatchObject({ index: 2, alsoLater: 0 });
    expect(res.firstCounts).toEqual([0, 1, 1]);
    expect(res.anyCounts).toEqual([0, 1, 2]);
  });

  it('amounts are integers: 0.1 + 0.2 as 300 minor units is inside a 300 range', () => {
    const rules = [R('m', { text: '', reference: { mode: 'contains', text: 'trx' }, minMinor: 300, maxMinor: 300 })];
    expect(ids(rules, S('x', 'trx', Math.round((0.1 + 0.2) * 1000), 'debit'))).toBe('m');
  });
});
