import { describe, it, expect } from 'vitest';

import type { AccountOption, TaxOption } from '../../create-entry/models/create-entry.types';
import {
  RuleFormModel, checkForm, emptyForm, fieldOf, formFromRule, formToInput, inputFromRule, issueKey, listFor, majorToMinor, minorToText,
  newRuleId, rulesFileName, suggestAccount,
} from './rule-form';
import { RuleIssueCode } from '../models/bank-rules.types';
import { mkRule } from './bank-rules.test-utils';

const acc = (id: string, name: string, code?: string): AccountOption => ({ id, name, code });
const valid = (over: Partial<RuleFormModel> = {}): RuleFormModel => ({
  ...emptyForm(), name: 'Card fees', text: 'pos fee', offset: acc('a1', 'Bank charges', '5100'), ...over,
});

describe('major units to minor units', () => {
  it('blank is an open end', () => {
    expect(majorToMinor('', 3)).toEqual({ ok: true, minor: null });
    expect(majorToMinor('   ', 3)).toEqual({ ok: true, minor: null });
  });

  it('is exact: 0.1 and 0.2 and 0.3 are 100, 200 and 300 minor units with three decimals', () => {
    expect(majorToMinor('0.1', 3)).toEqual({ ok: true, minor: 100 });
    expect(majorToMinor('0.2', 3)).toEqual({ ok: true, minor: 200 });
    expect(majorToMinor('0.3', 3)).toEqual({ ok: true, minor: 300 });
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(majorToMinor(String(0.1 + 0.2), 3)).toEqual({ ok: true, minor: 300 });                // the float text still lands on 300
    expect(majorToMinor('0.29', 2)).toEqual({ ok: true, minor: 29 });                            // 0.29 * 100 is 28.999... in floats
    expect(majorToMinor('1.005', 3)).toEqual({ ok: true, minor: 1005 });
  });

  it('uses the company decimals (0, 2, 3)', () => {
    expect(majorToMinor('12', 0)).toEqual({ ok: true, minor: 12 });
    expect(majorToMinor('12.5', 2)).toEqual({ ok: true, minor: 1250 });
    expect(majorToMinor('12.5', 3)).toEqual({ ok: true, minor: 12500 });
  });

  it('extra decimals round half up', () => {
    expect(majorToMinor('1.005', 2)).toEqual({ ok: true, minor: 101 });
    expect(majorToMinor('1.004', 2)).toEqual({ ok: true, minor: 100 });
  });

  it('accepts a decimal comma and Arabic-Indic digits', () => {
    expect(majorToMinor('1,5', 3)).toEqual({ ok: true, minor: 1500 });
    expect(majorToMinor('١٫٥', 3).ok).toBe(false);                                // the Arabic decimal separator is not accepted: refused, not misread
    expect(majorToMinor('١٢', 3)).toEqual({ ok: true, minor: 12000 });
  });

  it('refuses what is not a plain non-negative number (never reads it as 0)', () => {
    for (const bad of ['abc', '-5', '1.2.3', '1e3', '5 6', '--', '.5', '5.', '1,2,3', 'NaN', 'Infinity']) expect(majorToMinor(bad, 3), bad).toEqual({ ok: false });
  });

  it('minor units back to the typed text', () => {
    expect(minorToText(null, 3)).toBe('');
    expect(minorToText(300, 3)).toBe('0.300');
    expect(minorToText(1005, 2)).toBe('10.05');
    expect(minorToText(7, 0)).toBe('7');
  });

  it('round trip: text to minor to text', () => {
    for (const t of ['0.100', '12.345', '0.000', '999999.999']) {
      const m = majorToMinor(t, 3);
      expect(m.ok && minorToText(m.minor, 3)).toBe(t);
    }
  });
});

describe('form to input and validation', () => {
  it('turns the typed range into integer minor units and the account into the action', () => {
    const { input, issues } = formToInput(valid({ minText: '0.1', maxText: '2.5', side: 'statement-debit' }), 3);
    expect(issues).toEqual([]);
    expect(input).toMatchObject({
      name: 'Card fees', match: { mode: 'contains', text: 'pos fee', side: 'statement-debit', minMinor: 100, maxMinor: 2500 },
      action: { type: 'expense', offsetAccount: { id: 'a1', name: 'Bank charges', code: '5100' }, description: null, vatTaxId: null },
    });
  });

  it('a typed amount that is not a number is an error on that field, not a zero', () => {
    const c = checkForm(valid({ minText: 'abc', maxText: '5' }), 3);
    expect(c.rule).toBeNull();
    expect(c.errors.map(e => e.code)).toEqual(['MIN_INVALID']);
    expect(c.errors.map(fieldOf)).toEqual(['min']);
  });

  it('a valid form gives the validated rule', () => {
    const c = checkForm(valid({ description: '  Card fee  ', minText: '1', maxText: '2' }), 3);
    expect(c.errors).toEqual([]);
    expect(c.rule).toMatchObject({ name: 'Card fees', action: { description: 'Card fee' }, match: { minMinor: 1000, maxMinor: 2000 } });
  });

  it('VAT is dropped for a journal and kept for an expense', () => {
    const tax: TaxOption = { id: 't1', name: 'VAT 15', taxPercentage: 15 };
    expect(formToInput(valid({ type: 'expense', vat: tax }), 3).input['action']).toMatchObject({ vatTaxId: 't1' });
    expect(formToInput(valid({ type: 'journal', vat: tax }), 3).input['action']).toMatchObject({ vatTaxId: null });
  });

  it('shows the 3A errors for the right field', () => {
    const c = checkForm(valid({ name: '', text: '', offset: null, minText: '5', maxText: '1' }), 3);
    const by = (f: string) => c.errors.filter(e => fieldOf(e) === f).map(e => e.code);
    expect(by('name')).toEqual(['NAME_EMPTY']);
    expect(by('text')).toEqual(['TEXT_EMPTY']);
    expect(by('offset')).toEqual(['OFFSET_MISSING']);
    expect(by('max')).toEqual(['RANGE_REVERSED']);
  });

  it('pattern errors from the 3A check (unsafe, too many quantifiers)', () => {
    expect(checkForm(valid({ mode: 'pattern', text: '(a+)+b' }), 3).errors.map(e => e.code)).toEqual(['PATTERN_UNSAFE']);
    expect(checkForm(valid({ mode: 'pattern', text: '.*.*.*x' }), 3).errors.map(e => e.code)).toEqual(['PATTERN_TOO_MANY_QUANTIFIERS']);
    expect(checkForm(valid({ mode: 'pattern', text: '.*.*x' }), 3).errors).toEqual([]);
  });

  it('every validation code has a message key', () => {
    const codes: RuleIssueCode[] = ['NOT_OBJECT', 'NAME_EMPTY', 'TEXT_EMPTY', 'PATTERN_UNSAFE', 'OFFSET_MISSING', 'VAT_ON_JOURNAL', 'DUPLICATE'];
    for (const c of codes) expect(issueKey(c)).toBe(`BANKING_OVERVIEW.BANK_RULES.ERR.${c}`);
  });

  it('formFromRule fills the form back (ranges in major units, account found in the list)', () => {
    const rule = mkRule({ match: { text: 'x', minMinor: 1005, maxMinor: null }, action: { description: 'd', vatTaxId: 't1', offsetAccount: { id: 'a1', name: 'old name', code: '1' } } });
    const f = formFromRule(rule, 2, [acc('a1', 'Bank charges', '5100')], [{ id: 't1', name: 'VAT', taxPercentage: 5 }]);
    expect(f).toMatchObject({ minText: '10.05', maxText: '', description: 'd', type: 'expense' });
    expect(f.offset).toMatchObject({ id: 'a1', name: 'Bank charges' });
    expect(f.vat).toMatchObject({ id: 't1' });
    const missing = formFromRule(rule, 2, [], []);
    expect(missing.offset).toMatchObject({ id: 'a1', name: 'old name' });                      // an account not in the lists is still shown, by the saved name
  });

  it('inputFromRule rebuilds an existing rule as input, optionally with another account', () => {
    const rule = mkRule();
    const input = inputFromRule(rule, { offsetAccount: { id: 'n1', name: 'New', code: '9' } });
    expect((input['action'] as { offsetAccount: unknown }).offsetAccount).toEqual({ id: 'n1', name: 'New', code: '9' });
    expect(input['name']).toBe(rule.name);
    expect(inputFromRule(rule)['match']).toEqual(rule.match);
  });
});

describe('re-link suggestion', () => {
  const rule = mkRule({ action: { type: 'expense', offsetAccount: { id: 'gone', name: 'Bank charges', code: '5100' }, description: null, vatTaxId: null } });

  it('suggests the account with the same code', () => {
    expect(suggestAccount(rule, [acc('x1', 'Other', '9'), acc('x2', 'Fees renamed', '5100')])?.id).toBe('x2');
  });

  it('else the same name (case, spaces and diacritics do not matter)', () => {
    expect(suggestAccount(rule, [acc('x1', 'BANK  Charges')])?.id).toBe('x1');
    expect(suggestAccount({ ...rule, action: { ...rule.action, offsetAccount: { id: 'g', name: 'رسوم بنكية' } } }, [acc('x1', 'رُسوم بنكية')])?.id).toBe('x1');
  });

  it('nothing when no account fits, and nothing when the answer would be ambiguous', () => {
    expect(suggestAccount(rule, [acc('x1', 'Rent', '1')])).toBeNull();
    expect(suggestAccount(rule, [acc('x1', 'A', '5100'), acc('x2', 'B', '5100')])).toBeNull();
    expect(suggestAccount(rule, [acc('x1', 'Bank charges'), acc('x2', 'bank charges')])).toBeNull();
    expect(suggestAccount(rule, [])).toBeNull();
  });

  it('the account lists: expense accounts for an Expense, the chart for a Journal', () => {
    const e = [acc('e', 'E')];
    const j = [acc('j', 'J')];
    expect(listFor('expense', e, j)).toBe(e);
    expect(listFor('journal', e, j)).toBe(j);
  });
});

describe('file name and ids', () => {
  const now = new Date(2026, 10, 3);

  it('bank-rules-<account>-<date>.json with the characters a file system rejects removed', () => {
    expect(rulesFileName('Main bank', now)).toBe('bank-rules-Main-bank-2026-11-03.json');
    expect(rulesFileName('a/b:c*d', now)).toBe('bank-rules-a-b-c-d-2026-11-03.json');
    expect(rulesFileName('', now)).toBe('bank-rules-account-2026-11-03.json');
    expect(rulesFileName('///', now)).toBe('bank-rules-account-2026-11-03.json');
    expect(rulesFileName('x'.repeat(200), now).length).toBeLessThan(100);
  });

  it('newRuleId gives different ids', () => {
    expect(new Set([newRuleId(), newRuleId(), newRuleId()]).size).toBe(3);
  });
});
