import { describe, it, expect } from 'vitest';

import type { StatementLine } from '../../create-entry/models/create-entry.types';
import { conditionsOf, isolated } from './rule-conditions';
import { checkForm, emptyForm, fieldOf, formFromRule, formToInput, inputFromRule } from './rule-form';
import { collectRuleLines, subjectOf } from './rule-lines';
import { matchLines } from './bank-rules.match';
import { mkRule } from './bank-rules.test-utils';

const line = (over: Partial<StatementLine> = {}): StatementLine => ({ key: 'k', date: '2026-11-05', amount: 12.5, direction: 'out', reference: '', description: 'POS', ...over });
const filled = () => ({ ...emptyForm(), name: 'R', text: 'pos', offset: { id: 'e1', name: 'Bank charges' } });

describe('the form and the reference (Phase 4B)', () => {
  it('an empty reference is not sent at all; a typed one is sent with its mode', () => {
    expect((formToInput(filled(), 3).input['match'] as Record<string, unknown>)['reference']).toBeUndefined();
    expect((formToInput({ ...filled(), refText: '   ' }, 3).input['match'] as Record<string, unknown>)['reference']).toBeUndefined();
    expect((formToInput({ ...filled(), refMode: 'pattern', refText: '^trx' }, 3).input['match'] as Record<string, unknown>)['reference']).toEqual({ mode: 'pattern', text: '^trx' });
  });

  it('a rule goes into the form and comes back out unchanged (with and without a reference)', () => {
    for (const rule of [mkRule({ match: { text: 'a | b' } }), mkRule({ match: { text: '', reference: { mode: 'pattern', text: '^trx' } } }), mkRule({ match: { text: 'pos', reference: { mode: 'contains', text: 'x | y' } } })]) {
      const f = formFromRule(rule, 3, [], []);
      expect(f.refText).toBe(rule.match.reference?.text ?? '');
      expect(f.refMode).toBe(rule.match.reference?.mode ?? 'contains');
      const back = checkForm({ ...f, name: rule.name, offset: { id: 'e1', name: 'Bank charges' } }, 3).rule!;
      expect(back.match).toEqual(rule.match);
    }
  });

  it('inputFromRule carries the reference (so changing only the account keeps the condition)', () => {
    const rule = mkRule({ match: { text: 'pos', reference: { mode: 'contains', text: 'trx' } } });
    expect((inputFromRule(rule)['match'] as { reference: unknown }).reference).toEqual({ mode: 'contains', text: 'trx' });
  });

  it('neither condition is an error on the text field; reference problems belong to the reference field', () => {
    const none = checkForm({ ...filled(), text: '' }, 3);
    expect(none.rule).toBeNull();
    expect(none.errors.map(e => fieldOf(e))).toEqual(['text']);
    const bad = checkForm({ ...filled(), refMode: 'pattern', refText: '(a+)+b' }, 3);
    expect(bad.errors.map(e => fieldOf(e))).toEqual(['reference']);
    expect(fieldOf({ code: 'TEXT_TOO_LONG', field: 'match.reference.text', severity: 'error' })).toBe('reference');
    expect(fieldOf({ code: 'REFERENCE_INVALID', field: 'match.reference', severity: 'error' })).toBe('reference');
    expect(fieldOf({ code: 'RANGE_REVERSED', field: 'match', severity: 'error' })).toBe('max');          // unchanged
  });
});

describe('what the rules read of a statement line', () => {
  it('the subject carries the reference when the line has one, and keeps its old shape when it has none', () => {
    expect(subjectOf(line({ reference: 'TRX-1' }), 3)).toEqual({ description: 'POS', reference: 'TRX-1', minor: 12500, side: 'debit' });
    expect(subjectOf(line({ reference: '' }), 3)).toEqual({ description: 'POS', minor: 12500, side: 'debit' });
  });

  it('a reference rule counts through the same matcher on the collected lines', () => {
    const rowA = { id: 'a' } as never, rowB = { id: 'b' } as never;
    const byRow = new Map<unknown, StatementLine>([[rowA, line({ reference: 'TRX-1' })], [rowB, line({ reference: '' })]]);
    const snap = collectRuleLines({ result: { matched: [], unmatchedFile1: [rowA, rowB] }, notInBooksRows: null, toLine: r => byRow.get(r)!, dp: 3 });
    const res = matchLines([mkRule({ id: 'r', match: { text: '', reference: { mode: 'contains', text: 'trx' } } })], snap.subjects);
    expect(res.perLine.map(p => p?.rule.id ?? null)).toEqual(['r', null]);
  });
});

describe('how conditions are shown', () => {
  it('description first, then reference; words for contains, one item for a pattern; an unset condition is not shown', () => {
    expect(conditionsOf(mkRule({ match: { text: 'a | b', reference: { mode: 'pattern', text: 'x|y' } } }))).toEqual([
      { field: 'DESCRIPTION', mode: 'contains', items: ['a', 'b'] },
      { field: 'REFERENCE', mode: 'pattern', items: ['x|y'] },
    ]);
    expect(conditionsOf(mkRule({ match: { text: '', reference: { mode: 'contains', text: 'r' } } }))).toEqual([{ field: 'REFERENCE', mode: 'contains', items: ['r'] }]);
    expect(conditionsOf(mkRule({ match: { text: 'a' } }))).toEqual([{ field: 'DESCRIPTION', mode: 'contains', items: ['a'] }]);
  });

  it('isolated wraps text in first-strong isolates', () => {
    expect(isolated('x')).toBe(String.fromCharCode(0x2068) + 'x' + String.fromCharCode(0x2069));
  });
});
