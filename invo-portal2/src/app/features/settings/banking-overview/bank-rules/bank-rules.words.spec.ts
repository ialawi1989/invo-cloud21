import { describe, it, expect } from 'vitest';

import { escapeWord, joinWords, needlesOf, parseWords, splitWords } from './bank-rules.words';

describe('words: splitting', () => {
  it('splits on |', () => {
    expect(splitWords('a|b|c')).toEqual(['a', 'b', 'c']);
    expect(splitWords('a')).toEqual(['a']);
    expect(splitWords('')).toEqual(['']);
  });

  it('\\| is a literal pipe and \\\\ a literal backslash; any other backslash is just a backslash', () => {
    expect(splitWords('a\\|b|c')).toEqual(['a|b', 'c']);
    expect(splitWords('a\\\\|b')).toEqual(['a\\', 'b']);
    expect(splitWords('C:\\dir|x')).toEqual(['C:\\dir', 'x']);
    expect(splitWords('trailing\\')).toEqual(['trailing\\']);
  });
});

describe('words: parseWords', () => {
  it('trims, collapses spaces and drops empty words', () => {
    expect(parseWords('  card   fee | | pos |')).toEqual(['card fee', 'pos']);
    expect(parseWords('|||')).toEqual([]);
    expect(parseWords('')).toEqual([]);
  });

  it('a repeated word (case, Arabic marks and digits do not matter) is kept once', () => {
    expect(parseWords('Card | card | CARD')).toEqual(['Card']);
    expect(parseWords('٥٠٠ | 500')).toEqual(['٥٠٠']);
    expect(parseWords('مَدى | مدى')).toEqual(['مَدى']);
  });

  it('invisible characters are removed from a word', () => {
    expect(parseWords('ca' + String.fromCharCode(0x200b) + 'rd | fee')).toEqual(['card', 'fee']);
  });

  it('a word that is only an Arabic mark or an invisible character is empty', () => {
    expect(parseWords(String.fromCharCode(0x200b) + ' | ' + String.fromCharCode(0x064e))).toEqual([]);
  });
});

describe('words: writing them back', () => {
  it('escapes a pipe and a backslash, and joining is the inverse of parsing for clean distinct words', () => {
    expect(escapeWord('a|b')).toBe('a\\|b');
    expect(escapeWord('a\\b')).toBe('a\\\\b');
    for (const words of [['a'], ['card fee', 'pos'], ['a|b', 'c\\d', 'x'], ['مدى', 'POS']]) {
      expect(parseWords(joinWords(words))).toEqual(words);
    }
  });

  it('needlesOf gives the normalised words the matcher looks for', () => {
    expect(needlesOf('Card FEE | ٥٠٠')).toEqual(['card fee', '500']);
  });
});
