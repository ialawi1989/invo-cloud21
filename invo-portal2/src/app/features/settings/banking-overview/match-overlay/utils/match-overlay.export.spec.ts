import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';

import {
  CSV_BOM, CSV_COLUMNS, ColId, ExportSheet, ExportSource, FeeState, buildExport, buildWorkbook, canExport, exportFileName, isoDay,
  plainNumber, safeText, sheetNames, toCsv,
} from './match-overlay.export';
import { LedgerLine, MatchGroup, OverlayInfo, Side, StatementLine } from '../models/match-overlay.types';

const t = (k: string) => k.split('.').pop()!;           // "BANKING_OVERVIEW.EXPORT.ORIGIN_MANUAL" -> "ORIGIN_MANUAL"
const headerOf = (c: ColId) => `H_${c}`;

const S = (key: string, minor: number, side: Side | null = 'credit', over: Partial<StatementLine> = {}): StatementLine =>
  ({ key, row: { k: key }, side, minor, dateIso: '2026-11-05', reference: `ref-${key}`, description: `desc ${key}`, ...over });
const L = (key: string, minor: number, side: Side = 'debit', over: Partial<LedgerLine> = {}): LedgerLine =>
  ({ key, row: { k: key }, side, minor, dateIso: '2026-11-05', reference: `lref-${key}`, description: `ldesc ${key}`, taggedElsewhere: false, ...over });

const group = (id: string, origin: MatchGroup['origin'], st: StatementLine[], lg: LedgerLine[], over: Partial<MatchGroup> = {}): MatchGroup => {
  const sTotal = st.reduce((n, x) => n + x.minor, 0);
  const lTotal = lg.reduce((n, x) => n + x.minor, 0);
  return {
    id, origin, shape: st.length === 1 && lg.length === 1 ? '1:1' : st.length === 1 ? '1:n' : 'n:1', statement: st.map(x => x.key), ledger: lg.map(x => x.key),
    statementTotal: sTotal, ledgerTotal: lTotal, difference: sTotal - lTotal, statementSide: st[0].side, ledgerSide: lg[0].side, fee: 0,
    matchedBy: origin === 'engine' ? 'amount-date' : null, sideMismatch: false, taggedElsewhere: false, unsigned: false, ...over,
  };
};

interface World { groups: MatchGroup[]; stmts: StatementLine[]; ledgs: LedgerLine[]; unS: StatementLine[]; unL: LedgerLine[]; fee?: Record<string, FeeState> }
const make = (w: World, dp = 3) => {
  const info: OverlayInfo = { idle: false, groups: w.groups, manualGroups: 0, stale: 0, vetoed: 0, mismatched: 0, feeGroups: 0, dismissed: 0, unsigned: false };
  const sBy = new Map([...w.stmts, ...w.unS].map(x => [x.key, x] as const));
  const lBy = new Map([...w.ledgs, ...w.unL].map(x => [x.key, x] as const));
  const source: ExportSource = {
    info, afterDecimal: dp, feeTolerance: 0.5,
    statementLine: k => sBy.get(k) ?? null, ledgerLine: k => lBy.get(k) ?? null,
    statementKeyOf: r => (r as { k: string }).k, ledgerKeyOf: r => (r as { k: string }).k,
    feeState: id => w.fee?.[id] ?? null,
  };
  const result = {
    matched: w.groups.flatMap(g => g.statement.flatMap(s => g.ledger.map(l => ({ file1: sBy.get(s)!.row, file2: lBy.get(l)!.row, matchedBy: 'amount-date' as const })))),
    unmatchedFile1: w.unS.map(x => x.row), unmatchedFile2: w.unL.map(x => x.row),
  };
  const meta = { fileName: 'stmt.csv', accountName: 'Main bank', from: '2026-11-01', to: '2026-11-30', method: 'amount-date', tolerance: 0.1, dateWindow: 2 };
  return { source, result, meta, build: (now = new Date('2026-11-30T10:00:00Z')) => buildExport({ result, source, meta, t, now }) };
};

const e1 = S('e1', 50000);
const el1 = L('el1', 50000);
const m1 = S('m1', 30000, 'debit');
const ml1 = L('ml1', 31000, 'credit');
const f1 = S('f1', 99500);
const fl1 = L('fl1', 100000);
const g1 = S('g1', 200000);
const gl1 = L('gl1', 120000);
const gl2 = L('gl2', 80000);
const n1 = S('n1', 7777);
const nl1 = L('nl1', 8888, 'credit');

const WORLD: World = {
  groups: [
    group('G-engine', 'engine', [e1], [el1]),
    group('G-manual', 'manual', [m1], [ml1]),
    group('G-fee', 'fee', [f1], [fl1], { fee: 500 }),
    group('G-sug', 'suggestion', [g1], [gl1, gl2]),
  ],
  stmts: [e1, m1, f1, g1], ledgs: [el1, ml1, fl1, gl1, gl2], unS: [n1], unL: [nl1], fee: { 'G-fee': 'booked' },
};

const sheet = (sheets: ExportSheet[], key: string) => sheets.find(s => s.key === key)!;
const numOf = (c: unknown) => (c as { num: number }).num;

describe('the five sections', () => {
  const sheets = make(WORLD).build();

  it('are Matched, Unmatched statement, Unmatched ledger, Differences, Summary, in that order', () => {
    expect(sheets.map(s => s.key)).toEqual(['matched', 'unmatchedStatement', 'unmatchedLedger', 'differences', 'summary']);
  });

  it('Matched: one row per statement-ledger link, with every group origin', () => {
    const rows = sheet(sheets, 'matched').rows;
    expect(rows).toHaveLength(5);                                                   // 1 + 1 + 1 + 2 links
    expect(new Set(rows.map(r => r.origin))).toEqual(new Set(['ORIGIN_ENGINE', 'ORIGIN_MANUAL', 'ORIGIN_FEE', 'ORIGIN_SUGGESTION']));
    expect(rows[0]).toMatchObject({ group: 'G-engine', matchedBy: 'amount-date', sRef: 'ref-e1', lRef: 'lref-el1', sSide: 'STATEMENT_CREDIT', lSide: 'LEDGER_DEBIT' });
    expect(rows[1]).toMatchObject({ group: 'G-manual', sSide: 'STATEMENT_DEBIT', lSide: 'LEDGER_CREDIT' });
    expect(numOf(rows[0].sAmount)).toBe(50);
    expect(numOf(rows[0].lAmount)).toBe(50);
  });

  it('a 1:n group keeps the statement line and the difference on its FIRST row only (no double counting)', () => {
    const rows = sheet(sheets, 'matched').rows.filter(r => r.group === 'G-sug');
    expect(rows).toHaveLength(2);
    expect(rows[0].sRef).toBe('ref-g1');
    expect(rows[1].sRef).toBeUndefined();
    expect(rows[1].sAmount).toBeUndefined();
    expect(numOf(rows[0].lAmount) + numOf(rows[1].lAmount)).toBe(200);
    expect(numOf(rows[0].difference)).toBe(0);
    expect(rows[1].difference).toBeNull();
  });

  it('an n:1 group keeps the ledger row on its first row only', () => {
    const a = S('na', 60000);
    const b = S('nb', 40000);
    const l = L('nl', 100000);
    const rows = sheet(make({ groups: [group('G-n1', 'manual', [a, b], [l])], stmts: [a, b], ledgs: [l], unS: [], unL: [] }).build(), 'matched').rows;
    expect(rows).toHaveLength(2);
    expect(rows.map(r => r.sRef)).toEqual(['ref-na', 'ref-nb']);
    expect(rows[0].lRef).toBe('lref-nl');
    expect(rows[1].lRef).toBeUndefined();
  });

  it('Unmatched sections hold every unmatched row and only that side\'s columns', () => {
    expect(sheet(sheets, 'unmatchedStatement').rows).toHaveLength(1);
    expect(sheet(sheets, 'unmatchedStatement').columns).toEqual(['sDate', 'sRef', 'sDesc', 'sSide', 'sAmount']);
    expect(sheet(sheets, 'unmatchedStatement').rows[0]).toMatchObject({ sRef: 'ref-n1' });
    expect(numOf(sheet(sheets, 'unmatchedStatement').rows[0].sAmount)).toBe(7.777);
    expect(sheet(sheets, 'unmatchedLedger').rows[0]).toMatchObject({ lRef: 'lref-nl1', lSide: 'LEDGER_CREDIT' });
    expect(numOf(sheet(sheets, 'unmatchedLedger').rows[0].lAmount)).toBe(8.888);
  });

  it('Differences: exactly the groups with a nonzero difference, signed, with the fee entry state when known', () => {
    const rows = sheet(sheets, 'differences').rows;
    expect(rows.map(r => r.group)).toEqual(['G-manual', 'G-fee']);
    expect(numOf(rows[0].difference)).toBe(-1);
    expect(numOf(rows[1].difference)).toBe(-0.5);
    expect(rows[1].fee).toBe('FEE_BOOKED');
    expect(rows[0].fee).toBe('');
  });

  it('a fee group with no known state leaves the state empty', () => {
    const rows = sheet(make({ ...WORLD, fee: {} }).build(), 'differences').rows;
    expect(rows.find(r => r.group === 'G-fee')!.fee).toBe('');
  });

  it('Summary: counts, totals per side counted once per group, tolerances, file, account, range, timestamp', () => {
    const items = new Map(sheet(sheets, 'summary').rows.map(r => [r.item as string, r.value]));
    const v = (k: string) => items.get(k);
    expect(v('FILE')).toBe('stmt.csv');
    expect(v('ACCOUNT')).toBe('Main bank');
    expect(v('PERIOD_FROM')).toBe('2026-11-01');
    expect(v('PERIOD_TO')).toBe('2026-11-30');
    expect(v('GENERATED_AT')).toBe('2026-11-30T10:00:00.000Z');
    expect(numOf(v('TOLERANCE'))).toBe(0.1);
    expect(numOf(v('FEE_TOLERANCE'))).toBe(0.5);
    expect(numOf(v('DATE_WINDOW'))).toBe(2);
    expect(numOf(v('GROUPS'))).toBe(4);
    expect(numOf(v('LINKS'))).toBe(5);
    expect(numOf(v('STATEMENT_LINES'))).toBe(5);                                   // 4 matched + 1 unmatched
    expect(numOf(v('LEDGER_ROWS'))).toBe(6);                                       // 5 matched + 1 unmatched
    expect(numOf(v('UNMATCHED_STATEMENT'))).toBe(1);
    expect(numOf(v('UNMATCHED_LEDGER'))).toBe(1);
    expect(numOf(v('GROUPS_SUGGESTION'))).toBe(1);
    expect(numOf(v('DIFFERENCES'))).toBe(2);
    expect(numOf(v('DIFFERENCE_TOTAL'))).toBe(-1.5);
  });

  it('Summary totals: the 1:n statement line is counted ONCE (not once per link)', () => {
    const rows = sheet(sheets, 'summary').rows;
    const total = (suffix: string) => numOf(rows.find(r => (r.item as string) === `TOTAL_MATCHED: ${suffix}`)!.value);
    expect(total('STATEMENT_CREDIT')).toBe(50 + 99.5 + 200);                       // e1 + f1 + g1, not g1 twice
    expect(total('STATEMENT_DEBIT')).toBe(30);
    expect(total('LEDGER_DEBIT')).toBe(50 + 100 + 120 + 80);                       // el1 + fl1 + gl1 + gl2
    expect(total('LEDGER_CREDIT')).toBe(31);
  });

  it('Summary unmatched totals per side', () => {
    const rows = sheet(sheets, 'summary').rows;
    expect(numOf(rows.find(r => (r.item as string) === 'TOTAL_UNMATCHED: STATEMENT_CREDIT')!.value)).toBe(7.777);
    expect(numOf(rows.find(r => (r.item as string) === 'TOTAL_UNMATCHED: LEDGER_CREDIT')!.value)).toBe(8.888);
  });

  it('a statement line with no side is named, not hidden', () => {
    const u = S('u1', 5000, null);
    const rows = sheet(make({ groups: [], stmts: [], ledgs: [], unS: [u], unL: [] }).build(), 'unmatchedStatement').rows;
    expect(rows[0].sSide).toBe('STATEMENT_NONE');
  });
});

describe('CSV', () => {
  const textSheet = (cells: string[]): ExportSheet => ({ key: 'matched', name: 'Matched', columns: ['sDesc'], rows: cells.map(c => ({ sDesc: c })) });
  const csv = (cells: string[]) => toCsv([textSheet(cells)], headerOf, 'Section');
  const lines = (text: string) => text.slice(1).split('\r\n');

  it('starts with the UTF-8 byte order mark (EF BB BF)', () => {
    const bytes = new TextEncoder().encode(csv(['a']));
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(CSV_BOM).toBe('﻿');
  });

  it('quotes a field with a comma, a quote, a newline or a carriage return, and doubles the quotes', () => {
    const text = csv(['a,b', 'say "hi"', 'two\nlines', 'cr\rhere', 'plain']);
    expect(text).toContain('"a,b"');
    expect(text).toContain('"say ""hi"""');
    expect(text).toContain('"two\nlines"');
    expect(text).toContain('"cr\rhere"');
    expect(text).toMatch(/,plain,/);                                                // an ordinary field is not quoted
    expect(text).not.toContain('"plain"');
  });

  it('has the same number of columns on every row, and CRLF line ends', () => {
    const rows = lines(csv(['x', 'y']));
    expect(rows[0].split(',')).toHaveLength(CSV_COLUMNS.length);
    expect(rows[1].split(',')).toHaveLength(CSV_COLUMNS.length);
  });

  it.each(['=1+1', '+1', '-1+2', '@SUM(A1)', '\t=1', '\r=1'])('a text beginning with %j gets a leading apostrophe', raw => {
    expect(safeText(raw)).toBe(`'${raw}`);
    expect(csv([raw])).toContain(`'${raw}`);
  });

  it('a text that only CONTAINS those characters is left alone', () => {
    for (const ok of ['a=b', 'x+y', 'ab-cd', 'me@home', 'plain', '']) expect(safeText(ok)).toBe(ok);
  });

  it('numbers are real numbers: plain text with the decimals, a negative stays numeric and is NOT prefixed', () => {
    const sheetN: ExportSheet = { key: 'matched', name: 'M', columns: ['sAmount', 'difference'], rows: [{ sAmount: { num: -5, dp: 3 }, difference: { num: 1234.5, dp: 3 } }] };
    const text = toCsv([sheetN], headerOf, 'Section');
    const row = lines(text)[1].split(',');
    expect(row[CSV_COLUMNS.indexOf('sAmount')]).toBe('-5.000');
    expect(row[CSV_COLUMNS.indexOf('difference')]).toBe('1234.500');
    expect(text).not.toContain("'-5");
    expect(plainNumber({ num: -0, dp: 3 })).toBe('0.000');
    expect(plainNumber({ num: 3, dp: 0 })).toBe('3');
  });

  it('Arabic text survives the UTF-8 round trip', () => {
    const ar = 'كشف الحساب، فرق الرسوم "بنكية"';
    const bytes = new TextEncoder().encode(csv([ar]));
    const back = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
    expect(back.charCodeAt(0)).toBe(0xfeff);
    expect(back).toContain('"كشف الحساب، فرق الرسوم ""بنكية"""');
  });

  it('every section is in the one file, named in the Section column', () => {
    const sheets = make(WORLD).build();
    const text = toCsv(sheets, headerOf, 'Section');
    for (const s of sheets) expect(text).toContain(s.name);
    expect(lines(text)[0].split(',')[0]).toBe('Section');
  });

  it('a hostile bank description is neutralised in the real build', () => {
    const bad = S('bad', 1000, 'credit', { description: '=HYPERLINK("http://x","y")', reference: '@cmd' });
    const text = toCsv(make({ groups: [], stmts: [], ledgs: [], unS: [bad], unL: [] }).build(), headerOf, 'Section');
    expect(text).toContain(`"'=HYPERLINK(""http://x"",""y"")"`);
    expect(text).toContain("'@cmd");
  });
});

describe('Excel workbook', () => {
  const sheets = make(WORLD).build();
  const wb = buildWorkbook(XLSX as never, sheets, headerOf) as XLSX.WorkBook;

  it('has the five sheets, named after the sections', () => {
    expect(wb.SheetNames).toHaveLength(5);
    expect(wb.SheetNames).toEqual(sheets.map(s => s.name));
  });

  it('writes a header row, real numbers (typed n, with the decimals format) and text', () => {
    const ws = wb.Sheets[wb.SheetNames[0]];
    expect(ws['A1'].v).toBe('H_group');
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
    expect(rows).toHaveLength(6);                                                   // header + 5 links
    const amountCell = ws['H2'];
    expect(amountCell.t).toBe('n');
    expect(amountCell.v).toBe(50);
    expect(amountCell.z).toBe('0.000');
  });

  it('a negative number is numeric and unprefixed; hostile text is prefixed', () => {
    const w = buildWorkbook(XLSX as never, [{ key: 'matched', name: 'M', columns: ['sDesc', 'difference'], rows: [{ sDesc: '=cmd', difference: { num: -2.5, dp: 3 } }] }], headerOf) as XLSX.WorkBook;
    const ws = w.Sheets['M'];
    expect(ws['A2'].v).toBe("'=cmd");
    expect(ws['B2'].t).toBe('n');
    expect(ws['B2'].v).toBe(-2.5);
  });

  it('survives a write and a read back (the file is a valid xlsx with the five sheets)', () => {
    const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const back = XLSX.read(bytes, { type: 'array' });
    expect(back.SheetNames).toHaveLength(5);
  });

  it('sheet names are at most 31 characters, free of : \\ / ? * [ ] and unique', () => {
    const names = sheetNames(['a:b/c?d*e[f]g', 'x'.repeat(40), 'x'.repeat(40), '']);
    expect(names.every(n => n.length <= 31 && !/[:\\/?*[\]]/.test(n))).toBe(true);
    expect(new Set(names.map(n => n.toLowerCase())).size).toBe(4);
  });
});

describe('file name', () => {
  const now = new Date(2026, 10, 3, 9, 0, 0);

  it('is reconciliation-<account>-<yyyy-MM-dd>.<ext>', () => {
    expect(exportFileName({ accountName: 'Main bank', fileName: 'x.csv' }, 'csv', now)).toBe('reconciliation-Main-bank-2026-11-03.csv');
    expect(exportFileName({ accountName: 'Main bank', fileName: 'x.csv' }, 'xlsx', now)).toBe('reconciliation-Main-bank-2026-11-03.xlsx');
  });

  it('uses the file name (without its extension) when there is no account', () => {
    expect(exportFileName({ accountName: '', fileName: 'Nov statement.csv' }, 'csv', now)).toBe('reconciliation-Nov-statement-2026-11-03.csv');
  });

  it('removes every character a file system rejects', () => {
    const name = exportFileName({ accountName: 'a\\b/c:d*e?f"g<h>i|j\u0001k', fileName: '' }, 'csv', now);
    expect(name).toBe('reconciliation-a-b-c-d-e-f-g-h-i-j-k-2026-11-03.csv');
    expect(name).not.toMatch(/[\\/:*?"<>|\u0000-\u001f]/);
  });

  it('never ends up empty, dotted or very long', () => {
    expect(exportFileName({ accountName: '///', fileName: '' }, 'csv', now)).toBe('reconciliation-statement-2026-11-03.csv');
    expect(exportFileName({ accountName: '..', fileName: '' }, 'csv', now)).toBe('reconciliation-statement-2026-11-03.csv');
    expect(exportFileName({ accountName: 'x'.repeat(300), fileName: '' }, 'csv', now).length).toBeLessThan(120);
  });

  it('keeps Arabic account names', () => {
    expect(exportFileName({ accountName: 'البنك الأهلي', fileName: '' }, 'csv', now)).toBe('reconciliation-البنك-الأهلي-2026-11-03.csv');
  });

  it('isoDay formats a local date', () => {
    expect(isoDay(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(isoDay(null)).toBe('');
  });
});

describe('when the export is available', () => {
  const info = (idle: boolean): OverlayInfo => ({ idle, groups: [], manualGroups: 0, stale: 0, vetoed: 0, mismatched: 0, feeGroups: 0, dismissed: 0, unsigned: false });
  const r = { matched: [], unmatchedFile1: [], unmatchedFile2: [] };

  it('only with a live overlay and a result', () => {
    expect(canExport(info(false), r)).toBe(true);
    expect(canExport(info(true), r)).toBe(false);                                    // the Date order is undecided
    expect(canExport(null, r)).toBe(false);
    expect(canExport(info(false), null)).toBe(false);
  });
});
