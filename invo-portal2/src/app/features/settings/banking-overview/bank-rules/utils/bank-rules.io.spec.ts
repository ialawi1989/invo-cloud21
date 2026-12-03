import { describe, it, expect, beforeEach } from 'vitest';

import { EXPORT_FORMAT, applyImport, exportRules, parseImport } from './bank-rules.io';
import { LIMITS } from '../models/bank-rules.types';
import { NOW, mkRule, rawRule, resetIds, testId } from './bank-rules.test-utils';

const ctx = (dp = 3) => ({ dp, now: NOW, newId: testId });
const file = (rules: unknown[], over: Record<string, unknown> = {}) => JSON.stringify({ format: EXPORT_FORMAT, v: 1, dp: 3, rules, ...over });

beforeEach(() => resetIds());

describe('export', () => {
  it('writes the format, version, decimals, time and the rules with their ids and names', () => {
    const rules = [mkRule({ id: 'a', name: 'Alpha' }), mkRule({ id: 'b', name: 'Beta', match: { text: 'beta' } })];
    const parsed = JSON.parse(exportRules({ dp: 3, rules }, NOW));
    expect(parsed).toMatchObject({ format: EXPORT_FORMAT, v: 2, dp: 3, exportedAt: NOW });
    expect(parsed.rules.map((r: { id: string; name: string }) => [r.id, r.name])).toEqual([['a', 'Alpha'], ['b', 'Beta']]);
    expect(parsed.rules[0].action.offsetAccount).toEqual({ id: 'acc-1', name: 'Bank charges', code: '5100' });
  });

  it('round trip: what is exported imports back unchanged, except that ids and times are new', () => {
    const rules = [
      mkRule({ id: 'a', name: 'Alpha', match: { text: 'pos fee', side: 'statement-debit', minMinor: 100, maxMinor: 900 }, action: { description: 'Card fee', vatTaxId: 'tax-9' } }),
      mkRule({ id: 'b', name: 'Beta', enabled: false, match: { mode: 'pattern', text: 'stc\\s*pay' }, action: { type: 'journal' } }),
    ];
    const res = parseImport(exportRules({ dp: 3, rules }, NOW), ctx());
    expect(res.fileError).toBeNull();
    expect(res.rejected).toEqual([]);
    expect(res.accepted.map(r => ({ ...r, id: '', createdAt: '', updatedAt: '' }))).toEqual(rules.map(r => ({ ...r, id: '', createdAt: '', updatedAt: '' })));
    expect(res.accepted.map(r => r.id)).not.toContain('a');
  });
});

describe('the file as a whole', () => {
  it('refuses a file over 256 KB before parsing, counted in BYTES', () => {
    expect(LIMITS.IMPORT_BYTES).toBe(262144);
    const pad = (bytes: number) => file([rawRule()]) + ' '.repeat(bytes - file([rawRule()]).length);
    expect(parseImport(pad(262144), ctx()).fileError).toBeNull();
    expect(parseImport(pad(262145), ctx()).fileError).toBe('TOO_LARGE');
    const arabic = 'ع'.repeat(140_000);                                                // 140,000 characters but 280,000 bytes
    expect(arabic.length).toBeLessThan(LIMITS.IMPORT_BYTES);
    expect(parseImport(arabic, ctx()).fileError).toBe('TOO_LARGE');
  });

  it('refuses what is not JSON', () => {
    for (const t of ['', '{nope', 'rules', '[1,', '{"a":']) expect(parseImport(t, ctx()).fileError).toBe('NOT_JSON');
  });

  it('refuses JSON that is not a rules file', () => {
    for (const t of ['[]', '5', 'null', '"x"', '{}', JSON.stringify({ format: 'other', v: 1, dp: 3, rules: [] }), JSON.stringify({ format: EXPORT_FORMAT, dp: 3, rules: [] }),
      JSON.stringify({ format: EXPORT_FORMAT, v: 1, dp: 3 }), JSON.stringify({ format: EXPORT_FORMAT, v: 1, dp: 3, rules: {} }),
      JSON.stringify({ format: EXPORT_FORMAT, v: 1, dp: 'x', rules: [] }), JSON.stringify({ format: EXPORT_FORMAT, v: 1, dp: 9, rules: [] }),
      JSON.stringify({ format: EXPORT_FORMAT, v: 1, dp: 1.5, rules: [] })]) {
      expect(parseImport(t, ctx()).fileError).toBe('NOT_RULES');
    }
  });

  it('refuses a version it does not know', () => {
    expect(parseImport(file([], { v: 3 }), ctx()).fileError).toBe('UNSUPPORTED_VERSION');
  });

  it('100 rules are accepted, 101 refuse the whole file', () => {
    const list = (n: number) => Array.from({ length: n }, (_, i) => rawRule({ match: { text: `t${i}` } }));
    expect(parseImport(file(list(100)), ctx())).toMatchObject({ fileError: null });
    expect(parseImport(file(list(100)), ctx()).accepted).toHaveLength(100);
    const over = parseImport(file(list(101)), ctx());
    expect(over.fileError).toBe('TOO_MANY');
    expect(over.accepted).toEqual([]);
  });

  it('very deep nesting does not throw', () => {
    expect(() => parseImport('['.repeat(100_000), ctx())).not.toThrow();
    expect(() => parseImport(`{"format":"${EXPORT_FORMAT}","v":1,"dp":3,"rules":${'['.repeat(50_000)}${']'.repeat(50_000)}}`, ctx())).not.toThrow();
  });
});

describe('hostile content', () => {
  it('__proto__, constructor and prototype keys are ignored at every level and nothing is polluted', () => {
    const text = `{
      "format": "${EXPORT_FORMAT}", "v": 1, "dp": 3, "__proto__": {"polluted": 1}, "constructor": {"polluted": 1},
      "rules": [{
        "name": "x", "__proto__": {"polluted": 1}, "constructor": {"prototype": {"polluted": 1}}, "prototype": {"polluted": 1},
        "match": {"mode": "contains", "text": "pos", "__proto__": {"polluted": 1}},
        "action": {"type": "expense", "__proto__": {"polluted": 1}, "offsetAccount": {"id": "a1", "name": "n", "__proto__": {"polluted": 1}}}
      }]
    }`;
    const res = parseImport(text, ctx());
    expect(res.fileError).toBeNull();
    expect(res.accepted).toHaveLength(1);
    const rule = res.accepted[0];
    expect(Object.keys(rule).sort()).toEqual(['action', 'createdAt', 'enabled', 'id', 'match', 'name', 'updatedAt']);
    expect(Object.getPrototypeOf(rule)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(rule.match)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect((rule as unknown as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(Object.keys(rule.match).sort()).toEqual(['maxMinor', 'minMinor', 'mode', 'side', 'text']);
  });

  it('unknown keys are not copied', () => {
    const r = { ...rawRule(), evil: 'x', match: { ...(rawRule()['match'] as object), extra: 1 } };
    const rule = parseImport(file([r]), ctx()).accepted[0];
    expect(Object.keys(rule)).not.toContain('evil');
    expect(Object.keys(rule.match)).not.toContain('extra');
  });

  it('ids are always generated, never taken from the file (even a clashing or hostile one)', () => {
    const rules = [{ ...rawRule({ match: { text: 'a' } }), id: 'evil' }, { ...rawRule({ match: { text: 'b' } }), id: 'evil' }, { ...rawRule({ match: { text: 'c' } }), id: '__proto__' }];
    const res = parseImport(file(rules), ctx());
    expect(res.accepted.map(r => r.id)).toEqual(['gen-1', 'gen-2', 'gen-3']);
  });

  it('timestamps in the file are ignored', () => {
    const r = { ...rawRule(), createdAt: '1999-01-01T00:00:00.000Z', updatedAt: '1999-01-01T00:00:00.000Z' };
    expect(parseImport(file([r]), ctx()).accepted[0]).toMatchObject({ createdAt: NOW, updatedAt: NOW });
  });

  it('bidi and zero-width characters are stripped from names, descriptions and account names', () => {
    const r = rawRule({ name: 'Fee\u202E', action: { description: 'x\u200By' } });
    ((r['action'] as { offsetAccount: { name: string } }).offsetAccount).name = 'Ban\u2066k';
    const rule = parseImport(file([r]), ctx()).accepted[0];
    expect([rule.name, rule.action.description, rule.action.offsetAccount.name]).toEqual(['Fee', 'xy', 'Bank']);
  });

  it('wrong types, bad enums, unsafe patterns and VAT on a journal reject THAT rule only, and say why', () => {
    const rules = [
      rawRule({ name: 'ok 1', match: { text: 'one' } }),
      { ...rawRule(), name: 5 },
      { ...rawRule(), match: 'pos' },
      { ...rawRule(), enabled: 'yes' },
      rawRule({ match: { mode: 'pattern', text: '(a+)+b' } }),
      rawRule({ match: { mode: 'pattern', text: '.*.*.*x' } }),
      rawRule({ action: { type: 'journal', vatTaxId: 'tax-1' } }),
      rawRule({ match: { text: 'x', side: 'money-in' as never } }),
      rawRule({ match: { text: 'x', minMinor: 9, maxMinor: 1 } }),
      'not an object',
      null,
      rawRule({ name: 'ok 2', match: { text: 'two' } }),
    ];
    const res = parseImport(file(rules), ctx());
    expect(res.fileError).toBeNull();
    expect(res.accepted.map(r => r.name)).toEqual(['ok 1', 'ok 2']);
    expect(res.rejected.map(r => r.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const codes = res.rejected.map(r => r.issues[0].code);
    expect(codes).toEqual(['NAME_EMPTY', 'MATCH_MISSING', 'ENABLED_INVALID', 'PATTERN_UNSAFE', 'PATTERN_TOO_MANY_QUANTIFIERS', 'VAT_ON_JOURNAL', 'SIDE_INVALID', 'RANGE_REVERSED', 'NOT_OBJECT', 'NOT_OBJECT']);
  });

  it('a rule with one bad field is not imported at all (never half-imported)', () => {
    const r = rawRule({ name: 'half' });
    (r['action'] as Record<string, unknown>)['description'] = 'd'.repeat(201);
    const res = parseImport(file([r]), ctx());
    expect(res.accepted).toEqual([]);
    expect(res.rejected).toHaveLength(1);
  });
});

describe('decimals in the file', () => {
  it('a file with fewer decimals is rescaled exactly', () => {
    const r = rawRule({ match: { text: 'x', minMinor: 1005, maxMinor: 2000 } });
    const res = parseImport(file([r], { dp: 2 }), ctx(3));
    expect(res.rescaled).toBe(true);
    expect(res.accepted[0].match).toMatchObject({ minMinor: 10050, maxMinor: 20000 });
  });

  it('a file with more decimals is rounded half up', () => {
    const r = rawRule({ match: { text: 'x', minMinor: 1005, maxMinor: 1004 } });
    r['match'] = { ...(r['match'] as object), maxMinor: 5000 };
    const res = parseImport(file([r], { dp: 3 }), ctx(2));
    expect(res.accepted[0].match).toMatchObject({ minMinor: 101, maxMinor: 500 });
  });

  it('the same decimals: nothing is rescaled', () => {
    const res = parseImport(file([rawRule({ match: { text: 'x', minMinor: 1005 } })]), ctx(3));
    expect(res.rescaled).toBe(false);
    expect(res.accepted[0].match.minMinor).toBe(1005);
  });
});

describe('merge and replace', () => {
  const existing = [mkRule({ id: 'e1', name: 'E1', match: { text: 'e1' } }), mkRule({ id: 'e2', name: 'E2', match: { text: 'e2' } })];
  const incoming = [mkRule({ id: 'n1', name: 'N1', match: { text: 'n1' } }), mkRule({ id: 'n2', name: 'N2', match: { text: 'n2' } })];

  it('merge (the default) keeps the existing rules first and appends the imported ones', () => {
    const res = applyImport(existing, incoming);
    expect(res.rules.map(r => r.name)).toEqual(['E1', 'E2', 'N1', 'N2']);
    expect(res.overflow).toBe(0);
    expect(applyImport(existing, incoming, 'merge').rules.map(r => r.name)).toEqual(['E1', 'E2', 'N1', 'N2']);
  });

  it('replace keeps only the imported ones, in their order', () => {
    const res = applyImport(existing, incoming, 'replace');
    expect(res.rules.map(r => r.name)).toEqual(['N1', 'N2']);
  });

  it('the cap applies after the merge: the existing rules stay, the overflow is counted', () => {
    const many = Array.from({ length: 99 }, (_, i) => mkRule({ id: `x${i}`, name: `X${i}`, match: { text: `x${i}` } }));
    const res = applyImport(many, [...incoming, mkRule({ id: 'n3', name: 'N3', match: { text: 'n3' } })]);
    expect(res.rules).toHaveLength(100);
    expect(res.rules[99].name).toBe('N1');
    expect(res.overflow).toBe(2);
    const full = Array.from({ length: 100 }, (_, i) => mkRule({ id: `x${i}`, match: { text: `x${i}` } }));
    expect(applyImport(full, incoming).rules).toHaveLength(100);
    expect(applyImport(full, incoming).overflow).toBe(2);
  });

  it('replace is capped too', () => {
    const big = Array.from({ length: 101 }, (_, i) => mkRule({ id: `x${i}`, match: { text: `x${i}` } }));
    const res = applyImport([], big, 'replace');
    expect(res.rules).toHaveLength(100);
    expect(res.overflow).toBe(1);
  });

  it('duplicates of an earlier rule are reported (a warning, the rule is kept)', () => {
    const res = applyImport(existing, [mkRule({ id: 'n1', name: 'again', match: { text: 'E1' } })]);
    expect(res.rules).toHaveLength(3);
    expect(res.duplicates).toEqual([{ index: 2, duplicateOf: 0 }]);
  });
});
