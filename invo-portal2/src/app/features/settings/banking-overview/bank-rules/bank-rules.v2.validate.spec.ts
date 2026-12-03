import { describe, it, expect } from 'vitest';

import { LIMITS } from './models/bank-rules.types';
import { conditionKey, duplicateWarnings, sanitiseRule } from './utils/bank-rules.validate';
import { NOW, mkRule, rawRule, testId } from './utils/bank-rules.test-utils';

const ctx = (mode: 'new' | 'import' | 'storage' = 'new') => ({ mode, now: NOW, newId: testId });
const codes = (res: ReturnType<typeof sanitiseRule>) => res.issues.filter(i => i.severity === 'error').map(i => `${i.code}@${i.field}`);
const withMatch = (m: Record<string, unknown>) => { const r = rawRule(); (r['match'] as Record<string, unknown>) = { ...(r['match'] as object), ...m }; return r; };

describe('Phase 4B validation: words', () => {
  it('five words are accepted, six are refused', () => {
    expect(codes(sanitiseRule(withMatch({ text: 'a1 | b2 | c3 | d4 | e5' }), ctx()))).toEqual([]);
    expect(codes(sanitiseRule(withMatch({ text: 'a1 | b2 | c3 | d4 | e5 | f6' }), ctx()))).toEqual(['TOO_MANY_WORDS@match.text']);
  });

  it('empty words are dropped (they do not count towards the five)', () => {
    const res = sanitiseRule(withMatch({ text: '|a1||b2| |c3|d4|e5|' }), ctx());
    expect(res.issues).toEqual([]);
    expect(res.rule!.match.text).toBe('a1 | b2 | c3 | d4 | e5');
  });

  it('repeated words are dropped, so five distinct words plus a repeat is still five', () => {
    const res = sanitiseRule(withMatch({ text: 'a1 | A1 | b2 | c3 | d4 | e5 | b2' }), ctx());
    expect(res.issues).toEqual([]);
    expect(res.rule!.match.text).toBe('a1 | b2 | c3 | d4 | e5');
  });

  it('a single word is stored exactly as before (nothing is added)', () => {
    expect(sanitiseRule(withMatch({ text: 'pos settlement' }), ctx()).rule!.match.text).toBe('pos settlement');
  });

  it('a pipe inside a word is kept through the round trip', () => {
    const res = sanitiseRule(withMatch({ text: 'a\\|b | c' }), ctx());
    expect(res.rule!.match.text).toBe('a\\|b | c');
    expect(sanitiseRule({ ...rawRule(), match: { ...res.rule!.match } }, ctx()).rule!.match.text).toBe('a\\|b | c');
  });

  it('only separators or only invisible words: refused as empty', () => {
    expect(codes(sanitiseRule(withMatch({ text: '|||' }), ctx()))).toEqual(['TEXT_EMPTY@match.text']);
    expect(codes(sanitiseRule(withMatch({ text: String.fromCharCode(0x200b) + ' | ' + String.fromCharCode(0x064e) }), ctx()))).toEqual(['TEXT_EMPTY@match.text']);
  });

  it('the length limit counts the words, not the separators: 200 characters of words ok, 201 refused', () => {
    expect(codes(sanitiseRule(withMatch({ text: ['a'.repeat(100), 'b'.repeat(100)].join(' | ') }), ctx()))).toEqual([]);
    expect(codes(sanitiseRule(withMatch({ text: ['a'.repeat(100), 'b'.repeat(101)].join(' | ') }), ctx()))).toEqual(['TEXT_TOO_LONG@match.text']);
  });

  it('a pattern is still ONE pattern: | is regular expression alternation, never a word separator', () => {
    const res = sanitiseRule(withMatch({ mode: 'pattern', text: 'zain|mobily' }), ctx());
    expect(res.issues).toEqual([]);
    expect(res.rule!.match.text).toBe('zain|mobily');
  });
});

describe('Phase 4B validation: the reference condition', () => {
  it('a reference alone is a rule (the description may be empty)', () => {
    const res = sanitiseRule(withMatch({ text: '', reference: { mode: 'contains', text: 'TRX' } }), ctx());
    expect(res.issues).toEqual([]);
    expect(res.rule!.match).toMatchObject({ text: '', reference: { mode: 'contains', text: 'TRX' } });
  });

  it('both conditions are kept', () => {
    const res = sanitiseRule(withMatch({ text: 'pos', reference: { mode: 'pattern', text: '^trx-\\d+' } }), ctx());
    expect(res.rule!.match).toMatchObject({ text: 'pos', reference: { mode: 'pattern', text: '^trx-\\d+' } });
  });

  it('neither condition: refused, with the code of the description\'s mode as before', () => {
    expect(codes(sanitiseRule(withMatch({ text: '' }), ctx()))).toEqual(['TEXT_EMPTY@match.text']);
    expect(codes(sanitiseRule(withMatch({ text: '', reference: null }), ctx()))).toEqual(['TEXT_EMPTY@match.text']);
    expect(codes(sanitiseRule(withMatch({ text: '', reference: { mode: 'contains', text: '   ' } }), ctx()))).toEqual(['TEXT_EMPTY@match.text']);
    expect(codes(sanitiseRule(withMatch({ mode: 'pattern', text: '', reference: undefined }), ctx()))).toEqual(['PATTERN_EMPTY@match.text']);
  });

  it('a rule without a reference has exactly the shape it always had (no reference key)', () => {
    const rule = sanitiseRule(rawRule(), ctx()).rule!;
    expect(Object.keys(rule.match)).toEqual(['mode', 'text', 'side', 'minMinor', 'maxMinor']);
  });

  it('the reference words follow the same limits: 5 ok, 6 refused, empties and repeats dropped', () => {
    const ok = sanitiseRule(withMatch({ reference: { mode: 'contains', text: 'a1 | b2 || A1 | c3 | d4 | e5' } }), ctx());
    expect(ok.issues).toEqual([]);
    expect(ok.rule!.match.reference!.text).toBe('a1 | b2 | c3 | d4 | e5');
    expect(codes(sanitiseRule(withMatch({ reference: { mode: 'contains', text: 'a1 | b2 | c3 | d4 | e5 | f6' } }), ctx()))).toEqual(['TOO_MANY_WORDS@match.reference.text']);
    expect(codes(sanitiseRule(withMatch({ reference: { mode: 'contains', text: 'x'.repeat(201) } }), ctx()))).toEqual(['TEXT_TOO_LONG@match.reference.text']);
  });

  it('the reference pattern gets the 3A pattern checks (no bypass)', () => {
    const bad = (text: string) => codes(sanitiseRule(withMatch({ reference: { mode: 'pattern', text } }), ctx()));
    expect(bad('(a+)+b')).toEqual(['PATTERN_UNSAFE@match.reference.text']);
    expect(bad('(a')).toEqual(['PATTERN_INVALID@match.reference.text']);
    expect(bad('a'.repeat(201))).toEqual(['PATTERN_TOO_LONG@match.reference.text']);
    expect(bad('x*')).toEqual(['PATTERN_MATCHES_EMPTY@match.reference.text']);
    expect(bad('a*b+')).toEqual([]);                                       // two unbounded quantifiers are the limit
    expect(codes(sanitiseRule(withMatch({ reference: { mode: 'pattern', text: 'a+b+c+' } }), ctx()))).toEqual(['PATTERN_TOO_MANY_QUANTIFIERS@match.reference.text']);
    expect(LIMITS.MAX_UNBOUNDED).toBe(2);
  });

  it('a hostile reference is refused or ignored, never half-accepted', () => {
    expect(codes(sanitiseRule(withMatch({ reference: 'trx' }), ctx()))).toEqual(['REFERENCE_INVALID@match.reference']);
    expect(codes(sanitiseRule(withMatch({ reference: ['trx'] }), ctx()))).toEqual(['REFERENCE_INVALID@match.reference']);
    expect(codes(sanitiseRule(withMatch({ reference: 5 }), ctx()))).toEqual(['REFERENCE_INVALID@match.reference']);
    expect(codes(sanitiseRule(withMatch({ reference: { mode: 'regex', text: 'trx' } }), ctx()))).toEqual(['MODE_INVALID@match.reference.mode']);
    expect(codes(sanitiseRule(withMatch({ reference: { mode: 'contains', text: 12 } }), ctx()))).toEqual([]);   // a non-text value is "not set"
    const proto = JSON.parse('{"mode":"contains","text":"trx","__proto__":{"text":"evil"},"constructor":{"x":1}}');
    const res = sanitiseRule(withMatch({ reference: proto }), ctx());
    expect(res.rule!.match.reference).toEqual({ mode: 'contains', text: 'trx' });
    expect(({} as Record<string, unknown>)['text']).toBeUndefined();
  });

  it('invisible and bidi characters are stripped from a reference text', () => {
    const dirty = 'tr' + String.fromCharCode(0x202e) + 'x' + String.fromCharCode(0x200b);
    expect(sanitiseRule(withMatch({ reference: { mode: 'contains', text: dirty } }), ctx()).rule!.match.reference!.text).toBe('trx');
  });
});

describe('Phase 4B: duplicates', () => {
  const key = (m: Parameters<typeof mkRule>[0]) => conditionKey(mkRule(m));

  it('the same words in another order, or another case, are the same condition', () => {
    expect(key({ match: { text: 'Card | fee' } })).toBe(key({ match: { text: 'fee | CARD' } }));
    expect(key({ match: { text: 'card | fee' } })).not.toBe(key({ match: { text: 'card | fee | visa' } }));
  });

  it('a reference makes it a different condition', () => {
    expect(key({ match: { text: 'pos' } })).not.toBe(key({ match: { text: 'pos', reference: { mode: 'contains', text: 'trx' } } }));
    expect(key({ match: { text: 'pos', reference: { mode: 'contains', text: 'trx' } } })).toBe(key({ match: { text: 'POS', reference: { mode: 'contains', text: 'TRX' } } }));
  });

  it('a rule with the same words as an earlier one is a duplicate warning', () => {
    const list = [mkRule({ id: 'a', match: { text: 'card | fee' } }), mkRule({ id: 'b', match: { text: 'fee | card' } })];
    expect(duplicateWarnings(list)).toMatchObject([{ index: 1, duplicateOf: 0 }]);
  });
});
