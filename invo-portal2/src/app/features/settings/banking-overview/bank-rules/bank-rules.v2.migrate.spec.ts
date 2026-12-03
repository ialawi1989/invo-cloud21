import { describe, it, expect, vi, beforeEach } from 'vitest';

import { EXPORT_FORMAT, applyImport, exportRules, parseImport } from './utils/bank-rules.io';
import { findRule } from './utils/bank-rules.match';
import { upgradeRuleV1 } from './utils/bank-rules.migrate';
import { BankRulesStore, RulesScope } from './utils/bank-rules.store';
import { sanitiseRule } from './utils/bank-rules.validate';
import { MemoryStorage, NOW, mkRule, rawRule, resetIds, testId } from './utils/bank-rules.test-utils';

const KEY1 = 'invo:bank-rules:v1:co-1:emp-1:acc-1';
const KEY2 = 'invo:bank-rules:v2:co-1:emp-1:acc-1';

const rig = () => {
  const storage = new MemoryStorage();
  const scope: RulesScope = { companyId: 'co-1', employeeId: 'emp-1', accountId: 'acc-1' };
  const make = () => new BankRulesStore({ scope: () => scope, dp: () => 3, storage: () => storage, now: () => new Date(NOW), newId: testId });
  return { storage, make };
};
const v1 = (rules: unknown[], over: Record<string, unknown> = {}) => ({ v: 1, rev: 4, dp: 3, rules, ...over });
/** A v1 rule as v1 stored it: the full rule with id and times. */
const stored1 = (over: Parameters<typeof mkRule>[0] = {}) => JSON.parse(JSON.stringify(mkRule(over)));
const put = (s: MemoryStorage, key: string, env: unknown) => s.setItem(key, JSON.stringify(env));

beforeEach(() => resetIds());

describe('upgradeRuleV1', () => {
  it('keeps every field and adds no reference', () => {
    const rule = stored1({ id: 'keep', name: 'Card fees', enabled: false, match: { text: 'pos fee', side: 'statement-debit', minMinor: 100, maxMinor: 900 }, action: { description: 'Fee', vatTaxId: 'tax-1' } });
    const up = upgradeRuleV1(rule) as Record<string, unknown>;
    expect(up).toEqual(rule);
    expect((up['match'] as Record<string, unknown>)['reference']).toBeUndefined();
  });

  it('a contains text becomes ONE word: a pipe or a backslash in it stays literal', () => {
    expect((upgradeRuleV1(stored1({ match: { text: 'a|b' } })) as { match: { text: string } }).match.text).toBe('a\\|b');
    expect((upgradeRuleV1(stored1({ match: { text: 'C:\\dir' } })) as { match: { text: string } }).match.text).toBe('C:\\\\dir');
    expect((upgradeRuleV1(stored1({ match: { text: 'plain' } })) as { match: { text: string } }).match.text).toBe('plain');
  });

  it('a pattern text is untouched (| is alternation there)', () => {
    expect((upgradeRuleV1(stored1({ match: { mode: 'pattern', text: 'zain|mobily' } })) as { match: { text: string } }).match.text).toBe('zain|mobily');
  });

  it('a reference found in v1 data is dropped (v1 had none)', () => {
    const hostile = stored1();
    hostile.match.reference = { mode: 'contains', text: 'sneaky' };
    expect((upgradeRuleV1(hostile) as { match: Record<string, unknown> }).match['reference']).toBeUndefined();
  });

  it('does not change its input, and gives the same answer every time', () => {
    const rule = stored1({ match: { text: 'a|b' } });
    const copy = JSON.parse(JSON.stringify(rule));
    const first = upgradeRuleV1(rule);
    expect(rule).toEqual(copy);
    expect(upgradeRuleV1(rule)).toEqual(first);
  });

  it('what is not a rule is returned as it is, for the validator to refuse', () => {
    for (const v of [null, undefined, 5, 'x', [], { match: 5 }, { name: 'no match key' }]) expect(upgradeRuleV1(v)).toEqual(v);
  });

  it('a v1 rule behaves exactly the same after the upgrade (a text with a pipe still looks for that pipe)', () => {
    const rule = stored1({ id: 'p', match: { text: 'a|b' } });
    const up = sanitiseRule(upgradeRuleV1(rule), { mode: 'storage', now: NOW, newId: testId }).rule!;
    const subject = (d: string) => ({ description: d, minor: 1, side: 'debit' as const });
    expect(findRule([up], subject('x a|b y')).match?.rule.id).toBe('p');
    expect(findRule([up], subject('a b')).match).toBeNull();
    expect(findRule([up], subject('b a')).match).toBeNull();
  });
});

describe('the store reads v1 and upgrades it (nothing is written on reading)', () => {
  it('v1 rules appear as v2 rules, in order, with their ids and times; nothing is written', () => {
    const r = rig();
    put(r.storage, KEY1, v1([stored1({ id: 'a', name: 'A', match: { text: 'alpha' } }), stored1({ id: 'b', name: 'B', match: { text: 'x|y' } })]));
    const before = r.storage.getItem(KEY1);
    const store = r.make();
    expect(store.rules().map(x => [x.id, x.name, x.match.text])).toEqual([['a', 'A', 'alpha'], ['b', 'B', 'x\\|y']]);
    expect(store.rules()[0]).toMatchObject({ createdAt: NOW, updatedAt: NOW, enabled: true });
    expect(store.rev()).toBe(4);
    expect(store.migrated()).toBe(true);
    expect(r.storage.getItem(KEY1)).toBe(before);
    expect(r.storage.getItem(KEY2)).toBeNull();
  });

  it('the v1 entry is not destroyed until a v2 write succeeded; then it is replaced by v2 (rev continues)', () => {
    const r = rig();
    put(r.storage, KEY1, v1([stored1({ id: 'a', name: 'A' })]));
    const store = r.make();
    expect(store.add(rawRule({ name: 'New', match: { text: 'new' } })).ok).toBe(true);
    const env = JSON.parse(r.storage.getItem(KEY2)!);
    expect(env).toMatchObject({ v: 2, rev: 5, dp: 3 });
    expect(env.rules.map((x: { name: string }) => x.name)).toEqual(['A', 'New']);
    expect(r.storage.getItem(KEY1)).toBeNull();
    expect(store.migrated()).toBe(false);
  });

  it('a write that FAILS leaves the v1 entry exactly as it was', () => {
    const r = rig();
    put(r.storage, KEY1, v1([stored1({ id: 'a', name: 'A' })]));
    const before = r.storage.getItem(KEY1);
    const store = r.make();
    vi.spyOn(r.storage, 'setItem').mockImplementation(() => { throw new DOMException('quota', 'QuotaExceededError'); });
    expect(store.add(rawRule({ match: { text: 'other' } }))).toMatchObject({ ok: false, reason: 'NOT_SAVED', kept: true });
    expect(r.storage.getItem(KEY1)).toBe(before);
    expect(store.migrated()).toBe(true);
  });

  it('a write whose read-back differs does not remove the v1 entry', () => {
    const r = rig();
    put(r.storage, KEY1, v1([stored1({ id: 'a', name: 'A' })]));
    const store = r.make();
    const orig = r.storage.getItem.bind(r.storage);
    const origSet = r.storage.setItem.bind(r.storage);
    let written = false;
    vi.spyOn(r.storage, 'setItem').mockImplementation((k, v) => { origSet(k, v); if (k === KEY2) written = true; });
    // The browser says something else than what was just written: only after the write, so the change itself goes through.
    vi.spyOn(r.storage, 'getItem').mockImplementation(k => (k === KEY2 && written ? 'garbled' : orig(k)));
    expect(store.setEnabled('a', false).ok).toBe(true);
    expect(written).toBe(true);
    expect(orig(KEY1)).not.toBeNull();                                   // the v1 entry is kept: the v2 write could not be confirmed
  });

  it('a v2 entry wins over a v1 entry that is still there', () => {
    const r = rig();
    put(r.storage, KEY1, v1([stored1({ id: 'old', name: 'Old' })]));
    put(r.storage, KEY2, { v: 2, rev: 9, dp: 3, rules: [stored1({ id: 'new', name: 'New' })] });
    const store = r.make();
    expect(store.rules().map(x => x.name)).toEqual(['New']);
    expect(store.migrated()).toBe(false);
    expect(store.rev()).toBe(9);
  });

  it('loading again after the first write gives the same rules (idempotent)', () => {
    const r = rig();
    put(r.storage, KEY1, v1([stored1({ id: 'a', name: 'A', match: { text: 'a|b' } })]));
    const first = r.make();
    first.setEnabled('a', true);
    const second = r.make();
    expect(second.rules()).toEqual(first.rules());
    expect(second.rules()[0].match.text).toBe('a\\|b');
    second.setEnabled('a', true);
    expect(r.make().rules()[0].match.text).toBe('a\\|b');                // a second write does not escape it again
  });

  it('a corrupt v1 entry reads as no rules and is flagged, without throwing', () => {
    for (const raw of ['{not json', 'null', '[]', JSON.stringify({ rev: 1, dp: 3, rules: [] }), JSON.stringify(v1([], { rev: -1 })), JSON.stringify(v1({} as unknown as unknown[]))]) {
      const r = rig();
      r.storage.setItem(KEY1, raw);
      const store = r.make();
      expect(store.rules()).toEqual([]);
      expect(store.loadInfo().corrupt).toBe(true);
      expect(r.storage.getItem(KEY1)).toBe(raw);
    }
  });

  it('invalid v1 rules are dropped and counted, the good ones kept', () => {
    const r = rig();
    put(r.storage, KEY1, v1([stored1({ id: 'a', name: 'good' }), { name: 'bad' }, 'junk', stored1({ id: 'c', name: 'bad pattern', match: { mode: 'pattern', text: '(a+)+b' } })]));
    const store = r.make();
    expect(store.rules().map(x => x.name)).toEqual(['good']);
    expect(store.loadInfo()).toEqual({ dropped: 3, corrupt: false, unsupported: false });
  });

  it('a v1 entry that claims a newer version is not touched and not overwritten', () => {
    const r = rig();
    put(r.storage, KEY1, { v: 2, rev: 4, dp: 3, rules: [] });
    const before = r.storage.getItem(KEY1);
    const store = r.make();
    expect(store.loadInfo().unsupported).toBe(true);
    expect(store.add(rawRule())).toEqual({ ok: false, reason: 'UNSUPPORTED_VERSION' });
    expect(r.storage.getItem(KEY1)).toBe(before);
    expect(r.storage.getItem(KEY2)).toBeNull();
  });

  it('a v2 entry saved with version 1 inside is corrupt (the key says v2)', () => {
    const r = rig();
    put(r.storage, KEY2, { v: 1, rev: 1, dp: 3, rules: [] });
    expect(r.make().loadInfo().corrupt).toBe(true);
  });

  it('another tab that wrote v2 meanwhile is a conflict, not an overwrite', () => {
    const r = rig();
    put(r.storage, KEY1, v1([stored1({ id: 'a', name: 'A' })]));
    const mine = r.make();
    put(r.storage, KEY2, { v: 2, rev: 5, dp: 3, rules: [stored1({ id: 'z', name: 'Z' })] });
    expect(mine.add(rawRule({ match: { text: 'other' } }))).toEqual({ ok: false, reason: 'CONFLICT' });
    expect(mine.rules().map(x => x.name)).toEqual(['Z']);
  });

  it('rescaling still works on upgraded rules', () => {
    const r = rig();
    put(r.storage, KEY1, v1([stored1({ id: 'a', match: { text: 'x', minMinor: 1000, maxMinor: 2000 } })], { dp: 2 }));
    const store = r.make();
    expect(store.rules()[0].match).toMatchObject({ minMinor: 10000, maxMinor: 20000 });
    expect(store.rescaled()).toBe(true);
  });
});

describe('import and export: v1 and v2', () => {
  const ctx = { dp: 3, now: NOW, newId: testId };
  const file = (v: number, rules: unknown[], over: Record<string, unknown> = {}) => JSON.stringify({ format: EXPORT_FORMAT, v, dp: 3, rules, ...over });

  it('export writes v2 and carries the reference; importing it gives the same rules back', () => {
    const rules = [mkRule({ id: 'a', name: 'A', match: { text: 'card | fee', reference: { mode: 'contains', text: 'trx' } } }), mkRule({ id: 'b', name: 'B', match: { text: '', reference: { mode: 'pattern', text: '^inv\\d+' } } })];
    const text = exportRules({ dp: 3, rules }, NOW);
    expect(JSON.parse(text)).toMatchObject({ format: EXPORT_FORMAT, v: 2 });
    const back = parseImport(text, ctx);
    expect(back.fileError).toBeNull();
    expect(back.rejected).toEqual([]);
    expect(back.accepted.map(x => x.match)).toEqual(rules.map(x => x.match));
  });

  it('a v1 file is accepted and its rules are upgraded (a pipe in a text stays literal; no reference)', () => {
    const report = parseImport(file(1, [rawRule({ name: 'one', match: { text: 'a|b' } }), rawRule({ name: 'two', match: { mode: 'pattern', text: 'zain|mobily' } })]), ctx);
    expect(report.fileError).toBeNull();
    expect(report.rejected).toEqual([]);
    expect(report.accepted.map(x => x.match.text)).toEqual(['a\\|b', 'zain|mobily']);
    expect(report.accepted.every(x => x.match.reference === undefined)).toBe(true);
  });

  it('a v1 file cannot smuggle a reference in', () => {
    const rule = rawRule();
    (rule['match'] as Record<string, unknown>)['reference'] = { mode: 'contains', text: 'sneaky' };
    expect(parseImport(file(1, [rule]), ctx).accepted[0].match.reference).toBeUndefined();
    expect(parseImport(file(2, [rule]), ctx).accepted[0].match.reference).toEqual({ mode: 'contains', text: 'sneaky' });
  });

  it('a version this code does not know (0, 3, a text) is refused', () => {
    for (const v of [0, 3, 99]) expect(parseImport(file(v, []), ctx).fileError).toBe('UNSUPPORTED_VERSION');
    expect(parseImport(JSON.stringify({ format: EXPORT_FORMAT, v: '2', dp: 3, rules: [] }), ctx).fileError).toBe('NOT_RULES');
  });

  it('hostile v2 rules are rejected one by one and reported; the good ones are kept', () => {
    const bad = (m: Record<string, unknown>) => { const r = rawRule(); r['match'] = { ...(r['match'] as object), ...m }; return r; };
    const report = parseImport(file(2, [
      rawRule({ name: 'good' }),
      bad({ text: 'a | b | c | d | e | f' }),
      bad({ text: '', reference: 'str' }),
      bad({ text: '', reference: { mode: 'pattern', text: '(a+)+b' } }),
      bad({ text: '' }),
    ]), ctx);
    expect(report.accepted.map(x => x.name)).toEqual(['good']);
    expect(report.rejected.map(x => x.index)).toEqual([1, 2, 3, 4]);
    expect(report.rejected[0].issues.map(i => i.code)).toEqual(['TOO_MANY_WORDS']);
    expect(report.rejected[1].issues.map(i => i.code)).toEqual(['REFERENCE_INVALID', 'TEXT_EMPTY']);
    expect(report.rejected[2].issues.map(i => i.code)).toEqual(['PATTERN_UNSAFE']);
  });

  it('a prototype-polluting reference is ignored; ids are always generated here', () => {
    const text = '{"format":"invo-bank-rules","v":2,"dp":3,"rules":[{"id":"stolen","name":"x","match":{"mode":"contains","text":"a","reference":{"mode":"contains","text":"r","__proto__":{"text":"evil"}}},"action":{"type":"expense","offsetAccount":{"id":"a1","name":"A"}}}]}';
    const report = parseImport(text, ctx);
    expect(report.accepted[0].id).not.toBe('stolen');
    expect(report.accepted[0].match.reference).toEqual({ mode: 'contains', text: 'r' });
    expect(({} as Record<string, unknown>)['text']).toBeUndefined();
  });

  it('merge keeps the order; the duplicate check sees the reference', () => {
    const a = mkRule({ id: 'a', match: { text: 'pos' } });
    const b = mkRule({ id: 'b', match: { text: 'pos', reference: { mode: 'contains', text: 'trx' } } });
    const c = mkRule({ id: 'c', match: { text: 'POS', reference: { mode: 'contains', text: 'TRX' } } });
    expect(applyImport([a], [b, c], 'merge').duplicates).toEqual([{ index: 2, duplicateOf: 1 }]);
  });
});
