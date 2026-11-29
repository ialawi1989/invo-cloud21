import { describe, it, expect } from 'vitest';

import { isMt940, parseMt940 } from './file-reconciliation-mt940';
import { parseReconciliationFile } from './file-reconciliation-csv';

/** Three statements, 12 lines. NOTE: generated from the CSV conversion, not produced by the bank —
 *  the `:86:` layout has not been verified against a real BBK file. */
const SAMPLE = [
  ':20:STMT20261101', ':25:BH00BBKU00100000000000', ':28C:00001/001', ':60F:C261031BHD0,000',
  ':61:2611011101C129,096NTRFNONREF//601FIO263050064',
  ':86:Ordinary Transfer - Fawri', 'FROM:BH96BBKU00100000332607', 'TBS2610312890595 CrediMax BSC Closed-CL',
  ':61:2611011101C42,900NTRFNONREF//601FPIO263056596',
  ':86:Ordinary Transfer - FawriPlus', 'FROM:BH85ALSA00738848150030', 'ALS103KAP004UGBP PHONE 97333351990',
  ':61:2611011101C132,000NTRFNONREF//601FPIO263056927',
  ':86:Ordinary Transfer - FawriPlus', 'FROM:BH39BBKU00100000135947', 'BPA2611018993219 PHONE 97336322224',
  ':61:2611011101C16,137NTRFNONREF//601FIO263050732',
  ':86:Ordinary Transfer - Fawri', 'FROM:BH96BBKU00100000332607', 'TBS2611012916103 CrediMax BSC Closed-CL',
  ':62F:C261101BHD320,133', '-',
  ':20:STMT20261102', ':25:BH00BBKU00100000000000', ':28C:00002/001', ':60F:C261101BHD320,133',
  ':61:2611021102C99,900NTRFNONREF//601FPIO263062533',
  ':86:Ordinary Transfer - FawriPlus', 'FROM:BH94ALSA00336230100100', 'ALS103KAQ004ZSZG PHONE 97333988828',
  ':61:2611021102C11,000NTRFNONREF//601FPIO263067268',
  ':86:Ordinary Transfer - FawriPlus', 'FROM:BH85ALSA00340621150000', 'ALS103KAQ0051873 PHONE 97333701106',
  ':61:2611021102C11,000NTRFNONREF//601FPIO263068089',
  ':86:Ordinary Transfer - FawriPlus', 'FROM:BH66BBKU00200003450431', 'BPA2611029308686 PHONE 97339143338',
  ':61:2611021102C27,500NTRFNONREF//601FPIO26306A0VF',
  ':86:Ordinary Transfer - FawriPlus', 'FROM:BH08ALSA00631682150030', 'ALS103KAQ0052LLL PHONE 97336361866',
  ':61:2611021102C192,500NTRFNONREF//601FPIO26306A1SQ',
  ':86:Ordinary Transfer - FawriPlus', 'FROM:BH59BBKU00200003778223', 'BPA2611029375463 PHONE 97336705234',
  ':61:2611021102C11,000NTRFNONREF//601FPIO26306A2RO',
  ':86:Ordinary Transfer - FawriPlus', 'FROM:BH11AUBB00009160378060', 'AUB103KAQ003R1OW PHONE 97337262525',
  ':61:2611021102D100,000NTRFNONREF//601OOFP263060747',
  ':86:Ordinary Transfer - FawriPlus', 'TO:BH98ALSA00179269150000', 'FIBCHLKAQ000RAPW',
  ':62F:C261102BHD573,033', '-',
  ':20:STMT20261103', ':25:BH00BBKU00100000000000', ':28C:00003/001', ':60F:C261102BHD573,033',
  ':61:2611031103C99,000NTRFNONREF//601FPIO263072876',
  ':86:Ordinary Transfer - FawriPlus', 'FROM:BH24BIBB00100001324148', 'BIB103KAR001MD9W PHONE 97334223258',
  ':62F:C261103BHD672,033', '-',
].join('\r\n');

/** A one-statement message around the given `:61:`/`:86:` lines. */
const stmt = (body: string[], opening = ':60F:C261201BHD0,000', closing?: string): string =>
  [':20:T', ':25:BH11TEST00000000000001', opening, ...body, ...(closing ? [closing] : []), '-'].join('\n');

describe('parseMt940', () => {
  it('detects MT940 by its first line, with or without a SWIFT envelope and BOM', () => {
    expect(isMt940(':20:X\n:61:...')).toBe(true);
    expect(isMt940('﻿\n\n:20:X')).toBe(true);
    expect(isMt940('{1:F01BBKUBHBMAXXX0000000000}{2:O9400000}{4:\n:20:X')).toBe(true);
    expect(isMt940('Date,Amount\n2026-01-01,5')).toBe(false);
  });

  it('end to end: 12 lines, credits 772.033, debits 100.000, same rows as the CSV conversion', () => {
    const r = parseMt940(SAMPLE);
    expect(r.headers).toEqual(['Transaction Date', 'Value Date', 'Description', 'Debit', 'Credit', 'Reference',
      'Payment_Method', 'Counterparty_IBAN', 'Direction', 'Currency', 'Bank_Account']);
    expect(r.rows.length).toBe(12);
    expect(r.warnings).toEqual([]);                       // all three balance checks pass

    const sum = (col: string) => r.rows.reduce((s, x) => s + (Number(x[col]) || 0), 0);
    expect(sum('Credit').toFixed(3)).toBe('772.033');
    expect(sum('Debit').toFixed(3)).toBe('100.000');

    expect(r.rows.map(x => [x['Transaction Date'], x['Reference'], x['Debit'], x['Credit'], x['Payment_Method'], x['Counterparty_IBAN'], x['Direction']]))
      .toEqual([
        ['2026-11-01', '601FIO263050064',  '', '129.096', 'Fawri',     'BH96BBKU00100000332607', 'IN'],
        ['2026-11-01', '601FPIO263056596', '', '42.900',  'FawriPlus', 'BH85ALSA00738848150030', 'IN'],
        ['2026-11-01', '601FPIO263056927', '', '132.000', 'FawriPlus', 'BH39BBKU00100000135947', 'IN'],
        ['2026-11-01', '601FIO263050732',  '', '16.137',  'Fawri',     'BH96BBKU00100000332607', 'IN'],
        ['2026-11-02', '601FPIO263062533', '', '99.900',  'FawriPlus', 'BH94ALSA00336230100100', 'IN'],
        ['2026-11-02', '601FPIO263067268', '', '11.000',  'FawriPlus', 'BH85ALSA00340621150000', 'IN'],
        ['2026-11-02', '601FPIO263068089', '', '11.000',  'FawriPlus', 'BH66BBKU00200003450431', 'IN'],
        ['2026-11-02', '601FPIO26306A0VF', '', '27.500',  'FawriPlus', 'BH08ALSA00631682150030', 'IN'],
        ['2026-11-02', '601FPIO26306A1SQ', '', '192.500', 'FawriPlus', 'BH59BBKU00200003778223', 'IN'],
        ['2026-11-02', '601FPIO26306A2RO', '', '11.000',  'FawriPlus', 'BH11AUBB00009160378060', 'IN'],
        ['2026-11-02', '601OOFP263060747', '100.000', '', 'FawriPlus', 'BH98ALSA00179269150000', 'OUT'],
        ['2026-11-03', '601FPIO263072876', '', '99.000',  'FawriPlus', 'BH24BIBB00100001324148', 'IN'],
      ]);
    expect(r.rows[0]['Description']).toBe(
      'Ordinary Transfer - Fawri FROM:BH96BBKU00100000332607 TBS2610312890595 CrediMax BSC Closed-CL');
    expect(r.rows.every(x => x['Currency'] === 'BHD' && x['Bank_Account'] === 'BH00BBKU00100000000000')).toBe(true);
    expect(r.account).toBe('BH00BBKU00100000000000');
  });

  it('reads :61: with and without the entry date', () => {
    const r = parseMt940(stmt([':61:2611201123C5,000NTRFREF1//B1', ':61:261121D6,000NTRFREF2//B2']));
    expect(r.rows.map(x => [x['Value Date'], x['Transaction Date']])).toEqual([
      ['2026-11-20', '2026-11-23'],      // entry date given
      ['2026-11-21', '2026-11-21'],      // absent: falls back to the value date
    ]);
  });

  it('rolls the entry date into the neighbouring year when the month wraps', () => {
    const r = parseMt940(stmt([':61:2612310102C1,000NTRFA//B', ':61:2601020101C1,000NTRFA//B']));
    expect(r.rows[0]['Transaction Date']).toBe('2027-01-02');   // value 31 Dec, entry 02 Jan
    expect(r.rows[1]['Transaction Date']).toBe('2026-01-01');   // value 02 Jan, entry 01 Jan: same year
    expect(r.rows[1]['Value Date']).toBe('2026-01-02');
  });

  it('puts C/D/RC/RD on the right side (reversals swap it) and sets Direction', () => {
    const r = parseMt940(stmt([
      ':61:261201C1,000NTRFA//B1', ':61:261201D2,000NTRFA//B2',
      ':61:261201RC3,000NTRFA//B3', ':61:261201RD4,000NTRFA//B4',
    ]));
    expect(r.rows.map(x => [x['Debit'], x['Credit'], x['Direction']])).toEqual([
      ['', '1.000', 'IN'],
      ['2.000', '', 'OUT'],
      ['3.000', '', 'OUT'],        // reversal of a credit
      ['', '4.000', 'IN'],         // reversal of a debit
    ]);
  });

  it('turns the decimal comma into a dot with 3 decimals, and leaves the empty side blank (not 0)', () => {
    const r = parseMt940(stmt([':61:261201C129,096NTRFA//B', ':61:261201C7,NTRFA//B', ':61:261201D10NTRFA//B']));
    expect(r.rows.map(x => x['Credit'] || x['Debit'])).toEqual(['129.096', '7.000', '10.000']);
    expect(r.rows[0]['Debit']).toBe('');
  });

  it('joins a multi-line :86: with single spaces and collapses extra spaces', () => {
    const r = parseMt940(stmt([':61:261201C1,000NTRFNONREF//B1', ':86:Line one', '  Line   two ', 'FROM:BH96BBKU00100000332607']));
    expect(r.rows[0]['Description']).toBe('Line one Line two FROM:BH96BBKU00100000332607');
  });

  it('never uses NONREF / NONE as the Reference; prefers the 601 code, then // bank ref, then customer ref', () => {
    const r = parseMt940(stmt([
      ':61:261201C1,000NTRFNONREF//NONE',                 // nothing usable
      ':61:261201C1,000NTRFNONREF//BANK1',                // bank reference
      ':61:261201C1,000NTRFCUST9',                        // customer reference only
      ':61:261201C1,000NTRFCUST9//BANK2', ':86:paid 601FIO263050064 thanks',   // 601 code wins
    ]));
    expect(r.rows.map(x => x['Reference'])).toEqual(['', 'BANK1', 'CUST9', '601FIO263050064']);
  });

  it('extracts reference, IBAN and channel from ?NN sub-fields too', () => {
    const r = parseMt940(stmt([':61:261201D1,000NTRFNONREF//NONE',
      ':86:020?20Ordinary Transfer - Fawri?21601FIO263050064?32TO:BH98ALSA00179269150000']));
    expect(r.rows[0]['Reference']).toBe('601FIO263050064');
    expect(r.rows[0]['Counterparty_IBAN']).toBe('BH98ALSA00179269150000');
    expect(r.rows[0]['Payment_Method']).toBe('Fawri');
  });

  it('names the payment method from the type code when there is no channel', () => {
    const r = parseMt940(stmt([':61:261201D1,000NCHKA//B', ':61:261201D1,000NTRFA//B', ':61:261201D1,000NMSCA//B']));
    expect(r.rows.map(x => x['Payment_Method'])).toEqual(['Cheque', 'Transfer', 'MSC']);
  });

  it('warns when opening + credits − debits is not the closing balance, and passes when it is', () => {
    const bad = parseMt940(stmt([':61:261201C10,000NTRFA//B'], ':60F:C261201BHD0,000', ':62F:C261201BHD99,000'));
    expect(bad.warnings).toEqual([{ key: 'BANKING_OVERVIEW.FILE_RECONCILIATION.MT940_BALANCE_MISMATCH',
      params: { statement: 'T', expected: '99.000', actual: '10.000' } }]);
    const ok = parseMt940(stmt([':61:261201C10,000NTRFA//B'], ':60F:C261201BHD0,000', ':62F:C261201BHD10,000'));
    expect(ok.warnings).toEqual([]);
  });

  it('warns about a gap between one closing and the next opening balance', () => {
    const two = [
      ':20:A', ':60F:C261101BHD0,000', ':61:261101C10,000NTRFA//B', ':62F:C261101BHD10,000', '-',
      ':20:B', ':60F:C261102BHD50,000', ':61:261102C1,000NTRFA//B', ':62F:C261102BHD51,000', '-',
    ].join('\n');
    expect(parseMt940(two).warnings!.map(w => w.key)).toEqual(['BANKING_OVERVIEW.FILE_RECONCILIATION.MT940_BALANCE_GAP']);
  });

  it('keeps two statements in one file in order', () => {
    const r = parseMt940(SAMPLE);
    expect(r.rows[0]['Reference']).toBe('601FIO263050064');
    expect(r.rows[4]['Transaction Date']).toBe('2026-11-02');
    expect(r.rows[11]['Reference']).toBe('601FPIO263072876');
  });

  it('skips an unreadable :61: line and reports its line number', () => {
    const r = parseMt940([':20:T', ':60F:C261201BHD0,000', ':61:261201X1,000NTRFA//B', ':61:261201C1,000NTRFA//B', '-'].join('\n'));
    expect(r.rows.length).toBe(1);
    expect(r.warnings).toEqual([{ key: 'BANKING_OVERVIEW.FILE_RECONCILIATION.MT940_LINE_SKIPPED', params: { line: 3 } }]);
  });

  it('warns when :25: is not the selected account, only when an IBAN is supplied', () => {
    const text = stmt([':61:261201C1,000NTRFA//B']);
    expect(parseMt940(text).warnings).toEqual([]);
    expect(parseMt940(text, { expectedIban: 'BH11TEST00000000000001' }).warnings).toEqual([]);
    expect(parseMt940(text, { expectedIban: 'BH99OTHER0000000000009' }).warnings!.map(w => w.key))
      .toEqual(['BANKING_OVERVIEW.FILE_RECONCILIATION.MT940_ACCOUNT_MISMATCH']);
  });

  it('handles the SWIFT envelope, \\n / \\r\\n and a BOM', () => {
    const body = [':20:E', ':60F:C261201BHD0,000', ':61:261201C1,000NTRFA//B1', ':62F:C261201BHD1,000'].join('\r\n');
    const wrapped = `﻿{1:F01BBKUBHBMAXXX0000000000}{2:O9400000000000BBKUBHBMXXXX}{3:{108:REF}}{4:\r\n${body}\r\n-}`;
    const r = parseMt940(wrapped);
    expect(r.rows.length).toBe(1);
    expect(r.warnings).toEqual([]);
  });

  it('returns no columns for text with no statement lines (the screens then show "empty file")', () => {
    expect(parseMt940(':20:T\n:60F:C261201BHD0,000\n-').headers).toEqual([]);
  });

  it('is picked by parseReconciliationFile for .sta files and for a .txt that starts with :20:', async () => {
    const sta = await parseReconciliationFile(new File([SAMPLE], 'statement.sta'));
    const txt = await parseReconciliationFile(new File([SAMPLE], 'New Text Document.txt'));
    const csv = await parseReconciliationFile(new File(['Date,Amount\n2026-01-01,5\n'], 'plain.txt'));
    expect(sta.source).toBe('mt940');
    expect(txt.rows.length).toBe(12);
    expect(csv.source).toBeUndefined();
    expect(csv.headers).toEqual(['Date', 'Amount']);
  });
});
