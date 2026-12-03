import { fromMinor, sumMinor } from './match-overlay.money';
import { CsvRow, LedgerLine, MatchGroup, OverlayInfo, ReconciliationResult, Side, StatementLine } from '../models/match-overlay.types';

// ────────────────────────────────────────────────────────────────────
// Export of the FINAL reconciliation result (engine + manual + fee + accepted suggestions) as five sections:
//   Matched | Unmatched statement | Unmatched ledger | Differences | Summary
// This file is pure: it builds the sections and serialises them (CSV text, SheetJS workbook, file name). Nothing here reads the
// network or the DOM; the download itself lives in the component.
//
// Decisions
//   - CSV: ONE file with a "Section" column over one shared column layout, because browsers block several automatic downloads at
//     once and one file can still be filtered by Section in Excel. The Excel file has the five real sheets.
//   - A group of 1:n or n:1 is written one row per statement-ledger link, but the side that repeats is left BLANK on the continuation
//     rows and the group's difference sits on the first row only, so adding up a column never counts a line or a difference twice.
//   - Text cells that start with = + - @ tab or CR get a leading apostrophe (the OWASP-recommended prefix). Numbers are real numbers
//     (a negative one stays numeric) and are never prefixed.
// ────────────────────────────────────────────────────────────────────

/** A number cell carries its decimals: CSV prints exactly that many, Excel formats the cell with them. */
export interface NumCell { num: number; dp: number }
export type Cell = string | null | NumCell;

export type ColId =
  | 'section' | 'group' | 'origin' | 'matchedBy'
  | 'sDate' | 'sRef' | 'sDesc' | 'sSide' | 'sAmount'
  | 'lDate' | 'lRef' | 'lDesc' | 'lSide' | 'lAmount'
  | 'difference' | 'fee' | 'item' | 'value';

/** The one column order of the CSV (and the base order of every sheet). */
export const CSV_COLUMNS: readonly ColId[] = [
  'section', 'group', 'origin', 'matchedBy',
  'sDate', 'sRef', 'sDesc', 'sSide', 'sAmount',
  'lDate', 'lRef', 'lDesc', 'lSide', 'lAmount',
  'difference', 'fee', 'item', 'value',
];

export type SheetKey = 'matched' | 'unmatchedStatement' | 'unmatchedLedger' | 'differences' | 'summary';

export interface ExportSheet {
  key: SheetKey;
  /** Translated section / sheet name. */
  name: string;
  columns: ColId[];
  rows: Partial<Record<ColId, Cell>>[];
}

export type FeeState = 'booked' | 'not-found' | 'unknown' | 'open';

/** What the builder reads from the overlay (a narrow view, so the builder stays pure and easy to test). */
export interface ExportSource {
  info: OverlayInfo | null;
  afterDecimal: number;
  feeTolerance: number;
  statementLine(key: string): StatementLine | null;
  ledgerLine(key: string): LedgerLine | null;
  statementKeyOf(row: CsvRow): string | null;
  ledgerKeyOf(row: CsvRow): string | null;
  /** The state of the fee entry of a fee group; null when it is not known (no Create entry flow). */
  feeState(groupId: string): FeeState | null;
}

export interface ExportMeta {
  fileName: string;
  accountName: string;
  /** `yyyy-MM-dd` or ''. */
  from: string;
  to: string;
  /** The matching method id as the page names it. */
  method: string;
  /** Amount tolerance and bank fee tolerance in major units; the date window in days. */
  tolerance: number;
  dateWindow: number;
}

export interface ExportInput {
  result: ReconciliationResult;
  source: ExportSource;
  meta: ExportMeta;
  /** Translates an i18n key under BANKING_OVERVIEW (keys given in full). */
  t: (key: string) => string;
  now: Date;
}

const K = 'BANKING_OVERVIEW.EXPORT.';
const SIDE = 'BANKING_OVERVIEW.MATCH_OVERLAY.SIDE.';

const num = (minor: number, dp: number): NumCell => ({ num: fromMinor(minor, dp), dp });
const count = (n: number): NumCell => ({ num: n, dp: 0 });

/** True when the whole result can be exported: the overlay is live (Date order decided). */
export function canExport(info: OverlayInfo | null | undefined, result: ReconciliationResult | null | undefined): boolean {
  return !!info && !info.idle && !!result;
}

export function buildExport(input: ExportInput): ExportSheet[] {
  const { result, source, meta, t, now } = input;
  const dp = source.afterDecimal;
  const groups: MatchGroup[] = source.info?.groups ?? [];
  const sideLabel = (owner: 'statement' | 'ledger', side: Side | null) =>
    t(side === null ? `${SIDE}STATEMENT_NONE` : `${SIDE}${owner.toUpperCase()}_${side.toUpperCase()}`);
  const originLabel = (g: MatchGroup) => t(`${K}ORIGIN_${g.origin.toUpperCase()}`);
  const feeLabel = (g: MatchGroup): string => {
    if (g.origin !== 'fee') return '';
    const s = source.feeState(g.id);
    return s === null ? '' : t(`${K}FEE_${s === 'not-found' ? 'NOT_FOUND' : s.toUpperCase()}`);
  };
  const statementCells = (s: StatementLine): Partial<Record<ColId, Cell>> =>
    ({ sDate: s.dateIso ?? '', sRef: s.reference, sDesc: s.description, sSide: sideLabel('statement', s.side), sAmount: num(s.minor, dp) });
  const ledgerCells = (l: LedgerLine): Partial<Record<ColId, Cell>> =>
    ({ lDate: l.dateIso ?? '', lRef: l.reference, lDesc: l.description, lSide: sideLabel('ledger', l.side), lAmount: num(l.minor, dp) });

  // ── Matched: one row per statement-ledger link; the repeated side and the difference only on the first row of a group.
  const matched: ExportSheet['rows'] = [];
  for (const g of groups) {
    const sl = g.statement.map(k => source.statementLine(k)).filter((x): x is StatementLine => !!x);
    const ll = g.ledger.map(k => source.ledgerLine(k)).filter((x): x is LedgerLine => !!x);
    const rowsInGroup = Math.max(sl.length, ll.length);
    for (let i = 0; i < rowsInGroup; i++) {
      matched.push({
        group: g.id, origin: originLabel(g), matchedBy: g.matchedBy ?? '',
        ...(i < sl.length ? statementCells(sl[i]) : {}),
        ...(i < ll.length ? ledgerCells(ll[i]) : {}),
        difference: i === 0 ? num(g.difference, dp) : null,
        fee: i === 0 ? feeLabel(g) : '',
      });
    }
  }

  // ── Unmatched: every row the final result leaves out, in the order of the result.
  const unmatchedS = result.unmatchedFile1.map(r => source.statementKeyOf(r)).map(k => (k ? source.statementLine(k) : null)).filter((x): x is StatementLine => !!x);
  const unmatchedL = result.unmatchedFile2.map(r => source.ledgerKeyOf(r)).map(k => (k ? source.ledgerLine(k) : null)).filter((x): x is LedgerLine => !!x);

  // ── Differences: every group whose two sides do not agree, one row per group.
  const differences: ExportSheet['rows'] = groups.filter(g => g.difference !== 0).map(g => {
    const refs = (keys: string[], pick: (k: string) => { reference: string } | null) => keys.map(k => pick(k)?.reference ?? '').filter(Boolean).join(' | ');
    return {
      group: g.id, origin: originLabel(g), matchedBy: g.matchedBy ?? '',
      sRef: refs(g.statement, k => source.statementLine(k)), sSide: sideLabel('statement', g.statementSide), sAmount: num(g.statementTotal, dp),
      lRef: refs(g.ledger, k => source.ledgerLine(k)), lSide: sideLabel('ledger', g.ledgerSide), lAmount: num(g.ledgerTotal, dp),
      difference: num(g.difference, dp), fee: feeLabel(g),
    };
  });

  // ── Summary: each group counts once, however many links it has.
  const sum = (lines: readonly { minor: number }[]) => sumMinor(lines.map(l => l.minor));
  const bySide = <T extends { side: Side | null; minor: number }>(lines: readonly T[], side: Side | null) => lines.filter(l => l.side === side);
  const groupSide = (owner: 'statement' | 'ledger', side: Side | null) =>
    sumMinor(groups.filter(g => (owner === 'statement' ? g.statementSide : g.ledgerSide) === side).map(g => (owner === 'statement' ? g.statementTotal : g.ledgerTotal)));
  const items: { item: string; value: Cell }[] = [];
  const add = (key: string, value: Cell, suffix = '') => items.push({ item: t(K + key) + suffix, value });
  add('FILE', meta.fileName);
  add('ACCOUNT', meta.accountName);
  add('PERIOD_FROM', meta.from);
  add('PERIOD_TO', meta.to);
  add('GENERATED_AT', now.toISOString());
  add('METHOD', meta.method);
  add('DATE_WINDOW', count(meta.dateWindow));
  add('TOLERANCE', { num: meta.tolerance, dp });
  add('FEE_TOLERANCE', { num: source.feeTolerance, dp });
  const matchedStatementLines = groups.reduce((n, g) => n + g.statement.length, 0);
  const matchedLedgerRows = groups.reduce((n, g) => n + g.ledger.length, 0);
  add('STATEMENT_LINES', count(matchedStatementLines + unmatchedS.length));
  add('LEDGER_ROWS', count(matchedLedgerRows + unmatchedL.length));
  add('GROUPS', count(groups.length));
  for (const origin of ['engine', 'manual', 'fee', 'suggestion'] as const) add(`GROUPS_${origin.toUpperCase()}`, count(groups.filter(g => g.origin === origin).length));
  add('LINKS', count(result.matched.length));
  add('UNMATCHED_STATEMENT', count(unmatchedS.length));
  add('UNMATCHED_LEDGER', count(unmatchedL.length));
  const sideTotals = (owner: 'statement' | 'ledger', sides: (Side | null)[], total: (s: Side | null) => number, labelKey: string) => {
    for (const s of sides) add(labelKey, { num: fromMinor(total(s), dp), dp }, ': ' + sideLabel(owner, s));
  };
  sideTotals('statement', ['credit', 'debit'], s => groupSide('statement', s), 'TOTAL_MATCHED');
  if (groups.some(g => g.statementSide === null)) sideTotals('statement', [null], s => groupSide('statement', s), 'TOTAL_MATCHED');
  sideTotals('ledger', ['debit', 'credit'], s => groupSide('ledger', s), 'TOTAL_MATCHED');
  sideTotals('statement', ['credit', 'debit'], s => sum(bySide(unmatchedS, s)), 'TOTAL_UNMATCHED');
  if (unmatchedS.some(s => s.side === null)) sideTotals('statement', [null], s => sum(bySide(unmatchedS, s)), 'TOTAL_UNMATCHED');
  sideTotals('ledger', ['debit', 'credit'], s => sum(bySide(unmatchedL, s)), 'TOTAL_UNMATCHED');
  add('DIFFERENCES', count(differences.length));
  items.push({ item: t(K + 'DIFFERENCE_TOTAL'), value: { num: fromMinor(sumMinor(groups.map(g => g.difference)), dp), dp } });

  return [
    { key: 'matched', name: t(K + 'SHEET_MATCHED'), columns: ['group', 'origin', 'matchedBy', 'sDate', 'sRef', 'sDesc', 'sSide', 'sAmount', 'lDate', 'lRef', 'lDesc', 'lSide', 'lAmount', 'difference', 'fee'], rows: matched },
    { key: 'unmatchedStatement', name: t(K + 'SHEET_UNMATCHED_STATEMENT'), columns: ['sDate', 'sRef', 'sDesc', 'sSide', 'sAmount'], rows: unmatchedS.map(statementCells) },
    { key: 'unmatchedLedger', name: t(K + 'SHEET_UNMATCHED_LEDGER'), columns: ['lDate', 'lRef', 'lDesc', 'lSide', 'lAmount'], rows: unmatchedL.map(ledgerCells) },
    { key: 'differences', name: t(K + 'SHEET_DIFFERENCES'), columns: ['group', 'origin', 'matchedBy', 'sRef', 'sSide', 'sAmount', 'lRef', 'lSide', 'lAmount', 'difference', 'fee'], rows: differences },
    { key: 'summary', name: t(K + 'SHEET_SUMMARY'), columns: ['item', 'value'], rows: items },
  ];
}

// ───────────────────────────── cells, CSV, workbook, file name ─────────────────────────────

/** Formula-injection protection: a text that a spreadsheet could read as a formula gets a leading apostrophe. */
export function safeText(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

/** Plain number text: the company's decimals, a dot, no grouping, never "-0". */
export function plainNumber(n: NumCell): string {
  const v = Object.is(n.num, -0) ? 0 : n.num;
  return v.toFixed(Math.max(0, n.dp));
}

const csvField = (s: string): string => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const isNum = (c: Cell | undefined): c is NumCell => typeof c === 'object' && c !== null;
const cellText = (c: Cell | undefined): string => (c === null || c === undefined ? '' : isNum(c) ? plainNumber(c) : safeText(c));

/** The UTF-8 byte order mark: it makes Excel read the Arabic text correctly. */
export const CSV_BOM = '﻿';

/** One CSV with a Section column over the shared column layout. */
export function toCsv(sheets: readonly ExportSheet[], headerOf: (col: ColId) => string, sectionHeader: string): string {
  const lines: string[] = [CSV_COLUMNS.map(c => csvField(c === 'section' ? sectionHeader : headerOf(c))).join(',')];
  for (const sheet of sheets) {
    for (const row of sheet.rows) {
      lines.push(CSV_COLUMNS.map(c => csvField(c === 'section' ? safeText(sheet.name) : cellText(row[c]))).join(',')) ;
    }
  }
  return CSV_BOM + lines.join('\r\n') + '\r\n';
}

/** The slice of SheetJS the writer uses (so a test can pass the real library or a fake). */
export interface XlsxLike {
  utils: {
    book_new(): unknown;
    aoa_to_sheet(rows: unknown[][]): unknown;
    book_append_sheet(wb: unknown, ws: unknown, name: string): void;
  };
}

/** Excel caps a sheet name at 31 characters and forbids : \ / ? * [ ] ; names must also be unique. */
export function sheetNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((n, i) => {
    let base = n.replace(/[:\\/?*[\]]/g, ' ').trim().slice(0, 31) || `Sheet${i + 1}`;
    let name = base;
    for (let k = 2; used.has(name.toLowerCase()); k++) name = `${base.slice(0, 31 - String(k).length - 1)} ${k}`;
    used.add(name.toLowerCase());
    return name;
  });
}

/** The workbook: five sheets, a header row each, numbers as real numeric cells with the company's decimals. */
export function buildWorkbook(xlsx: XlsxLike, sheets: readonly ExportSheet[], headerOf: (col: ColId) => string): unknown {
  const wb = xlsx.utils.book_new();
  const names = sheetNames(sheets.map(s => s.name));
  sheets.forEach((s, i) => {
    const body = s.rows.map(row => s.columns.map(c => {
      const v = row[c];
      if (v === null || v === undefined) return { t: 's', v: '' };
      if (isNum(v)) return { t: 'n', v: Object.is(v.num, -0) ? 0 : v.num, z: v.dp > 0 ? `0.${'0'.repeat(v.dp)}` : '0' };
      return { t: 's', v: safeText(v) };
    }));
    xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet([s.columns.map(c => ({ t: 's', v: headerOf(c) })), ...body]), names[i]);
  });
  return wb;
}

/** reconciliation-<account or file>-<yyyy-MM-dd>.<ext>, with every character a file system rejects removed. */
export function exportFileName(meta: Pick<ExportMeta, 'accountName' | 'fileName'>, ext: 'csv' | 'xlsx', now: Date): string {
  const raw = (meta.accountName || meta.fileName.replace(/\.[^.]+$/, '') || 'statement');
  // eslint-disable-next-line no-control-regex
  const label = raw.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, '-').replace(/-{2,}/g, '-').replace(/^[-.\s]+|[-.\s]+$/g, '').slice(0, 80) || 'statement';
  const p = (n: number) => String(n).padStart(2, '0');
  return `reconciliation-${label}-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.${ext}`;
}

/** `yyyy-MM-dd` of a local date (the page keeps its range as dates). */
export function isoDay(d: Date | null | undefined): string {
  if (!d) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
