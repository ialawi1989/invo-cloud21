import { describe, it, expect } from 'vitest';

import { MAX_DESCRIPTION_LENGTH, REFERENCE_PRESETS, extractReference } from './reference-extraction';

describe('extractReference (core slice)', () => {
  it('finds the BBK reference in the real sample lines', () => {
    expect(extractReference('TRF FROM ALI 601FIO263050064 SALARY').value).toBe('601FIO263050064');
    const r = extractReference('NEFT 601FPIO26306A0VF PAYMENT');
    expect(r.value).toBe('601FPIO26306A0VF');
    expect(r.source).toBe('preset:bbk');
  });

  it('returns nothing for empty, non-string or reference-less text', () => {
    expect(extractReference('').value).toBe('');
    expect(extractReference(null).value).toBe('');
    expect(extractReference(undefined).value).toBe('');
    expect(extractReference(42 as unknown as string).value).toBe('');
    expect(extractReference('Monthly bank charge').candidates).toEqual([]);
  });

  it('never extracts an IBAN, a phone number, a date or an amount', () => {
    expect(extractReference('PAY TO GB82WEST12345698765432').value).toBe('');
    // the phone number itself has the BBK shape (601 + 9 digits), so only the exclusion stops it
    expect(extractReference('PHONE: 601123456789 call me').value).toBe('');
    expect(extractReference('MOBILE +601123456789').value).toBe('');
    // a date / amount token that a loose preset would otherwise pick up
    const loose = [{ id: 'loose', label: 'Loose', pattern: '[0-9][0-9,.\\-/]{6,}[0-9]' }];
    expect(extractReference('on 2026-11-20 paid 1,250.500', { presets: loose }).value).toBe('');
  });

  it('a loose preset that would pick up an IBAN still never returns it', () => {
    const tokens = [{ id: 'tokens', label: 'Tokens', pattern: '\\b[A-Z0-9]{12,34}\\b' }];
    const r = extractReference('PAY TO GB82WEST12345698765432 REF 601FIO263050064', { presets: tokens });
    expect(r.candidates).toEqual(['601FIO263050064']);
    expect(r.value).toBe('601FIO263050064');
  });

  it('keeps a real reference that sits next to an excluded IBAN', () => {
    const r = extractReference('BH67BMAG00001299123456 REF 601FIO263050064');
    expect(r.value).toBe('601FIO263050064');
  });

  it('never returns NONREF / NONE placeholders, even from a custom preset', () => {
    const presets = [{ id: 'any', label: 'Any', pattern: '\\b[A-Z]{4,6}\\b' }];
    expect(extractReference('NONREF', { presets }).value).toBe('');
    expect(extractReference('NONE', { presets }).value).toBe('');
    expect(extractReference('NONREF 601FIO263050064', { presets: REFERENCE_PRESETS }).value).toBe('601FIO263050064');
  });

  it('never returns the account number', () => {
    const presets = [{ id: 'digits', label: 'Digits', pattern: '\\b[A-Z0-9]{9,14}\\b' }];
    expect(extractReference('ACC 601ABCDEF123', { presets, accountNumber: '601-ABCDEF-123' }).value).toBe('');
  });

  it('keeps every candidate and lets the rule pick first, last or longest', () => {
    const text = 'A 601AAAAAAAAA B 601BBBBBBBBBBBB C 601CCCCCCCCCC';
    expect(extractReference(text).value).toBe('601AAAAAAAAA');
    expect(extractReference(text, { pick: 'last' }).value).toBe('601CCCCCCCCCC');
    const r = extractReference(text, { pick: 'longest' });
    expect(r.value).toBe('601BBBBBBBBBBBB');
    expect(r.candidates).toEqual(['601AAAAAAAAA', '601BBBBBBBBBBBB', '601CCCCCCCCCC']);
  });

  it('de-duplicates a repeated candidate', () => {
    expect(extractReference('601FIO263050064 / 601FIO263050064').candidates).toEqual(['601FIO263050064']);
  });

  it('caps the description before matching', () => {
    const text = 'x'.repeat(MAX_DESCRIPTION_LENGTH + 10) + ' 601FIO263050064';
    expect(extractReference(text).value).toBe('');
  });

  it('skips an invalid preset instead of throwing', () => {
    const presets = [{ id: 'bad', label: 'Bad', pattern: '(' }, ...REFERENCE_PRESETS];
    expect(extractReference('601FIO263050064', { presets }).value).toBe('601FIO263050064');
  });
});
