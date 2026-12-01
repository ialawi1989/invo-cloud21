import { describe, it, expect } from 'vitest';

import { cleanLabel, normaliseText, stripInvisible } from './bank-rules.normalise';

describe('normaliseText', () => {
  it('lowercases', () => {
    expect(normaliseText('POS Settlement')).toBe('pos settlement');
  });

  it('applies NFKC (full-width letters and digits, ligatures)', () => {
    expect(normaliseText('ＡＢＣ１２３')).toBe('abc123');
    expect(normaliseText('ﬁle')).toBe('file');
  });

  it('removes Arabic diacritics (harakat, shadda, superscript alef)', () => {
    expect(normaliseText('مُحَمَّد')).toBe('محمد');
    expect(normaliseText('الرَّحْمَٰن')).toBe('الرحمن');
  });

  it('removes tatweel', () => {
    expect(normaliseText('محـــمد')).toBe('محمد');
  });

  it('turns Arabic-Indic digits into ASCII digits', () => {
    expect(normaliseText('٠١٢٣٤٥٦٧٨٩')).toBe('0123456789');
  });

  it('turns Extended Arabic-Indic (Persian/Urdu) digits into ASCII digits', () => {
    expect(normaliseText('۰۱۲۳۴۵۶۷۸۹')).toBe('0123456789');
  });

  it('removes bidi override, embedding and isolate controls and zero-width characters', () => {
    expect(normaliseText('\u202Eabc\u200B\u2066d\u2069\u200E\u200F\uFEFF\u2060e\u00AD')).toBe('abcde');
    expect(normaliseText('a\u202Ab\u202Bc\u202Cd\u202De\u2067f\u2068g')).toBe('abcdefg');
  });

  it('collapses every kind of whitespace to one space and trims', () => {
    expect(normaliseText('  a \t\n b  c  ')).toBe('a b c');
  });

  it('handles mixed Arabic and Latin text with digits', () => {
    expect(normaliseText('POS ٥٠٠ مَدَى Visa')).toBe('pos 500 مدى visa');
  });

  it('does NOT fold Arabic letters (alef variants, ya / alef maqsura, ta marbuta stay as they are)', () => {
    expect(normaliseText('أ')).toBe('أ');
    expect(normaliseText('إ')).toBe('إ');
    expect(normaliseText('آ')).toBe('آ');
    expect(normaliseText('ا')).toBe('ا');
    expect(normaliseText('ى')).toBe('ى');
    expect(normaliseText('ي')).toBe('ي');
    expect(normaliseText('ة')).toBe('ة');
    expect(normaliseText('ه')).toBe('ه');
    expect(normaliseText('أحمد')).not.toBe(normaliseText('احمد'));
  });

  it('is idempotent', () => {
    for (const s of ['POS ٥٠٠ مَدَى', '  \u202EAbC\u200B  ', 'ﬁle', '']) expect(normaliseText(normaliseText(s))).toBe(normaliseText(s));
  });

  it('an empty or invisible-only text is empty', () => {
    expect(normaliseText('')).toBe('');
    expect(normaliseText('\u200B\u202E \t')).toBe('');
    expect(normaliseText('َُـ')).toBe('');
  });
});

describe('cleanLabel / stripInvisible', () => {
  it('cleanLabel keeps case, removes invisible characters, collapses whitespace', () => {
    expect(cleanLabel('  Bank\u202E  Fee\u200B\n ')).toBe('Bank Fee');
  });

  it('cleanLabel removes C0 controls', () => {
    expect(cleanLabel('a\u0000b\u0007c')).toBe('abc');
  });

  it('stripInvisible removes only the invisible characters (a pattern keeps its own spaces)', () => {
    expect(stripInvisible('a\u200B  b\u202E')).toBe('a  b');
  });
});
