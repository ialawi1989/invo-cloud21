import { describe, it, expect } from 'vitest';

import { LIMITS } from '../models/bank-rules.types';
import { checkRulePattern, conditionKey, countUnbounded, duplicateWarnings, own, sanitiseRule } from './bank-rules.validate';
import { NOW, mkRule, rawRule, resetIds, testId } from './bank-rules.test-utils';

const ctx = (mode: 'new' | 'import' | 'storage' = 'new') => ({ mode, now: NOW, newId: testId });
const codes = (res: ReturnType<typeof sanitiseRule>) => res.issues.filter(i => i.severity === 'error').map(i => i.code);
const withMatch = (m: Record<string, unknown>) => { const r = rawRule(); (r['match'] as Record<string, unknown>) = { ...(r['match'] as object), ...m }; return r; };
const withAction = (a: Record<string, unknown>) => { const r = rawRule(); (r['action'] as Record<string, unknown>) = { ...(r['action'] as object), ...a }; return r; };
const withOffset = (o: Record<string, unknown>) => { const r = rawRule(); const act = r['action'] as { offsetAccount: object }; act.offsetAccount = { ...act.offsetAccount, ...o }; return r; };

describe('a valid rule', () => {
  it('is accepted and rebuilt', () => {
    resetIds();
    const res = sanitiseRule(rawRule({ name: 'Card fees', match: { text: 'pos fee', minMinor: 100, maxMinor: 500, side: 'statement-debit' }, action: { description: 'Card fee', vatTaxId: 'tax-1' } }), ctx());
    expect(res.issues).toEqual([]);
    expect(res.rule).toMatchObject({
      name: 'Card fees', enabled: true,
      match: { mode: 'contains', text: 'pos fee', side: 'statement-debit', minMinor: 100, maxMinor: 500 },
      action: { type: 'expense', description: 'Card fee', vatTaxId: 'tax-1', offsetAccount: { id: 'acc-1', name: 'Bank charges', code: '5100' } },
      createdAt: NOW, updatedAt: NOW,
    });
  });

  it('defaults: enabled true, side any, no range, no description, no VAT', () => {
    const raw = rawRule();
    delete (raw['match'] as Record<string, unknown>)['side'];
    delete raw['enabled'];
    const r = sanitiseRule(raw, ctx()).rule!;
    expect(r.enabled).toBe(true);
    expect(r.match.side).toBe('any');
    expect(r.match.minMinor).toBeNull();
    expect(r.action.description).toBeNull();
    expect(r.action.vatTaxId).toBeNull();
  });
});

describe('limits: at the boundary and one over', () => {
  it('name 80 ok, 81 refused, empty refused', () => {
    expect(codes(sanitiseRule(rawRule({ name: 'n'.repeat(80) }), ctx()))).toEqual([]);
    expect(codes(sanitiseRule(rawRule({ name: 'n'.repeat(81) }), ctx()))).toEqual(['NAME_TOO_LONG']);
    expect(codes(sanitiseRule(rawRule({ name: '   ' }), ctx()))).toEqual(['NAME_EMPTY']);
  });

  it('contains text 200 ok, 201 refused, empty or invisible-only refused', () => {
    expect(codes(sanitiseRule(withMatch({ text: 'a'.repeat(200) }), ctx()))).toEqual([]);
    expect(codes(sanitiseRule(withMatch({ text: 'a'.repeat(201) }), ctx()))).toEqual(['TEXT_TOO_LONG']);
    expect(codes(sanitiseRule(withMatch({ text: '' }), ctx()))).toEqual(['TEXT_EMPTY']);
    expect(codes(sanitiseRule(withMatch({ text: '\u200B َ' }), ctx()))).toEqual(['TEXT_EMPTY']);
  });

  it('pattern 200 ok, 201 refused', () => {
    expect(codes(sanitiseRule(withMatch({ mode: 'pattern', text: 'a'.repeat(200) }), ctx()))).toEqual([]);
    expect(codes(sanitiseRule(withMatch({ mode: 'pattern', text: 'a'.repeat(201) }), ctx()))).toEqual(['PATTERN_TOO_LONG']);
  });

  it('description 200 ok, 201 refused; an empty one becomes null', () => {
    expect(codes(sanitiseRule(withAction({ description: 'd'.repeat(200) }), ctx()))).toEqual([]);
    expect(codes(sanitiseRule(withAction({ description: 'd'.repeat(201) }), ctx()))).toEqual(['DESCRIPTION_TOO_LONG']);
    expect(sanitiseRule(withAction({ description: '  ' }), ctx()).rule!.action.description).toBeNull();
    expect(codes(sanitiseRule(withAction({ description: 5 }), ctx()))).toEqual(['DESCRIPTION_INVALID']);
  });

  it('offset account: id 64 ok / 65 refused, name 120 / 121, code 40 / 41', () => {
    expect(codes(sanitiseRule(withOffset({ id: 'a'.repeat(64) }), ctx()))).toEqual([]);
    expect(codes(sanitiseRule(withOffset({ id: 'a'.repeat(65) }), ctx()))).toEqual(['OFFSET_ID_INVALID']);
    expect(codes(sanitiseRule(withOffset({ id: 'bad id!' }), ctx()))).toEqual(['OFFSET_ID_INVALID']);
    expect(codes(sanitiseRule(withOffset({ name: 'n'.repeat(120) }), ctx()))).toEqual([]);
    expect(codes(sanitiseRule(withOffset({ name: 'n'.repeat(121) }), ctx()))).toEqual(['OFFSET_NAME_INVALID']);
    expect(codes(sanitiseRule(withOffset({ code: 'c'.repeat(40) }), ctx()))).toEqual([]);
    expect(codes(sanitiseRule(withOffset({ code: 'c'.repeat(41) }), ctx()))).toEqual(['OFFSET_CODE_INVALID']);
  });

  it('the offset account is required, with an id and a name', () => {
    const r = rawRule();
    delete (r['action'] as Record<string, unknown>)['offsetAccount'];
    expect(codes(sanitiseRule(r, ctx()))).toEqual(['OFFSET_MISSING']);
    expect(codes(sanitiseRule(withOffset({ name: '' }), ctx()))).toEqual(['OFFSET_NAME_INVALID']);
  });

  it('amount range: integers from 0 up to the safe limit; reversed is refused; equal ends are fine', () => {
    expect(codes(sanitiseRule(withMatch({ minMinor: 0, maxMinor: 0 }), ctx()))).toEqual([]);
    expect(codes(sanitiseRule(withMatch({ minMinor: 5, maxMinor: 5 }), ctx()))).toEqual([]);
    expect(codes(sanitiseRule(withMatch({ minMinor: 6, maxMinor: 5 }), ctx()))).toEqual(['RANGE_REVERSED']);
    expect(codes(sanitiseRule(withMatch({ minMinor: -1 }), ctx()))).toEqual(['MIN_INVALID']);
    expect(codes(sanitiseRule(withMatch({ maxMinor: 1.5 }), ctx()))).toEqual(['MAX_INVALID']);
    expect(codes(sanitiseRule(withMatch({ maxMinor: '5' }), ctx()))).toEqual(['MAX_INVALID']);
    expect(codes(sanitiseRule(withMatch({ minMinor: LIMITS.MAX_MINOR }), ctx()))).toEqual([]);
    expect(codes(sanitiseRule(withMatch({ minMinor: LIMITS.MAX_MINOR + 1 }), ctx()))).toEqual(['MIN_INVALID']);
    expect(codes(sanitiseRule(withMatch({ minMinor: Number.NaN }), ctx()))).toEqual(['MIN_INVALID']);
    expect(codes(sanitiseRule(withMatch({ minMinor: Infinity }), ctx()))).toEqual(['MIN_INVALID']);
  });
});

describe('enums and types', () => {
  it('mode, side, entry type', () => {
    expect(codes(sanitiseRule(withMatch({ mode: 'regex' }), ctx()))).toContain('MODE_INVALID');
    expect(codes(sanitiseRule(withMatch({ side: 'money-in' }), ctx()))).toEqual(['SIDE_INVALID']);
    expect(codes(sanitiseRule(withAction({ type: 'transfer' }), ctx()))).toEqual(['TYPE_INVALID']);
    for (const side of ['any', 'statement-debit', 'statement-credit']) expect(codes(sanitiseRule(withMatch({ side }), ctx()))).toEqual([]);
  });

  it('enabled must be a boolean', () => {
    const r = rawRule();
    r['enabled'] = 'yes';
    expect(codes(sanitiseRule(r, ctx()))).toEqual(['ENABLED_INVALID']);
  });

  it('match and action must be objects', () => {
    expect(codes(sanitiseRule({ name: 'x', match: 'pos', action: {} }, ctx()))).toContain('MATCH_MISSING');
    expect(codes(sanitiseRule({ name: 'x', match: rawRule()['match'], action: [] }, ctx()))).toEqual(['ACTION_MISSING']);
  });

  it('not an object at all', () => {
    for (const v of [null, undefined, 5, 'x', [], true]) expect(codes(sanitiseRule(v, ctx()))).toEqual(['NOT_OBJECT']);
  });
});

describe('VAT', () => {
  it('is allowed for an expense and refused for a journal', () => {
    expect(codes(sanitiseRule(withAction({ type: 'expense', vatTaxId: 'tax-1' }), ctx()))).toEqual([]);
    expect(codes(sanitiseRule(withAction({ type: 'journal', vatTaxId: 'tax-1' }), ctx()))).toEqual(['VAT_ON_JOURNAL']);
    expect(codes(sanitiseRule(withAction({ type: 'journal', vatTaxId: null }), ctx()))).toEqual([]);
  });

  it('must be a plain id', () => {
    expect(codes(sanitiseRule(withAction({ vatTaxId: 'a b' }), ctx()))).toEqual(['VAT_INVALID']);
    expect(codes(sanitiseRule(withAction({ vatTaxId: 5 }), ctx()))).toEqual(['VAT_INVALID']);
  });
});

describe('patterns', () => {
  const pat = (text: string) => codes(sanitiseRule(withMatch({ mode: 'pattern', text }), ctx()));

  it('Phase R refusals still apply (empty, invalid, nested repeat, alternation repeat, back-reference, matches empty)', () => {
    expect(pat('')).toEqual(['PATTERN_EMPTY']);
    expect(pat('(')).toEqual(['PATTERN_INVALID']);
    expect(pat('(a+)+b')).toEqual(['PATTERN_UNSAFE']);
    expect(pat('(a|aa)+b')).toEqual(['PATTERN_UNSAFE']);
    expect(pat('(a)\\1')).toEqual(['PATTERN_UNSAFE']);
    expect(pat('a*')).toEqual(['PATTERN_MATCHES_EMPTY']);
  });

  it('at most 2 unbounded quantifiers: 2 accepted, 3 refused', () => {
    expect(pat('.*.*x')).toEqual([]);
    expect(pat('a+b+')).toEqual([]);
    expect(pat('.*.*.*x')).toEqual(['PATTERN_TOO_MANY_QUANTIFIERS']);
    expect(pat('a*a*a*a*b')).toEqual(['PATTERN_TOO_MANY_QUANTIFIERS']);
    expect(pat('a{2,}b{3,}c+')).toEqual(['PATTERN_TOO_MANY_QUANTIFIERS']);
    expect(checkRulePattern('.*.*.*x')).toBe('PATTERN_TOO_MANY_QUANTIFIERS');
    expect(checkRulePattern('.*.*x')).toBeNull();
  });

  it('countUnbounded: escapes, classes and bounded quantifiers are not counted', () => {
    expect(countUnbounded('a*b+c{2,}')).toBe(3);
    expect(countUnbounded('a{2,5}b{3}c?')).toBe(0);
    expect(countUnbounded('\\*\\+x')).toBe(0);
    expect(countUnbounded('[*+]x')).toBe(0);
    expect(countUnbounded('[\\]*]+')).toBe(1);
    expect(countUnbounded('a*?b+?')).toBe(2);
    expect(countUnbounded('')).toBe(0);
  });

  it('invisible characters are removed from a pattern, spaces are kept', () => {
    const rule = sanitiseRule(withMatch({ mode: 'pos', text: 'x' }), ctx());
    expect(rule.rule).toBeNull();
    const ok = sanitiseRule(withMatch({ mode: 'pattern', text: 'a\u200Bb  c\u202E' }), ctx()).rule!;
    expect(ok.match.text).toBe('ab  c');
  });
});

describe('what comes out is a fresh object with known keys only', () => {
  it('unknown keys are dropped at every level, including __proto__, constructor and prototype', () => {
    const hostile = JSON.parse(`{
      "name": "x", "__proto__": {"polluted": true}, "constructor": {"x": 1}, "prototype": {"y": 1}, "evil": 1,
      "match": {"mode": "contains", "text": "pos", "__proto__": {"polluted": true}, "constructor": "c", "extra": 1},
      "action": {"type": "expense", "extra": 1, "__proto__": {"polluted": true},
                 "offsetAccount": {"id": "a1", "name": "n", "__proto__": {"polluted": true}, "extra": 1}}
    }`);
    const rule = sanitiseRule(hostile, ctx('import')).rule!;
    expect(Object.keys(rule).sort()).toEqual(['action', 'createdAt', 'enabled', 'id', 'match', 'name', 'updatedAt']);
    expect(Object.keys(rule.match).sort()).toEqual(['maxMinor', 'minMinor', 'mode', 'side', 'text']);
    expect(Object.keys(rule.action).sort()).toEqual(['description', 'offsetAccount', 'type', 'vatTaxId']);
    expect(Object.keys(rule.action.offsetAccount).sort()).toEqual(['id', 'name']);
    expect(Object.getPrototypeOf(rule)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(rule, '__proto__')).toBe(false);
  });

  it('own() never reads an inherited property', () => {
    expect(own({}, 'constructor')).toBeUndefined();
    expect(own({}, 'toString')).toBeUndefined();
    expect(own({ a: 1 }, 'a')).toBe(1);
    expect(own(null, 'a')).toBeUndefined();
    expect(own('str', 'length')).toBeUndefined();
  });

  it('bidi and zero-width characters are stripped from names, descriptions and account names', () => {
    const r = rawRule({ name: 'Fee\u202Ex', action: { description: 'a\u200Bb' } });
    ((r['action'] as { offsetAccount: { name: string } }).offsetAccount).name = 'Bank\u2066 fees';
    const rule = sanitiseRule(r, ctx()).rule!;
    expect(rule.name).toBe('Feex');
    expect(rule.action.description).toBe('ab');
    expect(rule.action.offsetAccount.name).toBe('Bank fees');
  });
});

describe('ids and timestamps', () => {
  it('new and import: a fresh id and fresh timestamps, whatever the input says', () => {
    resetIds();
    const raw = { ...rawRule(), id: 'evil-id', createdAt: '2000-01-01T00:00:00.000Z', updatedAt: '2000-01-01T00:00:00.000Z' };
    for (const mode of ['new', 'import'] as const) {
      const rule = sanitiseRule(raw, ctx(mode)).rule!;
      expect(rule.id).toMatch(/^gen-/);
      expect(rule.createdAt).toBe(NOW);
      expect(rule.updatedAt).toBe(NOW);
    }
  });

  it('storage: a well formed id and timestamps are kept; a repeated or malformed id is replaced', () => {
    resetIds();
    const raw = { ...rawRule(), id: 'keep-1', createdAt: '2025-05-05T00:00:00.000Z', updatedAt: '2025-06-06T00:00:00.000Z' };
    const kept = sanitiseRule(raw, ctx('storage')).rule!;
    expect(kept).toMatchObject({ id: 'keep-1', createdAt: '2025-05-05T00:00:00.000Z', updatedAt: '2025-06-06T00:00:00.000Z' });
    expect(sanitiseRule(raw, { ...ctx('storage'), usedIds: new Set(['keep-1']) }).rule!.id).toMatch(/^gen-/);
    expect(sanitiseRule({ ...raw, id: 'bad id' }, ctx('storage')).rule!.id).toMatch(/^gen-/);
    expect(sanitiseRule({ ...raw, createdAt: 'not a date' }, ctx('storage')).rule!.createdAt).toBe(NOW);
  });
});

describe('duplicates are a warning, never a block', () => {
  it('the same condition and scope as an earlier rule is reported', () => {
    const a = mkRule({ id: 'a', match: { text: 'POS Fee' } });
    const b = mkRule({ id: 'b', match: { text: 'pos  fee' } });                      // the same after normalising
    const c = mkRule({ id: 'c', match: { text: 'pos fee', side: 'statement-debit' } });  // another scope: not a duplicate
    const w = duplicateWarnings([a, b, c]);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ index: 1, duplicateOf: 0, issue: { code: 'DUPLICATE', severity: 'warning' } });
  });

  it('the range and the mode are part of the scope', () => {
    const base = mkRule({ id: 'a', match: { text: 'x', minMinor: 1 } });
    expect(duplicateWarnings([base, mkRule({ id: 'b', match: { text: 'x', minMinor: 2 } })])).toEqual([]);
    expect(duplicateWarnings([base, mkRule({ id: 'b', match: { text: 'x', minMinor: 1, mode: 'pattern' } })])).toEqual([]);
    expect(conditionKey(base)).toBe(conditionKey(mkRule({ id: 'z', match: { text: 'X', minMinor: 1 } })));
  });
});

