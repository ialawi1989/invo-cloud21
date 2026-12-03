// ────────────────────────────────────────────────────────────────────
// MT940 (SWIFT customer statement) reader for the File Reconciliation tool.
//
// Turns an MT940 file into the same `{ headers, rows }` shape the CSV / Excel
// reader produces, so the matching engine and the mapping UI stay unchanged.
//
// Tags used:  :20: statement ref · :25: account · :60F/M: opening balance ·
//             :61: statement line · :86: information to account owner ·
//             :62F/M: closing balance.   Everything else is ignored.
//
// Accounting convention (statement side): Credit = money in, Debit = money out.
//   C  → Credit      D  → Debit
//   RC → Debit  (reversal of a credit)      RD → Credit (reversal of a debit)
//
// Problems never throw: a bad line is skipped and reported, and balance
// checks only produce warnings.
// ────────────────────────────────────────────────────────────────────

import type { ParsedCsv, ParseWarning } from './file-reconciliation-csv';

const NS = 'BANKING_OVERVIEW.FILE_RECONCILIATION.';

/** Output columns, in order. The modal and the page pre-fill their mapping from these names. */
export const MT940_COLUMNS = {
  transactionDate: 'Transaction Date',
  valueDate:       'Value Date',
  description:     'Description',
  debit:           'Debit',
  credit:          'Credit',
  reference:       'Reference',
  paymentMethod:   'Payment_Method',
  counterpartyIban:'Counterparty_IBAN',
  direction:       'Direction',
  currency:        'Currency',
  bankAccount:     'Bank_Account',
} as const;

const HEADERS: string[] = Object.values(MT940_COLUMNS);

export interface Mt940Options {
  /** IBAN of the account being reconciled. When given, a different `:25:` account produces a warning. */
  expectedIban?: string;
}

/** True when the text starts like an MT940 message (`:20:` or a SWIFT `{1:` envelope). */
export function isMt940(text: string): boolean {
  const first = text.replace(/^﻿/, '').split(/\r\n|\n|\r/).find(l => l.trim());
  return !!first && /^(:20:|\{1:)/.test(first.trim());
}

// ─── Tokenising ────────────────────────────────────────────────────

interface Field { tag: string; lines: string[]; line: number; }

/** Splits the message into `:TAG:` fields. A field runs until the next line that starts with `:NN:` / `:NNA:`;
 *  a lone `-` ends the statement. The SWIFT envelope `{1:}{2:}{3:}{4: … -}` is stripped first (line count is kept). */
function tokenize(text: string): Field[] {
  const stripped = text
    .replace(/^﻿/, '')
    .replace(/\{[123]:(?:\{[^{}]*\}|[^{}])*\}/g, '')
    .replace(/\{4:/g, '')
    .replace(/-\}/g, '-');

  const fields: Field[] = [];
  let open = false;
  stripped.split(/\r\n|\n|\r/).forEach((raw, i) => {
    const line = raw.replace(/\s+$/, '');
    const tag = /^:(\d{2}[A-Z]?):(.*)$/.exec(line);
    if (tag) {
      fields.push({ tag: tag[1], lines: [tag[2]], line: i + 1 });
      open = true;
    } else if (line.trim() === '-') {
      open = false;
    } else if (open && line.trim()) {
      fields[fields.length - 1].lines.push(line);
    }
  });
  return fields;
}

// ─── Field parsers ─────────────────────────────────────────────────

/** `129,096` → 129096 fils-style integer (3 decimals). NaN when it is not an MT940 amount. */
function toFils(raw: string): number {
  if (!/^\d+(,\d*)?$/.test(raw)) return NaN;
  return Math.round(parseFloat(raw.replace(',', '.')) * 1000);
}

const fmt = (fils: number): string => (fils / 1000).toFixed(3);

interface Balance { fils: number; currency: string; }

/** `:60F:C261031BHD0,000` → signed balance (credit +, debit −). */
function parseBalance(value: string): Balance | null {
  const m = /^([CD])(\d{6})([A-Z]{3})(\d+(?:,\d*)?)$/.exec(value.trim());
  if (!m) return null;
  const fils = toFils(m[4]);
  return Number.isNaN(fils) ? null : { fils: m[1] === 'C' ? fils : -fils, currency: m[3] };
}

const iso = (y: number, m: number, d: number): string =>
  `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

const validDay = (y: number, m: number, d: number): boolean => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

/** Entry date `MMDD` takes its year from the value date, moving to the neighbouring year when the month wraps
 *  (value 31 Dec, entry 0102 → next year). Falls back to the value date when absent or impossible. */
function entryDate(valueYear: number, valueIso: string, mmdd: string | undefined): string {
  if (!mmdd) return valueIso;
  const m = Number(mmdd.slice(0, 2)), d = Number(mmdd.slice(2));
  const valueTime = Date.UTC(valueYear, Number(valueIso.slice(5, 7)) - 1, Number(valueIso.slice(8)));
  let best = '', bestGap = Infinity;
  for (const y of [valueYear - 1, valueYear, valueYear + 1]) {
    if (!validDay(y, m, d)) continue;
    const gap = Math.abs(Date.UTC(y, m - 1, d) - valueTime);
    if (gap < bestGap) { best = iso(y, m, d); bestGap = gap; }
  }
  return best || valueIso;
}

interface StatementLine {
  valueDate: string; entry: string;
  credit: boolean;            // classified side, after applying reversals
  fils: number;
  type: string; customerRef: string; bankRef: string;
  info: string;               // :86: text, filled in afterwards
  line: number;
  currency: string; account: string;
}

/** `:61:` → a line, or null when it cannot be read. */
function parseStatementLine(field: Field, currency: string, account: string): StatementLine | null {
  const m = /^(\d{2})(\d{2})(\d{2})(\d{4})?(RC|RD|C|D)[A-Z]?(\d+(?:,\d*)?)N([A-Z0-9]{3})(.*)$/.exec(field.lines[0].trim());
  if (!m) return null;
  const year = 2000 + Number(m[1]), month = Number(m[2]), day = Number(m[3]);
  if (!validDay(year, month, day)) return null;
  const fils = toFils(m[6]);
  if (Number.isNaN(fils)) return null;

  const valueIso = iso(year, month, day);
  const [customerRef, ...bank] = m[8].split('//');
  const mark = m[5];
  return {
    valueDate: valueIso,
    entry: entryDate(year, valueIso, m[4]),
    credit: mark === 'C' || mark === 'RD',
    fils,
    type: m[7],
    customerRef: customerRef.trim(),
    bankRef: bank.join('//').trim(),
    info: '',
    line: field.line,
    currency, account,
  };
}

// ─── Extraction from the free text ─────────────────────────────────

/** `NONREF` / `NONE` mean "no reference" — using them would make every line match on the same key. */
const isRealRef = (v: string): boolean => !!v && !/^(NONREF|NONE)$/i.test(v);

const TYPE_NAMES: Record<string, string> = { TRF: 'Transfer', CHK: 'Cheque' };

/** The reference: a BBK `601…` code in the text, else the bank reference after `//`, else the customer reference. */
function pickReference(l: StatementLine): string {
  const inText = /\b601[A-Z0-9]{9,14}\b/.exec(l.info);
  if (inText) return inText[0];
  if (isRealRef(l.bankRef)) return l.bankRef;
  if (isRealRef(l.customerRef)) return l.customerRef;
  return '';
}

const pickIban = (info: string): string =>
  /\b(?:FROM|TO):\s*([A-Z]{2}\d{2}[A-Z0-9]{10,30})/.exec(info)?.[1] ?? '';

/** The channel after "Ordinary Transfer -" (Fawri / FawriPlus); else a readable name for the MT940 type code. */
function pickMethod(l: StatementLine): string {
  const channel = /Ordinary Transfer\s*-\s*([A-Za-z]+)/i.exec(l.info)?.[1];
  return channel ?? TYPE_NAMES[l.type] ?? l.type;
}

/** `:86:` lines joined by one space. Sub-field markers (`?20`, `?21` …) become spaces so values never run together. */
const cleanInfo = (lines: string[]): string =>
  lines.map(s => s.trim()).join(' ').replace(/\?\d{2}/g, ' ').replace(/\s+/g, ' ').trim();

// ─── Parser ────────────────────────────────────────────────────────

interface Statement {
  ref: string; account: string; currency: string;
  opening: Balance | null; closing: Balance | null;
  credits: number; debits: number;
}

export function parseMt940(text: string, options: Mt940Options = {}): ParsedCsv {
  const warnings: ParseWarning[] = [];
  const statements: Statement[] = [];
  const lines: StatementLine[] = [];

  let st: Statement | null = null;
  let last: StatementLine | null = null;
  let lastCurrency = '';
  const begin = (ref: string): Statement => {
    const s: Statement = { ref, account: '', currency: lastCurrency, opening: null, closing: null, credits: 0, debits: 0 };
    statements.push(s);
    return s;
  };

  for (const f of tokenize(text)) {
    switch (f.tag) {
      case '20':
        st = begin(f.lines[0].trim());
        last = null;
        break;
      case '25':
        st ??= begin('');
        st.account = f.lines[0].trim();
        break;
      case '60F': case '60M': {
        st ??= begin('');
        const b = parseBalance(f.lines[0]);
        if (b) { st.opening = b; st.currency = b.currency; lastCurrency = b.currency; }
        break;
      }
      case '61': {
        st ??= begin('');
        const l = parseStatementLine(f, st.currency, st.account);
        if (!l) { warnings.push({ key: NS + 'MT940_LINE_SKIPPED', params: { line: f.line } }); last = null; break; }
        if (l.credit) st.credits += l.fils; else st.debits += l.fils;
        lines.push(l);
        last = l;
        break;
      }
      case '86':
        if (last) last.info = [last.info, cleanInfo(f.lines)].filter(Boolean).join(' ');
        break;
      case '62F': case '62M': {
        st ??= begin('');
        const b = parseBalance(f.lines[0]);
        if (b) st.closing = b;
        last = null;
        break;
      }
    }
  }

  if (!lines.length) return { headers: [], rows: [], source: 'mt940', warnings };

  // ─── Validations (warnings only) ─────────────────────────────────
  statements.forEach((s, i) => {
    if (s.opening && s.closing) {
      const actual = s.opening.fils + s.credits - s.debits;
      if (actual !== s.closing.fils) {
        warnings.push({ key: NS + 'MT940_BALANCE_MISMATCH',
          params: { statement: s.ref || String(i + 1), expected: fmt(s.closing.fils), actual: fmt(actual) } });
      }
    }
    const prev = statements[i - 1];
    if (prev?.closing && s.opening && prev.closing.fils !== s.opening.fils) {
      warnings.push({ key: NS + 'MT940_BALANCE_GAP',
        params: { statement: s.ref || String(i + 1), previous: fmt(prev.closing.fils), opening: fmt(s.opening.fils) } });
    }
  });

  const account = statements.find(s => s.account)?.account ?? '';
  const norm = (v: string) => v.replace(/\s+/g, '').toUpperCase();
  if (options.expectedIban && account && norm(options.expectedIban) !== norm(account)) {
    warnings.push({ key: NS + 'MT940_ACCOUNT_MISMATCH', params: { iban: account, expected: options.expectedIban } });
  }

  // ─── Rows ────────────────────────────────────────────────────────
  const C = MT940_COLUMNS;
  const rows = lines.map(l => ({
    [C.transactionDate]:  l.entry,
    [C.valueDate]:        l.valueDate,
    [C.description]:      l.info,
    [C.debit]:            l.credit ? '' : fmt(l.fils),
    [C.credit]:           l.credit ? fmt(l.fils) : '',
    [C.reference]:        pickReference(l),
    [C.paymentMethod]:    pickMethod(l),
    [C.counterpartyIban]: pickIban(l.info),
    [C.direction]:        l.credit ? 'IN' : 'OUT',
    [C.currency]:         l.currency,
    [C.bankAccount]:      l.account,
  }));

  const lastClosing = [...statements].reverse().find(s => s.closing)?.closing;
  return { headers: [...HEADERS], rows, source: 'mt940', warnings, account, ...(lastClosing ? { closingBalance: lastClosing.fils / 1000 } : {}) };
}
