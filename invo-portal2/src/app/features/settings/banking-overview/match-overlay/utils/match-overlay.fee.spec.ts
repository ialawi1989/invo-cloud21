import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { ModalService } from '@shared/modal/services/modal.service';
import type { ViewRow } from '../../create-entry/utils/create-entry-flow';
import { matchedLedgerRows } from '../../reconcile-entry/utils/save-period';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { MatchOverlay, daysBetween } from './match-overlay';
import { FeeFlowLike, FeeRow, FEE_PAIR_CAP, feeLine, findFeePairs } from './match-overlay.fee';
import { toMinor } from './match-overlay.money';
import { MatchRowActionComponent } from '../match-row-action/match-row-action.component';
import { CsvRow, LedgerLine, OverlayInput, ReconciliationResult, Side, StatementLine } from '../models/match-overlay.types';

const S = (key: string, minor: number, side: Side | null = 'credit', dateIso: string | null = '2026-11-05', over: Partial<StatementLine> = {}): StatementLine =>
  ({ key, row: { k: key }, side, minor, dateIso, reference: `ref-${key}`, description: `desc-${key}`, ...over });
const L = (key: string, minor: number, side: Side = 'debit', dateIso: string | null = '2026-11-05', over: Partial<LedgerLine> = {}): LedgerLine =>
  ({ key, row: { k: key, __id: key }, side, minor, dateIso, reference: `lref-${key}`, description: `ldesc-${key}`, taggedElsewhere: false, ...over });

const search = (statement: StatementLine[], ledger: LedgerLine[], tolerance = 500, windowDays = 2, extra: Partial<Parameters<typeof findFeePairs>[0]> = {}) =>
  findFeePairs({
    statement, ledger, freeStatement: new Set(statement.map(s => s.row)), freeLedger: new Set(ledger.map(l => l.row)),
    tolerance, windowDays, days: daysBetween, ...extra,
  });
const pairs = (r: ReturnType<typeof findFeePairs>) => r.map(p => `${p.statement.key}>${p.ledger.key}:${p.fee}`);

describe('findFeePairs: direction and the side rule', () => {
  it('statement Credit LOWER than the ledger Debit by the fee: a fee (statement Credit 99.500 vs ledger Debit 100.000 = 0.500)', () => {
    expect(pairs(search([S('s', 99500, 'credit')], [L('l', 100000, 'debit')]))).toEqual(['s>l:500']);
  });
  it('the reverse is NOT a fee: statement Credit larger than the ledger Debit', () => {
    expect(search([S('s', 100500, 'credit')], [L('l', 100000, 'debit')])).toEqual([]);
  });
  it('statement Debit HIGHER than the ledger Credit by the fee (the bank kept more): a fee', () => {
    expect(pairs(search([S('s', 100500, 'debit')], [L('l', 100000, 'credit')]))).toEqual(['s>l:500']);
  });
  it('the reverse is NOT a fee: statement Debit lower than the ledger Credit', () => {
    expect(search([S('s', 99500, 'debit')], [L('l', 100000, 'credit')])).toEqual([]);
  });
  it('the side rule: a statement Credit never pairs with a ledger Credit, nor a Debit with a Debit', () => {
    expect(search([S('s', 99500, 'credit')], [L('l', 100000, 'credit')])).toEqual([]);
    expect(search([S('s', 100500, 'debit')], [L('l', 100000, 'debit')])).toEqual([]);
  });
  it('an equal amount is not a fee (that is an ordinary match)', () => {
    expect(search([S('s', 100000)], [L('l', 100000)])).toEqual([]);
  });
  it('a statement with no side is never fee-matched', () => {
    expect(search([S('s', 99500, null)], [L('l', 100000, 'debit'), L('m', 100000, 'credit')])).toEqual([]);
  });
});

describe('findFeePairs: the tolerance (integer minor units)', () => {
  it('0 turns the pass off', () => {
    expect(search([S('s', 99500)], [L('l', 100000)], 0)).toEqual([]);
    expect(search([S('s', 99500)], [L('l', 100000)], -5)).toEqual([]);
  });
  it('a difference EQUAL to the tolerance is accepted, one minor unit more is refused', () => {
    expect(pairs(search([S('s', 99500)], [L('l', 100000)], 500))).toEqual(['s>l:500']);
    expect(search([S('s', 99499)], [L('l', 100000)], 500)).toEqual([]);            // fee 501
    expect(pairs(search([S('s', 99501)], [L('l', 100000)], 500))).toEqual(['s>l:499']);
  });
  it('the same boundary on the Debit side', () => {
    expect(pairs(search([S('s', 100500, 'debit')], [L('l', 100000, 'credit')], 500))).toEqual(['s>l:500']);
    expect(search([S('s', 100501, 'debit')], [L('l', 100000, 'credit')], 500)).toEqual([]);
  });
  it('is exact where floats are not: 1.100 - 0.800 against a 0.300 tolerance', () => {
    expect(1.1 - 0.8).toBeGreaterThan(0.3);                                       // the float residue that would refuse it
    expect(pairs(search([S('s', toMinor('0.800', 3))], [L('l', toMinor('1.100', 3))], toMinor('0.300', 3)))).toEqual(['s>l:300']);
  });
});

describe('findFeePairs: which rows may take part', () => {
  it('never a ledger row that belongs to another period', () => {
    expect(search([S('s', 99500)], [L('l', 100000, 'debit', '2026-11-05', { taggedElsewhere: true })])).toEqual([]);
  });
  it('no zero-amount line or ledger row', () => {
    expect(search([S('s', 0)], [L('l', 100)])).toEqual([]);
    expect(search([S('s', 100)], [L('l', 0)])).toEqual([]);
  });
  it('dates are required on both sides', () => {
    expect(search([S('s', 99500, 'credit', null)], [L('l', 100000)])).toEqual([]);
    expect(search([S('s', 99500)], [L('l', 100000, 'debit', null)])).toEqual([]);
  });
  it('the date window of the run is respected, inclusive', () => {
    expect(pairs(search([S('s', 99500, 'credit', '2026-11-05')], [L('l', 100000, 'debit', '2026-11-07')], 500, 2))).toEqual(['s>l:500']);
    expect(search([S('s', 99500, 'credit', '2026-11-05')], [L('l', 100000, 'debit', '2026-11-08')], 500, 2)).toEqual([]);
    expect(search([S('s', 99500, 'credit', '2026-11-05')], [L('l', 100000, 'debit', '2026-11-06')], 500, 0)).toEqual([]);
  });
  it('only rows left free by the engine and the manual state', () => {
    const s = S('s', 99500);
    const l = L('l', 100000);
    expect(search([s], [l], 500, 2, { freeStatement: new Set() })).toEqual([]);
    expect(search([s], [l], 500, 2, { freeLedger: new Set() })).toEqual([]);
  });
});

describe('findFeePairs: deterministic ranking, each row used once', () => {
  it('nearest date first', () => {
    const r = search([S('s', 99500, 'credit', '2026-11-10')], [L('far', 100000, 'debit', '2026-11-12'), L('near', 100000, 'debit', '2026-11-10')]);
    expect(pairs(r)).toEqual(['s>near:500']);
  });
  it('then the smallest fee', () => {
    const r = search([S('s', 99500)], [L('bigger', 100000), L('closer', 99800)], 500);
    expect(pairs(r)).toEqual(['s>closer:300']);
  });
  it('then the keys', () => {
    const r = search([S('s', 99500)], [L('b', 100000), L('a', 100000)]);
    expect(pairs(r)).toEqual(['s>a:500']);
  });
  it('a row is used once: two statement lines cannot take the same ledger row', () => {
    const r = search([S('s1', 99500), S('s2', 99500)], [L('l', 100000)]);
    expect(r).toHaveLength(1);
    expect(r[0].statement.key).toBe('s1');
  });
  it('the result does not depend on the order the rows arrive in', () => {
    const st = [S('s1', 99500, 'credit', '2026-11-05'), S('s2', 99700, 'credit', '2026-11-05'), S('s3', 100500, 'debit', '2026-11-06')];
    const lg = [L('l1', 100000, 'debit', '2026-11-05'), L('l2', 100000, 'debit', '2026-11-06'), L('l3', 100000, 'credit', '2026-11-06')];
    const base = pairs(search(st, lg, 600));
    expect(pairs(search([...st].reverse(), [...lg].reverse(), 600))).toEqual(base);
    expect(pairs(search([st[1], st[2], st[0]], [lg[2], lg[0], lg[1]], 600))).toEqual(base);
    expect(base.length).toBeGreaterThan(0);
  });
  it('a hard cap on the candidates looked at', () => {
    const many = Array.from({ length: 50 }, (_, i) => L(`l${String(i).padStart(2, '0')}`, 100000));
    expect(FEE_PAIR_CAP).toBe(20000);
    expect(search([S('s', 99500)], many, 500, 2, { cap: 3 }).length).toBeLessThanOrEqual(1);
  });
});

describe('feeLine (what the existing Create entry dialog opens with)', () => {
  it('the fee as the amount, the statement\'s date and reference, a description that says what it is, direction out', () => {
    const line = feeLine(S('s', 99500, 'credit', '2026-11-05', { reference: 'TRX-9', description: 'POS settlement' }), 500, 3, 'Bank fee: ');
    expect(line).toMatchObject({ date: '2026-11-05', amount: 0.5, direction: 'out', reference: 'TRX-9', description: 'Bank fee: POS settlement' });
  });
  it('the same fee on the Debit side is also an expense out of the account', () => {
    expect(feeLine(S('s', 100500, 'debit'), 500, 3, 'Fee: ').direction).toBe('out');
  });
  it('the key is stable and tells two different fees apart', () => {
    const a = feeLine(S('s', 99500), 500, 3, 'F: ');
    expect(a.key).toBe(feeLine(S('s', 99500), 500, 3, 'F: ').key);
    expect(a.key).not.toBe(feeLine(S('s', 99500), 300, 3, 'F: ').key);
    expect(a.key).not.toBe(feeLine(S('s', 99500, 'credit', '2026-11-06'), 500, 3, 'F: ').key);
  });
  it('uses the reference when there is no description, and follows the company decimals', () => {
    const l = feeLine(S('s', 995, 'credit', '2026-11-05', { description: '', reference: 'R1' }), 5, 2, 'Fee: ');
    expect(l).toMatchObject({ description: 'Fee: R1', amount: 0.05 });
  });
});

// ───────────────────────── the overlay with fees ─────────────────────────

function env(statement: StatementLine[], ledger: LedgerLine[], auto: [string, string][] = [], opts: { idle?: boolean; scope?: object; window?: number } = {}) {
  const scope = opts.scope ?? {};
  const sRow = (k: string) => statement.find(s => s.key === k)!.row;
  const lRow = (k: string) => ledger.find(l => l.key === k)!.row;
  const engineFor = (s: readonly CsvRow[], l: readonly CsvRow[]): ReconciliationResult => {
    const matched = auto.filter(([a, b]) => s.includes(sRow(a)) && l.includes(lRow(b))).map(([a, b]) => ({ file1: sRow(a), file2: lRow(b), matchedBy: 'amount-date' as const }));
    return { matched, unmatchedFile1: s.filter(r => !matched.some(m => m.file1 === r)), unmatchedFile2: l.filter(r => !matched.some(m => m.file2 === r)) };
  };
  const input = (): OverlayInput => ({ scope, idle: !!opts.idle, afterDecimal: 3, dateWindow: opts.window ?? 2, statement, ledger, rerun: (s, l) => engineFor(s, l) });
  const published: ReconciliationResult[] = [];
  const overlay = new MatchOverlay({ publish: r => published.push(r) });
  const engine = engineFor(statement.map(s => s.row), ledger.map(l => l.row));
  const run = () => overlay.apply(engine, input());
  return { overlay, engine, run, input, published };
}
const pk = (r: ReconciliationResult) => r.matched.map(p => `${p.file1['k']}>${p.file2['k']}`);

describe('MatchOverlay with a bank fee tolerance', () => {
  it('tolerance 0 (the default): the feature is off and the engine\'s own object comes back', () => {
    const e = env([S('s', 99500)], [L('l', 100000)]);
    expect(e.overlay.feeTolerance()).toBe(0);
    const r = e.run();
    expect(r).toBe(e.engine);
    expect(r.matched).toEqual([]);
  });

  it('with a tolerance, a statement Credit and a ledger Debit that differ by the fee become a fee group', () => {
    const e = env([S('s', 99500), S('other', 5000)], [L('l', 100000), L('far', 7000)]);
    e.run();
    e.overlay.setFeeTolerance(0.5);
    const r = e.published.at(-1)!;
    expect(pk(r)).toEqual(['s>l']);
    const g = e.overlay.info(r)!.groups[0];
    expect(g).toMatchObject({ origin: 'fee', shape: '1:1', fee: 500, difference: -500, statementTotal: 99500, ledgerTotal: 100000, statementSide: 'credit', ledgerSide: 'debit' });
    expect(e.overlay.info(r)!.feeGroups).toBe(1);
    expect(r.unmatchedFile1.map(x => x['k'])).toEqual(['other']);
    expect(r.unmatchedFile2.map(x => x['k'])).toEqual(['far']);
  });

  it('a Debit-side fee: statement Debit 100.500 with ledger Credit 100.000', () => {
    const e = env([S('s', 100500, 'debit')], [L('l', 100000, 'credit')]);
    e.run();
    e.overlay.setFeeTolerance(1);
    const g = e.overlay.info(e.published.at(-1)!)!.groups[0];
    expect(g).toMatchObject({ origin: 'fee', fee: 500, difference: 500, statementSide: 'debit', ledgerSide: 'credit' });
  });

  it('the tolerance is typed in major units and parsed leniently; junk means off', () => {
    const e = env([S('s', 99500)], [L('l', 100000)]);
    e.run();
    e.overlay.setFeeTolerance('0.500');
    expect(e.overlay.feeTolerance()).toBe(0.5);
    expect(e.published.at(-1)!.matched).toHaveLength(1);
    e.overlay.setFeeTolerance('abc');
    expect(e.overlay.feeTolerance()).toBe(0);
    expect(e.published.at(-1)!.matched).toHaveLength(0);
    e.overlay.setFeeTolerance(-1);
    expect(e.overlay.feeTolerance()).toBe(0);
  });

  it('a tolerance one minor unit too small refuses; exactly the fee accepts', () => {
    const e = env([S('s', 99500)], [L('l', 100000)]);
    e.run();
    e.overlay.setFeeTolerance(0.499);
    expect(e.published.at(-1)!.matched).toHaveLength(0);
    e.overlay.setFeeTolerance(0.5);
    expect(e.published.at(-1)!.matched).toHaveLength(1);
  });

  it('only the rows the engine left free: an engine pair is untouched', () => {
    const e = env([S('s1', 99500), S('s2', 100000)], [L('l1', 100000), L('l2', 100000)], [['s2', 'l1']]);
    e.run();
    e.overlay.setFeeTolerance(0.5);
    const r = e.published.at(-1)!;
    const byKey = Object.fromEntries(e.overlay.info(r)!.groups.map(g => [g.statement[0], g.origin]));
    expect(byKey).toEqual({ s2: 'engine', s1: 'fee' });
    expect(pk(r).sort()).toEqual(['s1>l2', 's2>l1']);                  // s1 took the FREE ledger row l2
  });

  it('manual priority: a row the user matched by hand is never fee-matched', () => {
    const e = env([S('s1', 99500), S('s2', 100000)], [L('l1', 100000), L('l2', 100000)]);
    e.run();
    e.overlay.match({ statement: ['s2'], ledger: ['l1'] });
    e.overlay.setFeeTolerance(0.5);
    const r = e.published.at(-1)!;
    expect(pk(r).sort()).toEqual(['s1>l2', 's2>l1']);
    expect(e.overlay.info(r)!.groups.find(g => g.statement[0] === 's2')!.origin).toBe('manual');
  });

  it('manual priority, the harder case: the only candidate ledger row was claimed by hand, so no fee pair appears', () => {
    const e = env([S('s1', 99500), S('s2', 100000)], [L('l1', 100000)]);
    e.run();
    e.overlay.match({ statement: ['s2'], ledger: ['l1'] });
    e.overlay.setFeeTolerance(0.5);
    const r = e.published.at(-1)!;
    expect(pk(r)).toEqual(['s2>l1']);
    expect(e.overlay.info(r)!.feeGroups).toBe(0);
    expect(r.unmatchedFile1.map(x => x['k'])).toEqual(['s1']);
  });

  it('veto priority: an unmatched fee group is not fee-matched again', () => {
    const e = env([S('s', 99500)], [L('l', 100000)]);
    e.run();
    e.overlay.setFeeTolerance(0.5);
    const id = e.overlay.info(e.published.at(-1)!)!.groups[0].id;
    expect(e.overlay.unmatch(id)).toBe(true);
    const r = e.published.at(-1)!;
    expect(r.matched).toEqual([]);
    expect(e.overlay.info(r)!.vetoed).toBe(2);
    e.overlay.setFeeTolerance(0.6);                                     // widening the tolerance does not bring them back
    expect(e.published.at(-1)!.matched).toEqual([]);
    e.overlay.reset();                                                  // reset forgets the veto; the tolerance stays
    expect(e.published.at(-1)!.matched).toHaveLength(1);
  });

  it('a fee group\'s ledger row is part of the final set that Save as in-progress sends', () => {
    const e = env([S('s', 99500)], [L('l', 100000)]);
    e.run();
    e.overlay.setFeeTolerance(0.5);
    const books = [{ id: 'l', reference: 'x', referenceId: null, referenceNumber: 'l', transactionDetails: '', date: '2026-11-05', Debit: 100, Credit: 0, reconcile: false } as ReconciliationTransaction];
    expect(matchedLedgerRows(e.published.at(-1)!.matched, books).rows.map(r => r.id)).toEqual(['l']);
  });

  it('a ledger row of another period is never fee-matched', () => {
    const e = env([S('s', 99500)], [L('l', 100000, 'debit', '2026-11-05', { taggedElsewhere: true })]);
    e.run();
    e.overlay.setFeeTolerance(1);
    expect(e.published.at(-1)!.matched).toEqual([]);
  });

  it('a statement with no side, a zero amount or an unreadable date is never fee-matched', () => {
    const e = env([S('a', 99500, null), S('b', 0), S('c', 99500, 'credit', null)], [L('l1', 100000), L('l2', 100000), L('l3', 100000)]);
    e.run();
    e.overlay.setFeeTolerance(1);
    expect(e.published.at(-1)!.matched).toEqual([]);
  });

  it('idle (the Date order is undecided): no fee pass, the engine result passes through', () => {
    const e = env([S('s', 99500)], [L('l', 100000)], [], { idle: true });
    e.overlay.setFeeTolerance(0.5);
    const r = e.run();
    expect(r).toBe(e.engine);
    expect(e.overlay.info(r)).toMatchObject({ idle: true, feeGroups: 0 });
  });

  it('the fee pass is deterministic: the same inputs give the same groups every time', () => {
    const mk = () => env([S('s1', 99500), S('s2', 99500)], [L('l1', 100000), L('l2', 100000)]);
    const a = mk(); a.run(); a.overlay.setFeeTolerance(0.5);
    const b = mk(); b.run(); b.overlay.setFeeTolerance(0.5);
    expect(pk(a.published.at(-1)!)).toEqual(pk(b.published.at(-1)!));
  });

  it('feeRows: one line per fee group, ready for the Create entry flow', () => {
    const e = env([S('s', 99500, 'credit', '2026-11-05', { reference: 'TRX', description: 'POS' })], [L('l', 100000)]);
    e.run();
    e.overlay.setFeeTolerance(0.5);
    const rows = e.overlay.feeRows(e.published.at(-1), 'Bank fee: ');
    expect(rows).toHaveLength(1);
    expect(rows[0].groupId).toBe(e.overlay.info(e.published.at(-1))!.groups[0].id);
    expect(rows[0].line).toMatchObject({ amount: 0.5, direction: 'out', date: '2026-11-05', reference: 'TRX', description: 'Bank fee: POS' });
    expect(e.overlay.feeRows(null, 'x')).toEqual([]);
  });

  it('feeRows leaves out engine and manual groups', () => {
    const e = env([S('s1', 100000), S('s2', 100000)], [L('l1', 100000), L('l2', 100000)], [['s1', 'l1']]);
    e.run();
    e.overlay.match({ statement: ['s2'], ledger: ['l2'] });
    expect(e.overlay.feeRows(e.published.at(-1), 'x')).toEqual([]);
  });
});

describe('the group difference', () => {
  it('an ENGINE pair matched by the existing amount tolerance carries its difference', () => {
    const e = env([S('s', 99500)], [L('l', 100000)], [['s', 'l']]);
    const r = e.run();
    expect(e.overlay.info(r)!.groups[0]).toMatchObject({ origin: 'engine', difference: -500 });
  });
  it('a 1:n group shows the GROUP difference (statement total minus ledger total)', () => {
    const e = env([S('s', 100000)], [L('a', 60000), L('b', 39000)]);
    e.run();
    e.overlay.match({ statement: ['s'], ledger: ['a', 'b'] });
    expect(e.overlay.info(e.published.at(-1)!)!.groups[0]).toMatchObject({ shape: '1:n', statementTotal: 100000, ledgerTotal: 99000, difference: 1000 });
  });
  it('an n:1 group too', () => {
    const e = env([S('a', 60000), S('b', 39000)], [L('l', 100000)]);
    e.run();
    e.overlay.match({ statement: ['a', 'b'], ledger: ['l'] });
    expect(e.overlay.info(e.published.at(-1)!)!.groups[0]).toMatchObject({ shape: 'n:1', statementTotal: 99000, ledgerTotal: 100000, difference: -1000 });
  });
});

// ───────────────────────── the row action, with a fee flow ─────────────────────────

describe('MatchRowActionComponent: difference chip and the fee entry', () => {
  let open: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    open = vi.fn();
    TestBed.configureTestingModule({ providers: [provideTranslateService({ fallbackLang: 'en' }), { provide: ModalService, useValue: { open } }] });
  });

  /** A fake of the part of CreateEntryFlow the row action uses: it counts every call. */
  function fakeFlow(overlay: MatchOverlay, resultOf: () => ReconciliationResult, state: () => any = () => null) {
    const calls = { createOne: 0, check: 0 };
    let busy = false;
    const flow: FeeFlowLike = {
      view: () => overlay.feeRows(resultOf(), 'Bank fee: ').map(row => ({ id: row.groupId, row, line: row.line, n: 0, state: state(), canCreate: !state(), canPay: false } as ViewRow<FeeRow>)),
      busy: () => busy,
      createOne: async () => { calls.createOne++; },
      check: async () => { calls.check++; },
    };
    return { flow, calls, setBusy: (b: boolean) => { busy = b; } };
  }

  function setup(statement: StatementLine[], ledger: LedgerLine[], tol = 0.5) {
    const e = env(statement, ledger);
    e.run();
    e.overlay.setFeeTolerance(tol);
    const result = () => e.published.at(-1)!;
    return { e, result };
  }

  const render = (e: ReturnType<typeof env>, result: ReconciliationResult, pair: any) => {
    const f = TestBed.createComponent(MatchRowActionComponent);
    f.componentRef.setInput('overlay', e.overlay);
    f.componentRef.setInput('result', result);
    f.componentRef.setInput('row', pair.file1);
    f.componentRef.setInput('mode', 'matched');
    f.componentRef.setInput('pair', pair);
    f.detectChanges();
    return { f, el: f.nativeElement as HTMLElement };
  };

  it('a difference is shown with BOTH sides named and the difference', () => {
    const { e, result } = setup([S('s', 99500)], [L('l', 100000)]);
    const { el } = render(e, result(), result().matched[0]);
    const chip = el.querySelector('.mra-diff')!.textContent!;
    expect(chip).toContain('SIDE.STATEMENT_CREDIT');
    expect(chip).toContain('SIDE.LEDGER_DEBIT');
    expect(chip).toContain('DIFF_WORD');
    expect(chip).not.toContain('DIFF_GROUP');
  });

  it('a pair that agrees shows no difference', () => {
    const e = env([S('s', 100000)], [L('l', 100000)], [['s', 'l']]);
    const r = e.run();
    expect(render(e, r, r.matched[0]).el.querySelector('.mra-diff')).toBeNull();
  });

  it('a 1:n group shows the GROUP difference on each of its rows, marked as a group', () => {
    const e = env([S('s', 100000)], [L('a', 60000), L('b', 39000)]);
    e.run();
    e.overlay.match({ statement: ['s'], ledger: ['a', 'b'] });
    const r = e.published.at(-1)!;
    for (const pair of r.matched) expect(render(e, r, pair).el.querySelector('.mra-diff')!.textContent).toContain('DIFF_GROUP');
  });

  it('marks its host element so the modal\'s stylesheet can hide the engine\'s badge and the per-pair difference', () => {
    const { e, result } = setup([S('s', 99500)], [L('l', 100000)]);
    const fee = render(e, result(), result().matched[0]);
    expect((fee.el as HTMLElement).getAttribute('data-origin')).toBe('fee');
    expect((fee.el as HTMLElement).getAttribute('data-group')).toBeNull();
    const g = env([S('s', 100000)], [L('a', 60000), L('b', 40000)]);
    g.run();
    g.overlay.match({ statement: ['s'], ledger: ['a', 'b'] });
    const multi = render(g, g.published.at(-1)!, g.published.at(-1)!.matched[0]);
    expect((multi.el as HTMLElement).getAttribute('data-origin')).toBe('manual');
    expect((multi.el as HTMLElement).getAttribute('data-group')).toBe('multi');
  });

  it('a fee group offers "Create fee entry"; nothing is created until it is pressed', async () => {
    const { e, result } = setup([S('s', 99500)], [L('l', 100000)]);
    const { flow, calls } = fakeFlow(e.overlay, result);
    e.overlay.attachFeeFlow(flow);
    const { f, el } = render(e, result(), result().matched[0]);
    expect(calls.createOne).toBe(0);                                         // rendering, matching and change detection create nothing
    const btn = Array.from(el.querySelectorAll('button')).find(b => b.textContent!.includes('CREATE_FEE'))!;
    expect(btn).toBeDefined();
    btn.click();
    await f.whenStable();
    expect(calls.createOne).toBe(1);
  });

  it('a booked fee shows "Fee booked" and no create button (no double create)', () => {
    const { e, result } = setup([S('s', 99500)], [L('l', 100000)]);
    e.overlay.attachFeeFlow(fakeFlow(e.overlay, result, () => ({ kind: 'created', id: 'e1', rowId: 'r1' })).flow);
    const { el } = render(e, result(), result().matched[0]);
    expect(el.textContent).toContain('FEE_BOOKED');
    expect(el.textContent).not.toContain('CREATE_FEE');
  });

  it('created but not found in the ledger yet: says so, no create button', () => {
    const { e, result } = setup([S('s', 99500)], [L('l', 100000)]);
    e.overlay.attachFeeFlow(fakeFlow(e.overlay, result, () => ({ kind: 'not-found', id: 'e1', ctx: {} })).flow);
    const { el } = render(e, result(), result().matched[0]);
    expect(el.textContent).toContain('FEE_CREATED_NOT_FOUND');
    expect(el.textContent).not.toContain('CREATE_FEE');
  });

  it('no answer: offers "Check ledger" (never a second create), which only checks', async () => {
    const { e, result } = setup([S('s', 99500)], [L('l', 100000)]);
    const { flow, calls } = fakeFlow(e.overlay, result, () => ({ kind: 'unknown', ctx: {} }));
    e.overlay.attachFeeFlow(flow);
    const { f, el } = render(e, result(), result().matched[0]);
    expect(el.textContent).toContain('FEE_UNKNOWN');
    expect(el.textContent).not.toContain('CREATE_FEE');
    Array.from(el.querySelectorAll('button')).find(b => b.textContent!.includes('CHECK_FEE'))!.click();
    await f.whenStable();
    expect(calls.check).toBe(1);
    expect(calls.createOne).toBe(0);
  });

  it('while another entry is in flight the button is off', () => {
    const { e, result } = setup([S('s', 99500)], [L('l', 100000)]);
    const fake = fakeFlow(e.overlay, result);
    fake.setBusy(true);
    e.overlay.attachFeeFlow(fake.flow);
    const btn = Array.from(render(e, result(), result().matched[0]).el.querySelectorAll('button')).find(b => b.textContent!.includes('CREATE_FEE'))!;
    expect(btn.disabled).toBe(true);
  });

  it('a line the user may not create (the flow says so) shows no create button, and nothing is booked either', () => {
    const { e, result } = setup([S('s', 99500)], [L('l', 100000)]);
    const fake = fakeFlow(e.overlay, result);
    e.overlay.attachFeeFlow({ ...fake.flow, view: () => fake.flow.view().map(v => ({ ...v, canCreate: false })) });
    const { el } = render(e, result(), result().matched[0]);
    expect(el.textContent).not.toContain('CREATE_FEE');
    expect(el.textContent).not.toContain('FEE_BOOKED');
  });

  it('a user who may not create entries (no fee flow) sees the group and the difference but no button', () => {
    const { e, result } = setup([S('s', 99500)], [L('l', 100000)]);
    const { el } = render(e, result(), result().matched[0]);
    expect(el.textContent).not.toContain('CREATE_FEE');
    expect(el.querySelector('.mra-diff')).not.toBeNull();
  });

  it('an engine or manual pair never offers a fee entry', () => {
    const e = env([S('s', 99500)], [L('l', 100000)], [['s', 'l']]);
    const r = e.run();
    e.overlay.attachFeeFlow(fakeFlow(e.overlay, () => r).flow);
    expect(render(e, r, r.matched[0]).el.textContent).not.toContain('CREATE_FEE');
  });

  it('the fee group is badged', () => {
    const { e, result } = setup([S('s', 99500)], [L('l', 100000)]);
    expect(render(e, result(), result().matched[0]).el.textContent).toContain('BADGE_FEE');
  });
});
