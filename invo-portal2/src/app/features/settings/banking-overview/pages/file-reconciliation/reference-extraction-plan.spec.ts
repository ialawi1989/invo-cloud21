import { describe, it, expect } from 'vitest';

import { ParsedCsv } from './file-reconciliation-csv';
import { CsvRow, reconcile } from './file-reconciliation-engine';
import {
  DEFAULT_CONFIG, EXTRACTED_COLUMN, ExtractConfig, MAX_REFERENCE_LOOKUPS, PREVIEW_LINES, applyExtraction, checkPattern, extractWithConfig,
  guessTextColumn, isBlankReference, keywordLabels, lookupValues, planExtraction, previewRows,
} from './reference-extraction-plan';

const cfg = (over: Partial<ExtractConfig> = {}): ExtractConfig => ({ ...DEFAULT_CONFIG, ...over });
const find = (text: string, over: Partial<ExtractConfig> = {}) => extractWithConfig(text, cfg(over)).value;

const file = (rows: CsvRow[], headers = ['Date', 'Description', 'Reference', 'Amount']): ParsedCsv => ({ headers, rows });
const line = (Description: string, Reference = ''): CsvRow => ({ Date: '2026-11-01', Description, Reference, Amount: '5.000' });

describe('bank profile (preset) mode', () => {
  it('finds the BBK reference in the real sample lines', () => {
    expect(find('TRF FROM ALI 601FIO263050064 SALARY')).toBe('601FIO263050064');
    expect(find('NEFT 601FPIO26306A0VF PAYMENT')).toBe('601FPIO26306A0VF');
  });
  it('one named profile, or all of them', () => {
    expect(find('x 601FIO263050064', { presetId: 'bbk' })).toBe('601FIO263050064');
    expect(find('x 601FIO263050064', { presetId: 'no-such-bank' })).toBe('');
  });
});

describe('after-a-keyword mode', () => {
  const kw = (text: string, keyword = 'Ref, Reference, REF NO, TRN, RRN, Cheque No') => find(text, { mode: 'keyword', keyword });
  it.each([
    ['Ref: ABC12345 for rent', 'ABC12345'],
    ['payment ref ABC12345.', 'ABC12345'],
    ['Reference=XY-778899/1 settled', 'XY-778899/1'],
    ['REF NO 9988776611 (bank)', '9988776611'],
    ['TRN-77AB88 done', '77AB88'],
    ['RRN 123456789012', '123456789012'],
    ['Cheque No 000123', '000123'],
    ['cheque   no   000123', '000123'],
  ])('%s', (text, expected) => expect(kw(text)).toBe(expected));

  it('takes the longest label first: "REF NO 99" is not read as label REF with value "NO"', () => {
    expect(kw('REF NO 9988776611')).toBe('9988776611');
  });
  it('when "TRN" and "TRN ID" are both labels, the longer one is used', () => {
    expect(find('TRN ID-12345 paid', { mode: 'keyword', keyword: 'TRN, TRN ID' })).toBe('12345');
    expect(find('TRN ID-12345 paid', { mode: 'keyword', keyword: 'TRN ID, TRN' })).toBe('12345');
  });
  it('a label that is the end of another word is not a label', () => {
    expect(kw('PREF: ABC12345')).toBe('');
    expect(kw('x Ref: ABC12345')).toBe('ABC12345');
  });
  it('a label glued to other letters is not a label', () => {
    expect(kw('PREF12345678 shop')).toBe('');
    expect(kw('conference ABC123')).toBe('');
  });
  it('no label, no value; a value that is too short is not a reference', () => {
    expect(kw('monthly bank charge')).toBe('');
    expect(kw('Ref 12')).toBe('');
  });
  it('labels with special characters are taken literally, not as a pattern', () => {
    expect(find('No. A9X8Y7Z6 ok', { mode: 'keyword', keyword: 'No.' })).toBe('A9X8Y7Z6');
    expect(find('NoX A9X8Y7Z6 ok', { mode: 'keyword', keyword: 'No.' })).toBe('');
    expect(find('x (a+b) y', { mode: 'keyword', keyword: '(' })).toBe('');
  });
  it('an empty or too long label list finds nothing', () => {
    expect(find('Ref ABC12345', { mode: 'keyword', keyword: ' , ; ' })).toBe('');
    expect(keywordLabels('a'.repeat(41))).toEqual([]);
    expect(keywordLabels('a,b,c,d,e,f,g,h,i,j,k,l')).toHaveLength(10);
  });
  it('an IBAN after a label is not a reference', () => {
    expect(kw('Ref GB82WEST12345698765432')).toBe('');
  });
});

describe('custom pattern mode', () => {
  const rx = (text: string, pattern: string, pick: 'first' | 'last' | 'longest' = 'first') => find(text, { mode: 'regex', pattern, pick });
  it('uses the first capture group, else the whole match', () => {
    expect(rx('INV#4455667 paid', 'INV#(\\d+)')).toBe('4455667');
    expect(rx('paid XK9988776', 'XK\\d{7}')).toBe('XK9988776');
  });
  it('is case-insensitive', () => expect(rx('paid xk9988776', 'XK\\d{7}')).toBe('xk9988776'));

  describe('checkPattern', () => {
    it.each([
      ['', 'EMPTY'],
      ['   ', 'EMPTY'],
      ['a'.repeat(201), 'TOO_LONG'],
      ['(unclosed', 'INVALID'],
      ['[z-a]', 'INVALID'],
      ['(a+)+', 'UNSAFE'],
      ['(.*)*', 'UNSAFE'],
      ['(\\w+\\s?)*', 'UNSAFE'],
      ['(a|aa)+', 'UNSAFE'],
      ['(\\d+)\\1', 'UNSAFE'],
      ['a*', 'MATCHES_EMPTY'],
      ['(x)?', 'MATCHES_EMPTY'],
      ['\\d{6,12}', null],
      ['INV#(\\d+)', null],
      ['[A-Z]{2}\\d{6}', null],
      ['a'.repeat(200), null],
    ])('%j -> %s', (pattern, expected) => expect(checkPattern(pattern)).toBe(expected));
  });

  it('a rejected pattern extracts nothing and the plan says why', () => {
    for (const pattern of ['(unclosed', '(a+)+', 'a*', 'a'.repeat(201), '']) {
      expect(rx('aaaa 601FIO263050064', pattern)).toBe('');
      expect(planExtraction(file([line('aaaa 601FIO263050064')]), 'Reference', cfg({ mode: 'regex', pattern })).patternError).not.toBeNull();
    }
  });

  it('does not freeze on the classic bad input', () => {
    const started = Date.now();
    rx(`${'a'.repeat(900)}!`, '(a+)+$');
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('a valid pattern has no error in the plan', () => {
    expect(planExtraction(file([line('INV#1234567')]), 'Reference', cfg({ mode: 'regex', pattern: 'INV#(\\d+)' })).patternError).toBeNull();
  });
});

describe('guess (heuristic) mode', () => {
  const guess = (text: string, pick: 'first' | 'last' | 'longest' = 'first') => extractWithConfig(text, cfg({ mode: 'heuristic', pick }));
  it('takes a token of 8 to 24 letters and digits with at least one digit', () => {
    expect(guess('paid ALS103KAQ0051873 thanks').value).toBe('ALS103KAQ0051873');
    expect(guess('ab123456 x').value).toBe('ab123456');
  });
  it('a token without a digit, too short, or too long is not a reference', () => {
    expect(guess('SALARYPAYMENT today').value).toBe('');
    expect(guess('AB12345 short').value).toBe('');
    expect(guess(`${'A1'.repeat(13)} long`).value).toBe('');
  });
  it('it is OFF unless chosen: the default mode is the bank profile', () => {
    expect(DEFAULT_CONFIG.mode).toBe('preset');
    expect(find('paid ALS103KAQ0051873 thanks')).toBe('');
  });
});

describe('exclusions apply in EVERY mode', () => {
  const modes: Partial<ExtractConfig>[] = [
    { mode: 'preset' },
    { mode: 'keyword', keyword: 'Ref, Account, Tel' },
    { mode: 'regex', pattern: '[A-Z0-9+]{8,30}' },
    { mode: 'heuristic' },
  ];
  it.each(modes)('never an IBAN, a phone number, a date or an amount (%o)', over => {
    const text = 'FROM:BH96BBKU00100000332607 PHONE 97333351990 Tel 97336322224 on 2026-11-05 amount 1,250.500 Ref GB82WEST12345698765432';
    expect(find(text, over)).toBe('');
  });
  it.each(modes)('never NONREF or NONE (%o)', over => {
    expect(find('NONREF NONE NOREF', over)).toBe('');
  });
  it('never the account number', () => {
    expect(find('ACC 601ABCDEF123 pay', { mode: 'heuristic', accountNumber: '601-ABCDEF-123' })).toBe('');
  });
  it('a phone number directly before a reference does not swallow the start of the reference', () => {
    expect(find('PHONE 97333351990 601FIO263050064')).toBe('601FIO263050064');
    expect(find('Tel: 3612 3456 601FPIO26306A0VF')).toBe('601FPIO26306A0VF');
  });
  it('a real reference beside the excluded text is still found', () => {
    expect(find('FROM:BH96BBKU00100000332607 PHONE 97333351990 601FIO263050064', { mode: 'heuristic' })).toBe('601FIO263050064');
  });
});

describe('several candidates: first, last or longest; all kept for the preview', () => {
  const text = 'A 601AAAAAAAAA B 601BBBBBBBBBBBB C 601CCCCCCCCCC';
  it('rule', () => {
    expect(extractWithConfig(text, cfg({ pick: 'first' })).value).toBe('601AAAAAAAAA');
    expect(extractWithConfig(text, cfg({ pick: 'last' })).value).toBe('601CCCCCCCCCC');
    expect(extractWithConfig(text, cfg({ pick: 'longest' })).value).toBe('601BBBBBBBBBBBB');
    expect(extractWithConfig(text, cfg()).candidates).toHaveLength(3);
  });
});

describe('planExtraction: only empty cells are filled, nothing is overwritten silently', () => {
  const rows = [
    line('TRF 601FIO263050064', ''),                  // empty cell, reference in the text
    line('TRF 601FPIO26306A0VF', 'KEEP-ME'),          // has a reference, and the text has another
    line('TRF 601FPIO26306A1SQ', 'NONREF'),           // a placeholder counts as empty
    line('monthly charge', ''),                       // nothing to find
    line('monthly charge', 'OWN-1'),                  // has a reference, nothing found
  ];
  it('override OFF: existing references are kept', () => {
    const p = planExtraction(file(rows), 'Reference', cfg());
    expect(p.rows.map(r => r.final)).toEqual(['601FIO263050064', 'KEEP-ME', '601FPIO26306A1SQ', '', 'OWN-1']);
    expect(p.rows.map(r => r.outcome)).toEqual(['extracted', 'kept', 'extracted', 'none', 'kept']);
  });
  it('override ON: a found value replaces an existing one, but nothing found never erases a reference', () => {
    const p = planExtraction(file(rows), 'Reference', cfg({ override: true }));
    expect(p.rows.map(r => r.final)).toEqual(['601FIO263050064', '601FPIO26306A0VF', '601FPIO26306A1SQ', '', 'OWN-1']);
  });
  it('the hit rate and the counts', () => {
    const p = planExtraction(file(rows), 'Reference', cfg());
    expect(p).toMatchObject({ total: 5, filled: 2, kept: 2, multi: 0 });
    expect(planExtraction(file(rows), 'Reference', cfg({ override: true })).filled).toBe(3);
  });
  it('the counts are told apart: one extracted, two kept, one nothing', () => {
    const f = file([line('TRF 601FIO263050064'), line('x', 'A1'), line('y', 'B2'), line('z')]);
    expect(planExtraction(f, 'Reference', cfg())).toMatchObject({ total: 4, filled: 1, kept: 2 });
  });
  it('the text shown in the preview is cut to the safety limit', () => {
    const p = planExtraction(file([line('x'.repeat(5000))]), 'Reference', cfg());
    expect(p.rows[0].text).toHaveLength(1000);
  });
  it('lines with several candidates are counted', () => {
    const p = planExtraction(file([line('601AAAAAAAAA and 601BBBBBBBBBB')]), 'Reference', cfg());
    expect(p.multi).toBe(1);
    expect(p.rows[0].candidates).toHaveLength(2);
  });
  it('without a reference column every line counts as empty', () => {
    expect(planExtraction(file(rows), null, cfg()).filled).toBe(3);
  });
  it('searches one column, or every column of the line', () => {
    const r = [{ Date: '2026-11-01', Description: 'no ref here', Reference: '', Amount: '5', Memo: 'see 601FIO263050064' }];
    const f = file(r, ['Date', 'Description', 'Reference', 'Amount', 'Memo']);
    expect(planExtraction(f, 'Reference', cfg({ source: 'Description' })).filled).toBe(0);
    expect(planExtraction(f, 'Reference', cfg({ source: 'Memo' })).filled).toBe(1);
    expect(planExtraction(f, 'Reference', cfg({ source: null })).filled).toBe(1);
  });
  it('only the first 1000 characters of a text are searched', () => {
    const long = `${'x '.repeat(500)}601FIO263050064`;
    expect(planExtraction(file([line(long)]), 'Reference', cfg()).filled).toBe(0);
  });
  it('the preview is the first 20 lines', () => {
    const many = Array.from({ length: 45 }, (_, i) => line(`TRF 601FIO26305${String(i).padStart(4, '0')}`));
    const p = planExtraction(file(many), 'Reference', cfg());
    expect(PREVIEW_LINES).toBe(20);
    expect(previewRows(p)).toHaveLength(20);
    expect(p.total).toBe(45);
  });
});

describe('applyExtraction: a copy with one extra column', () => {
  const rows = [line('TRF 601FIO263050064'), line('plain', 'OWN-1')];
  const f: ParsedCsv = { ...file(rows), source: 'mt940', account: 'BH00BBKU', closingBalance: 5 };
  const plan = planExtraction(f, 'Reference', cfg());
  const out = applyExtraction(f, plan);

  it('adds the column once, at the end', () => {
    expect(out.headers).toEqual([...f.headers, EXTRACTED_COLUMN]);
    expect(out.rows.map(r => r[EXTRACTED_COLUMN])).toEqual(['601FIO263050064', 'OWN-1']);
  });
  it('leaves every original cell and the original file untouched', () => {
    expect(out.rows.map(r => r['Reference'])).toEqual(['', 'OWN-1']);
    expect(f.rows[0][EXTRACTED_COLUMN]).toBeUndefined();
    expect(f.headers).not.toContain(EXTRACTED_COLUMN);
  });
  it('keeps what else the file carries', () => {
    expect(out).toMatchObject({ source: 'mt940', account: 'BH00BBKU', closingBalance: 5 });
  });
  it('applying again to the copy does not add a second column', () => {
    expect(applyExtraction(out, planExtraction(out, 'Reference', cfg())).headers.filter(h => h === EXTRACTED_COLUMN)).toHaveLength(1);
  });
});

describe('guessTextColumn / isBlankReference / lookupValues', () => {
  it('finds the description column by its name', () => {
    expect(guessTextColumn(['Date', 'Narration', 'Amount'])).toBe('Narration');
    expect(guessTextColumn(['Date', 'Transaction Details', 'Amount'])).toBe('Transaction Details');
    expect(guessTextColumn(['Date', 'Amount'])).toBeNull();
  });
  it.each([['', true], ['  ', true], ['-', true], ['N/A', true], ['nonref', true], ['NONE', true], ['R-1', false], ['NONREF-1', false], ['—', true], ['..', true], ['_ _', true]])('blank? %j -> %s', (v, expected) => {
    expect(isBlankReference(v)).toBe(expected);
  });
  it('the lookup list: trimmed, non-empty, each value once', () => {
    expect(lookupValues([{ R: ' A1 ' }, { R: '' }, { R: 'A1' }, { R: 'B2' }, { X: 'no column' }], 'R')).toEqual(['A1', 'B2']);
  });
  it('is capped so one Run cannot send an unbounded list', () => {
    const many = Array.from({ length: MAX_REFERENCE_LOOKUPS + 500 }, (_, i) => ({ R: `REF${i}` }));
    expect(lookupValues(many, 'R')).toHaveLength(MAX_REFERENCE_LOOKUPS);
  });
});

describe('end to end: a line with an EMPTY reference now matches by the extracted reference', () => {
  const statement = file([
    line('Ordinary Transfer - Fawri FROM:BH96BBKU00100000332607 601FIO263050064', ''),
    line('Ordinary Transfer - FawriPlus PHONE 97333351990 601FPIO26306A0VF', ''),
    line('monthly charge', ''),
  ]);
  const books: CsvRow[] = [
    { Reference: '601FIO263050064', Amount: '5.000', Date: '2026-11-01' },
    { Reference: '601FPIO26306A0VF', Amount: '5.000', Date: '2026-11-01' },
    { Reference: 'UNRELATED', Amount: '5.000', Date: '2026-11-01' },
  ];
  const map = (col: string) => ({ referenceCol: col, amountCol: 'Amount', dateCol: 'Date' });
  const books1 = { referenceCol: 'Reference', amountCol: 'Amount', dateCol: 'Date' };

  it('before: nothing matches by reference', () => {
    const r = reconcile(statement.rows, books, map('Reference'), books1, 'reference', 0, 0);
    expect(r.matched).toHaveLength(0);
  });
  it('after: the two lines with a reference in their text match their ledger rows', () => {
    const extracted = applyExtraction(statement, planExtraction(statement, 'Reference', cfg({ source: 'Description' })));
    const r = reconcile(extracted.rows, books, map(EXTRACTED_COLUMN), books1, 'reference', 0, 0);
    expect(r.matched.map(m => m.file2['Reference']).sort()).toEqual(['601FIO263050064', '601FPIO26306A0VF']);
    expect(r.unmatchedFile1).toHaveLength(1);                       // "monthly charge"
    expect(r.unmatchedFile2.map(x => x['Reference'])).toEqual(['UNRELATED']);
  });
  it('the match is still EXACT: a reference that only contains the ledger value does not match', () => {
    const f = file([line('x 601FIO263050064X', '')]);
    const out = applyExtraction(f, planExtraction(f, 'Reference', cfg({ mode: 'regex', pattern: '601FIO\\w+' })));
    const r = reconcile(out.rows, books, map(EXTRACTED_COLUMN), books1, 'reference', 0, 0);
    expect(r.matched).toHaveLength(0);
  });
});
