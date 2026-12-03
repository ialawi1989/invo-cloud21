import { describe, it, expect } from 'vitest';

import { matchedLedgerRows } from '../../reconcile-entry/utils/save-period';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { MatchOverlay, daysBetween, fingerprint, groupId, keyStatementRows } from './match-overlay';
import { fromMinor, sumMinor, toMinor } from './match-overlay.money';
import { CsvRow, LedgerLine, OverlayInput, ReconciliationResult, Side, StatementLine } from '../models/match-overlay.types';

// ────────────────────────────────────────────────────────────────────
// A tiny stand-in for the engine: it pairs exactly the `auto` keys it is told to pair, and only when both rows are present, so
// "run the engine again without the claimed rows" behaves like the real thing (a claimed row cannot be paired by it).
// ────────────────────────────────────────────────────────────────────

const S = (key: string, minor: number, side: Side | null = 'credit', dateIso: string | null = '2026-11-05', over: Partial<StatementLine> = {}): StatementLine =>
  ({ key, row: { k: key }, side, minor, dateIso, reference: `ref-${key}`, description: `desc-${key}`, ...over });
const L = (key: string, minor: number, side: Side = 'debit', dateIso: string | null = '2026-11-05', over: Partial<LedgerLine> = {}): LedgerLine =>
  ({ key, row: { k: key, __id: key }, side, minor, dateIso, reference: `lref-${key}`, description: `ldesc-${key}`, taggedElsewhere: false, ...over });

function env(statement: StatementLine[], ledger: LedgerLine[], auto: [string, string][] = [], opts: { idle?: boolean; scope?: object } = {}) {
  const scope = opts.scope ?? {};
  const sRow = (k: string) => statement.find(s => s.key === k)!.row;
  const lRow = (k: string) => ledger.find(l => l.key === k)!.row;
  const engineFor = (s: readonly CsvRow[], l: readonly CsvRow[]): ReconciliationResult => {
    const matched = auto
      .filter(([a, b]) => s.includes(sRow(a)) && l.includes(lRow(b)))
      .map(([a, b]) => ({ file1: sRow(a), file2: lRow(b), matchedBy: 'amount-date' as const }));
    const used1 = new Set(matched.map(m => m.file1));
    const used2 = new Set(matched.map(m => m.file2));
    return { matched, unmatchedFile1: s.filter(r => !used1.has(r)), unmatchedFile2: l.filter(r => !used2.has(r)) };
  };
  const input = (over: Partial<OverlayInput> = {}): OverlayInput =>
    ({ scope, idle: !!opts.idle, afterDecimal: 3, statement, ledger, rerun: (s, l) => engineFor(s, l), ...over });
  const published: ReconciliationResult[] = [];
  const overlay = new MatchOverlay({ publish: r => published.push(r) });
  const engine = engineFor(statement.map(x => x.row), ledger.map(x => x.row));
  const run = (over: Partial<OverlayInput> = {}) => overlay.apply(engine, input(over));
  return { overlay, input, engine, engineFor, run, published, scope };
}

const keysOf = (rows: CsvRow[]) => rows.map(r => r['k']);
const pairKeys = (r: ReconciliationResult) => r.matched.map(p => `${p.file1['k']}>${p.file2['k']}`);

describe('keys', () => {
  it('are stable: the same line gets the same key on every run', () => {
    const rows = [{ a: '1', b: 'x' }, { a: '2', b: 'y' }];
    expect(keyStatementRows(rows)).toEqual(keyStatementRows(rows.map(r => ({ ...r }))));
  });
  it('identical lines get DISTINCT keys (occurrence number), and the first stays first', () => {
    const k = keyStatementRows([{ a: '1' }, { a: '1' }, { a: '2' }]);
    expect(new Set(k).size).toBe(3);
    expect(k[0].endsWith('#1')).toBe(true);
    expect(k[1].endsWith('#2')).toBe(true);
  });
  it('do not depend on the position of OTHER lines', () => {
    const a = keyStatementRows([{ a: '9' }, { a: '1' }]);
    const b = keyStatementRows([{ a: '1' }, { a: '9' }, { a: '5' }]);
    expect(a[1]).toBe(b[0]);
  });
  it('the fingerprint changes when any cell changes and ignores the column order', () => {
    expect(fingerprint({ a: '1', b: '2' })).toBe(fingerprint({ b: '2', a: '1' }));
    expect(fingerprint({ a: '1', b: '2' })).not.toBe(fingerprint({ a: '1', b: '3' }));
  });
  it('the group id does not depend on the order of the members', () => {
    expect(groupId(['b', 'a'], ['y', 'x'])).toBe(groupId(['a', 'b'], ['x', 'y']));
  });
});

describe('money in minor units', () => {
  it('0.100 + 0.200 equals 0.300 exactly (floats would not)', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(sumMinor([toMinor('0.100', 3), toMinor('0.200', 3)])).toBe(toMinor('0.300', 3));
  });
  it('rounds half up and drops the sign', () => {
    expect(toMinor('1.2345', 3)).toBe(1235);
    expect(toMinor(-5.5, 3)).toBe(5500);
    expect(toMinor('abc', 3)).toBe(0);
    expect(fromMinor(1250, 3)).toBe(1.25);
  });
  it('follows the company decimals', () => {
    expect(toMinor('1.234', 2)).toBe(123);
    expect(toMinor('1.234', 0)).toBe(1);
  });
});

describe('dates', () => {
  it('days between two dates, absolute, null when unreadable', () => {
    expect(daysBetween('2026-11-05', '2026-11-08')).toBe(3);
    expect(daysBetween('2026-11-08', '2026-11-05')).toBe(3);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween(null, '2026-11-05')).toBeNull();
    expect(daysBetween('x', '2026-11-05')).toBeNull();
  });
});

describe('apply: nothing manual', () => {
  it('returns the ENGINE\'s own object untouched, with the engine pairs as groups', () => {
    const e = env([S('s1', 100000), S('s2', 50000)], [L('l1', 100000), L('l2', 50000)], [['s1', 'l1']]);
    const r = e.run();
    expect(r).toBe(e.engine);
    const info = e.overlay.info(r)!;
    expect(info.groups).toHaveLength(1);
    expect(info.groups[0]).toMatchObject({ origin: 'engine', shape: '1:1', statementTotal: 100000, ledgerTotal: 100000, difference: 0, sideMismatch: false });
    expect(e.overlay.groupOf(r.matched[0])).toBe(info.groups[0]);
    expect(info.manualGroups).toBe(0);
  });

  it('flags an engine pair whose sides do not mirror, and does not change it', () => {
    // statement Credit with ledger CREDIT: the page's unsigned amounts allow this
    const e = env([S('s1', 100000, 'credit')], [L('l1', 100000, 'credit')], [['s1', 'l1']]);
    const r = e.run();
    expect(r.matched).toHaveLength(1);
    expect(e.overlay.groupOf(r.matched[0])!.sideMismatch).toBe(true);
    expect(e.overlay.info(r)!.mismatched).toBe(1);
  });

  it('a statement Debit with a ledger Credit mirrors; a Debit with a Debit does not', () => {
    const ok = env([S('s1', 5000, 'debit')], [L('l1', 5000, 'credit')], [['s1', 'l1']]);
    expect(ok.overlay.groupOf(ok.run().matched[0])!.sideMismatch).toBe(false);
    const bad = env([S('s1', 5000, 'debit')], [L('l1', 5000, 'debit')], [['s1', 'l1']]);
    expect(bad.overlay.groupOf(bad.run().matched[0])!.sideMismatch).toBe(true);
  });

  it('a statement with no side never counts as a mismatch', () => {
    const e = env([S('s1', 5000, null)], [L('l1', 5000, 'debit')], [['s1', 'l1']]);
    expect(e.overlay.groupOf(e.run().matched[0])!.sideMismatch).toBe(false);
    expect(e.overlay.info(e.run())!.unsigned).toBe(true);
  });

  it('idle (dates undecided): the engine result passes through and nothing can be started', () => {
    const e = env([S('s1', 100)], [L('l1', 100)], [], { idle: true });
    const r = e.run();
    expect(r).toBe(e.engine);
    expect(e.overlay.info(r)).toMatchObject({ idle: true, groups: [] });
    expect(e.overlay.canStartFrom('statement', 's1')).toBe(false);
    expect(e.overlay.match({ statement: ['s1'], ledger: ['l1'] })).toEqual({ ok: false, reason: 'NO_RESULT' });
    expect(e.overlay.candidates('ledger', ['s1'])).toEqual([]);
  });
});

describe('manual match', () => {
  it('1:1: the pair appears, both rows leave the unmatched lists, and the overlay tells the host', () => {
    const e = env([S('s1', 100000), S('s2', 50000)], [L('l1', 100000), L('l2', 50000)]);
    e.run();
    const out = e.overlay.match({ statement: ['s1'], ledger: ['l1'] });
    expect(out.ok).toBe(true);
    const r = e.published.at(-1)!;
    expect(pairKeys(r)).toEqual(['s1>l1']);
    expect(keysOf(r.unmatchedFile1)).toEqual(['s2']);
    expect(keysOf(r.unmatchedFile2)).toEqual(['l2']);
    const g = e.overlay.info(r)!.groups[0];
    expect(g).toMatchObject({ origin: 'manual', shape: '1:1', difference: 0 });
    expect(e.overlay.info(r)!.manualGroups).toBe(1);
  });

  it('1:n: one statement line to several ledger rows becomes one pair per link that share the statement row', () => {
    const e = env([S('s1', 100000)], [L('l1', 60000), L('l2', 40000), L('l3', 7000)]);
    e.run();
    expect(e.overlay.match({ statement: ['s1'], ledger: ['l1', 'l2'] }).ok).toBe(true);
    const r = e.published.at(-1)!;
    expect(pairKeys(r)).toEqual(['s1>l1', 's1>l2']);
    expect(r.matched[0].file1).toBe(r.matched[1].file1);
    const g = e.overlay.info(r)!.groups;
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ shape: '1:n', statementTotal: 100000, ledgerTotal: 100000, difference: 0 });
    expect(keysOf(r.unmatchedFile2)).toEqual(['l3']);
  });

  it('n:1: several statement lines to one ledger row share the ledger row', () => {
    const e = env([S('s1', 60000), S('s2', 40000), S('s3', 1)], [L('l1', 100000)]);
    e.run();
    expect(e.overlay.match({ statement: ['s1', 's2'], ledger: ['l1'] }).ok).toBe(true);
    const r = e.published.at(-1)!;
    expect(pairKeys(r)).toEqual(['s1>l1', 's2>l1']);
    expect(r.matched[0].file2).toBe(r.matched[1].file2);
    expect(e.overlay.info(r)!.groups[0]).toMatchObject({ shape: 'n:1', difference: 0 });
    expect(keysOf(r.unmatchedFile1)).toEqual(['s3']);
  });

  it('0.100 + 0.200 against 0.300 is an exact match (no float residue)', () => {
    const e = env([S('s1', toMinor('0.100', 3)), S('s2', toMinor('0.200', 3))], [L('l1', toMinor('0.300', 3))]);
    e.run();
    e.overlay.match({ statement: ['s1', 's2'], ledger: ['l1'] });
    expect(e.overlay.info(e.published.at(-1)!)!.groups[0].difference).toBe(0);
  });

  it('totals that differ are allowed and stay visible as the difference (statement minus ledger)', () => {
    const e = env([S('s1', 99500)], [L('l1', 100000)]);
    e.run();
    expect(e.overlay.match({ statement: ['s1'], ledger: ['l1'] }).ok).toBe(true);
    expect(e.overlay.info(e.published.at(-1)!)!.groups[0].difference).toBe(-500);
  });

  describe('refusals', () => {
    const e = () => { const x = env([S('s1', 100), S('s2', 100), S('s3', 100, 'debit')], [L('l1', 100), L('l2', 100), L('l3', 100, 'credit'), L('l0', 0)], [['s2', 'l2']]); x.run(); return x; };

    it('never many to many', () => expect(e().overlay.match({ statement: ['s1', 's3'], ledger: ['l1', 'l3'] })).toEqual({ ok: false, reason: 'MANY_TO_MANY' }));
    it('needs both sides', () => {
      expect(e().overlay.match({ statement: [], ledger: ['l1'] })).toEqual({ ok: false, reason: 'EMPTY' });
      expect(e().overlay.match({ statement: ['s1'], ledger: [] })).toEqual({ ok: false, reason: 'EMPTY' });
    });
    it('a row that is not loaded', () => expect(e().overlay.match({ statement: ['nope'], ledger: ['l1'] })).toEqual({ ok: false, reason: 'UNKNOWN_ROW' }));
    it('a repeated key', () => expect(e().overlay.match({ statement: ['s1'], ledger: ['l1', 'l1'] })).toEqual({ ok: false, reason: 'UNKNOWN_ROW' }));
    it('a row that is already matched (unmatch it first)', () => {
      expect(e().overlay.match({ statement: ['s2'], ledger: ['l1'] })).toEqual({ ok: false, reason: 'ALREADY_MATCHED' });
      expect(e().overlay.match({ statement: ['s1'], ledger: ['l2'] })).toEqual({ ok: false, reason: 'ALREADY_MATCHED' });
    });
    it('a row with no amount', () => expect(e().overlay.match({ statement: ['s1'], ledger: ['l0'] })).toEqual({ ok: false, reason: 'ZERO_AMOUNT' }));
    it('statement lines on different sides', () => {
      const x = env([S('s1', 100, 'credit'), S('s2', 100, 'debit')], [L('l1', 200)]);
      x.run();
      expect(x.overlay.match({ statement: ['s1', 's2'], ledger: ['l1'] })).toEqual({ ok: false, reason: 'MIXED_STATEMENT_SIDES' });
    });
    it('a statement line with a side mixed with one without', () => {
      const x = env([S('s1', 100, 'credit'), S('s2', 100, null)], [L('l1', 200)]);
      x.run();
      expect(x.overlay.match({ statement: ['s1', 's2'], ledger: ['l1'] })).toEqual({ ok: false, reason: 'MIXED_STATEMENT_SIDES' });
    });
    it('ledger rows on different sides', () => {
      const x = env([S('s1', 200)], [L('l1', 100, 'debit'), L('l2', 100, 'credit')]);
      x.run();
      expect(x.overlay.match({ statement: ['s1'], ledger: ['l1', 'l2'] })).toEqual({ ok: false, reason: 'MIXED_LEDGER_SIDES' });
    });
    it('the SIDE RULE: a statement Credit does not pair with a ledger Credit, nor a Debit with a Debit', () => {
      const x = e();
      expect(x.overlay.match({ statement: ['s1'], ledger: ['l3'] })).toEqual({ ok: false, reason: 'SIDES_DO_NOT_MIRROR' });
      expect(x.overlay.match({ statement: ['s3'], ledger: ['l1'] })).toEqual({ ok: false, reason: 'SIDES_DO_NOT_MIRROR' });
    });
    it('a refused match changes nothing and publishes nothing', () => {
      const x = e();
      const before = x.published.length;
      x.overlay.match({ statement: ['s1'], ledger: ['l3'] });
      expect(x.published.length).toBe(before);
    });
    it('check() never changes anything either', () => {
      const x = e();
      expect(x.overlay.check({ statement: ['s1'], ledger: ['l1'] }).ok).toBe(true);
      expect(x.published).toHaveLength(0);
    });
  });

  describe('explicit confirmations', () => {
    it('a statement with no Credit/Debit side needs the user to confirm', () => {
      const e = env([S('s1', 100, null)], [L('l1', 100)]);
      e.run();
      expect(e.overlay.match({ statement: ['s1'], ledger: ['l1'] })).toEqual({ ok: false, reason: 'NEEDS_UNSIGNED_CONFIRM' });
      const ok = e.overlay.match({ statement: ['s1'], ledger: ['l1'], confirmUnsigned: true });
      expect(ok.ok && ok.group.unsigned).toBe(true);
    });
    it('an unsigned statement still needs its ledger rows to be on one side', () => {
      const e = env([S('s1', 200, null)], [L('l1', 100, 'debit'), L('l2', 100, 'credit')]);
      e.run();
      expect(e.overlay.match({ statement: ['s1'], ledger: ['l1', 'l2'], confirmUnsigned: true })).toEqual({ ok: false, reason: 'MIXED_LEDGER_SIDES' });
    });
    it('a ledger row that belongs to another period needs an explicit confirm, and the group says so', () => {
      const e = env([S('s1', 100)], [L('l1', 100, 'debit', '2026-11-05', { taggedElsewhere: true })]);
      e.run();
      expect(e.overlay.match({ statement: ['s1'], ledger: ['l1'] })).toEqual({ ok: false, reason: 'NEEDS_TAGGED_CONFIRM' });
      const ok = e.overlay.match({ statement: ['s1'], ledger: ['l1'], confirmTagged: true });
      expect(ok.ok && ok.group.taggedElsewhere).toBe(true);
    });
    it('the confirmations do not replace the other rules', () => {
      const e = env([S('s1', 100, 'credit')], [L('l1', 100, 'credit', '2026-11-05', { taggedElsewhere: true })]);
      e.run();
      expect(e.overlay.match({ statement: ['s1'], ledger: ['l1'], confirmTagged: true, confirmUnsigned: true })).toEqual({ ok: false, reason: 'SIDES_DO_NOT_MIRROR' });
    });
  });
});

describe('unmatch and veto', () => {
  it('an engine pair: both rows go back to unmatched and stay out of auto-matching, even when the engine runs again', () => {
    const e = env([S('s1', 100), S('s2', 100)], [L('l1', 100), L('l2', 100)], [['s1', 'l1'], ['s2', 'l2']]);
    const r = e.run();
    const id = e.overlay.info(r)!.groups.find(g => g.statement[0] === 's1')!.id;
    expect(e.overlay.unmatch(id)).toBe(true);
    const after = e.published.at(-1)!;
    expect(pairKeys(after)).toEqual(['s2>l2']);
    expect(keysOf(after.unmatchedFile1)).toEqual(['s1']);
    expect(keysOf(after.unmatchedFile2)).toEqual(['l1']);
    // run the whole thing again (same session): still unmatched
    const again = e.run();
    expect(pairKeys(again)).toEqual(['s2>l2']);
    expect(e.overlay.info(again)!.vetoed).toBe(2);
  });

  it('a manual group: unmatching it removes it and vetoes its rows', () => {
    const e = env([S('s1', 100)], [L('l1', 100)], [['s1', 'l1']]);
    e.run();
    e.overlay.unmatch(e.overlay.info(e.run())!.groups[0].id);
    e.run();
    e.overlay.match({ statement: ['s1'], ledger: ['l1'] });
    const manual = e.published.at(-1)!;
    expect(e.overlay.info(manual)!.groups[0].origin).toBe('manual');
    e.overlay.unmatch(e.overlay.info(manual)!.groups[0].id);
    const gone = e.published.at(-1)!;
    expect(gone.matched).toEqual([]);
    expect(e.overlay.info(gone)!.manualGroups).toBe(0);
    expect(e.overlay.info(gone)!.vetoed).toBe(2);
  });

  it('a whole 1:n group is dissolved at once', () => {
    const e = env([S('s1', 100)], [L('l1', 60), L('l2', 40)]);
    e.run();
    e.overlay.match({ statement: ['s1'], ledger: ['l1', 'l2'] });
    const id = e.overlay.info(e.published.at(-1)!)!.groups[0].id;
    e.overlay.unmatch(id);
    const r = e.published.at(-1)!;
    expect(r.matched).toEqual([]);
    expect(keysOf(r.unmatchedFile2).sort()).toEqual(['l1', 'l2']);
  });

  it('an unknown group id does nothing', () => {
    const e = env([S('s1', 100)], [L('l1', 100)], [['s1', 'l1']]);
    e.run();
    expect(e.overlay.unmatch('g:nope>nope')).toBe(false);
    expect(e.published).toHaveLength(0);
  });

  it('a vetoed row can still be matched by hand (the manual choice clears its veto)', () => {
    const e = env([S('s1', 100)], [L('l1', 100), L('l2', 100)], [['s1', 'l1']]);
    e.run();
    e.overlay.unmatch(e.overlay.info(e.run())!.groups[0].id);
    e.run();
    expect(e.overlay.match({ statement: ['s1'], ledger: ['l2'] }).ok).toBe(true);
    const r = e.published.at(-1)!;
    expect(pairKeys(r)).toEqual(['s1>l2']);
    expect(keysOf(r.unmatchedFile2)).toEqual(['l1']);
  });

  it('reset: every manual match and unmatch is forgotten and the engine\'s own result is back', () => {
    const e = env([S('s1', 100), S('s2', 100)], [L('l1', 100), L('l2', 100)], [['s1', 'l1']]);
    e.run();
    e.overlay.match({ statement: ['s2'], ledger: ['l2'] });
    e.overlay.unmatch(e.overlay.info(e.run())!.groups.find(g => g.origin === 'engine')!.id);
    e.overlay.reset();
    const r = e.published.at(-1)!;
    expect(r).toBe(e.engine);
    expect(pairKeys(r)).toEqual(['s1>l1']);
    expect(e.overlay.info(r)!.manualGroups).toBe(0);
  });
});

describe('manual has priority and the state survives a re-run', () => {
  it('a ledger row claimed by hand is NOT given to another statement line by a later auto-match', () => {
    const statement = [S('s1', 100), S('s2', 100)];
    const ledger = [L('l1', 100)];
    const first = env(statement, ledger);
    first.run();
    first.overlay.match({ statement: ['s1'], ledger: ['l1'] });
    // later the engine (a wider tolerance, say) wants to pair s2 with l1
    const later = env(statement, ledger, [['s2', 'l1']], { scope: first.scope });
    const r = first.overlay.apply(later.engine, later.input());
    expect(pairKeys(r)).toEqual(['s1>l1']);                      // the manual pair stands
    expect(keysOf(r.unmatchedFile1)).toEqual(['s2']);            // s2 did NOT get l1
    expect(keysOf(r.unmatchedFile2)).toEqual([]);
  });

  it('the engine is re-run WITHOUT the claimed rows, so the freed ones can still find other partners', () => {
    const e = env([S('s1', 100), S('s2', 100)], [L('l1', 100), L('l2', 100)], [['s1', 'l1'], ['s2', 'l2']]);
    e.run();
    // unmatch s1>l1, then match s1 by hand to l2? l2 is auto-matched with s2: unmatch that too
    const ids = e.overlay.info(e.run())!.groups;
    e.overlay.unmatch(ids[0].id);
    e.overlay.unmatch(e.overlay.info(e.published.at(-1)!)!.groups[0].id);
    expect(e.overlay.match({ statement: ['s1'], ledger: ['l2'] }).ok).toBe(true);
    const r = e.published.at(-1)!;
    expect(pairKeys(r)).toEqual(['s1>l2']);
    expect(keysOf(r.unmatchedFile1)).toEqual(['s2']);
    expect(keysOf(r.unmatchedFile2)).toEqual(['l1']);
  });

  it('the state is keyed by row keys: new row OBJECTS with the same keys (a re-run) keep the manual match', () => {
    const scope = {};
    const first = env([S('s1', 100), S('s2', 100)], [L('l1', 100)], [], { scope });
    first.run();
    first.overlay.match({ statement: ['s1'], ledger: ['l1'] });
    // the same statement again, as fresh objects
    const statement = [S('s1', 100), S('s2', 100)];
    const ledger = [L('l1', 100)];
    const second = env(statement, ledger, [], { scope });
    const r = first.overlay.apply(second.engine, second.input());
    expect(pairKeys(r)).toEqual(['s1>l1']);
    expect(r.matched[0].file1).toBe(statement[0].row);                      // the NEW objects, not the old ones
  });

  it('another file (another scope) starts with an empty state', () => {
    const first = env([S('s1', 100)], [L('l1', 100)]);
    first.run();
    first.overlay.match({ statement: ['s1'], ledger: ['l1'] });
    const other = env([S('s1', 100)], [L('l1', 100)]);                      // same keys, another scope object
    const r = first.overlay.apply(other.engine, other.input());
    expect(r).toBe(other.engine);
    expect(r.matched).toEqual([]);
  });

  it('a row that is no longer loaded drops its manual match, and says so (stale)', () => {
    const scope = {};
    const first = env([S('s1', 100), S('s2', 100)], [L('l1', 100), L('l2', 100)], [], { scope });
    first.run();
    first.overlay.match({ statement: ['s1'], ledger: ['l1'] });
    first.overlay.match({ statement: ['s2'], ledger: ['l2'] });
    const next = env([S('s1', 100), S('s2', 100)], [L('l2', 100)], [], { scope });   // l1 is gone
    const r = first.overlay.apply(next.engine, next.input());
    expect(pairKeys(r)).toEqual(['s2>l2']);
    expect(keysOf(r.unmatchedFile1)).toEqual(['s1']);
    expect(first.overlay.info(r)!.stale).toBe(1);
  });

  it('a veto on a row that is gone is forgotten silently (not counted as stale); a veto on a row still loaded stays', () => {
    const scope = {};
    const first = env([S('s1', 100)], [L('l1', 100)], [['s1', 'l1']], { scope });
    first.overlay.unmatch(first.overlay.info(first.run())!.groups[0].id);
    const next = env([S('s1', 100)], [], [], { scope });
    const r = first.overlay.apply(next.engine, next.input());
    expect(first.overlay.info(r)).toMatchObject({ stale: 0, vetoed: 1 });         // only the statement row (still loaded) stays vetoed
  });
});

describe('the final result feeds Save as in-progress', () => {
  const tx = (id: string): ReconciliationTransaction => ({ id, reference: 'Invoice Payment', referenceId: null, referenceNumber: id, transactionDetails: '', date: '2026-11-05', Debit: 1, Credit: 0, reconcile: false } as ReconciliationTransaction);
  const books = ['l1', 'l2', 'l3'].map(tx);

  it('1:n: every ledger row of the group is sent, once', () => {
    const e = env([S('s1', 100)], [L('l1', 60), L('l2', 40), L('l3', 5)]);
    e.run();
    e.overlay.match({ statement: ['s1'], ledger: ['l1', 'l2'] });
    const rows = matchedLedgerRows(e.published.at(-1)!.matched, books);
    expect(rows.rows.map(r => r.id)).toEqual(['l1', 'l2']);
    expect(rows.unresolved).toBe(0);
  });

  it('n:1: the one ledger row is sent ONCE, not once per statement line', () => {
    const e = env([S('s1', 60), S('s2', 40)], [L('l1', 100)]);
    e.run();
    e.overlay.match({ statement: ['s1', 's2'], ledger: ['l1'] });
    const r = e.published.at(-1)!;
    expect(r.matched).toHaveLength(2);
    const rows = matchedLedgerRows(r.matched, books);
    expect(rows.rows.map(x => x.id)).toEqual(['l1']);
  });

  it('manual and engine matches together, an unmatched pair left out', () => {
    const e = env([S('s1', 100), S('s2', 100), S('s3', 100)], [L('l1', 100), L('l2', 100), L('l3', 100)], [['s1', 'l1'], ['s2', 'l2']]);
    e.run();
    e.overlay.unmatch(e.overlay.info(e.run())!.groups.find(g => g.statement[0] === 's2')!.id);
    e.overlay.match({ statement: ['s3'], ledger: ['l3'] });
    const rows = matchedLedgerRows(e.published.at(-1)!.matched, books);
    expect(rows.rows.map(x => x.id).sort()).toEqual(['l1', 'l3']);
  });
});

describe('candidates for the picker', () => {
  it('only unmatched rows with a size and the MIRRORED side, nearest date first', () => {
    const e = env(
      [S('s1', 100000, 'credit', '2026-11-10'), S('s2', 100000, 'credit', '2026-11-10')],
      [L('far', 100000, 'debit', '2026-11-20'), L('near', 100000, 'debit', '2026-11-11'), L('same', 100000, 'debit', '2026-11-10'),
       L('wrongSide', 100000, 'credit', '2026-11-10'), L('zero', 0, 'debit', '2026-11-10'), L('taken', 100000, 'debit', '2026-11-10')],
      [['s1', 'taken']],
    );
    e.run();
    const keys = e.overlay.candidates('ledger', ['s2']).map(c => c.key);
    expect(keys).toEqual(['same', 'near', 'far']);
    expect(keys).not.toContain('wrongSide');
    expect(keys).not.toContain('zero');
    expect(keys).not.toContain('taken');
  });

  it('ties go to the closest amount, then to the key: the same order every time', () => {
    const e = env([S('s1', 100000)], [L('b', 90000), L('a', 90000), L('exact', 100000), L('c', 95000)]);
    e.run();
    expect(e.overlay.candidates('ledger', ['s1']).map(c => c.key)).toEqual(['exact', 'c', 'a', 'b']);
  });

  it('an unreadable date goes last', () => {
    const e = env([S('s1', 100)], [L('nodate', 100, 'debit', null), L('dated', 100, 'debit', '2026-12-30')]);
    e.run();
    expect(e.overlay.candidates('ledger', ['s1']).map(c => c.key)).toEqual(['dated', 'nodate']);
  });

  it('search filters on reference, description, date and amount', () => {
    const e = env([S('s1', 100)], [L('l1', 123456, 'debit', '2026-11-05', { reference: 'INV-77', description: 'Ali Traders' }), L('l2', 50000, 'debit', '2026-11-06', { reference: 'INV-88' })]);
    e.run();
    expect(e.overlay.candidates('ledger', ['s1'], 'inv-77').map(c => c.key)).toEqual(['l1']);
    expect(e.overlay.candidates('ledger', ['s1'], 'ali').map(c => c.key)).toEqual(['l1']);
    expect(e.overlay.candidates('ledger', ['s1'], '2026-11-06').map(c => c.key)).toEqual(['l2']);
    expect(e.overlay.candidates('ledger', ['s1'], '123.456').map(c => c.key)).toEqual(['l1']);
    expect(e.overlay.candidates('ledger', ['s1'], 'zzz')).toEqual([]);
  });

  it('for a ledger row: statement lines on the mirrored side (or with no side), nearest first', () => {
    const e = env(
      [S('c1', 100, 'credit', '2026-11-05'), S('d1', 100, 'debit', '2026-11-05'), S('u1', 100, null, '2026-11-08')],
      [L('l1', 100, 'debit', '2026-11-05')],
    );
    e.run();
    expect(e.overlay.candidates('statement', ['l1']).map(c => c.key)).toEqual(['c1', 'u1']);
  });

  it('an anchor with no side offers either ledger side', () => {
    const e = env([S('u', 100, null)], [L('d', 100, 'debit'), L('c', 100, 'credit')]);
    e.run();
    expect(e.overlay.candidates('ledger', ['u']).map(c => c.key).sort()).toEqual(['c', 'd']);
  });

  it('reports the days from the anchor', () => {
    const e = env([S('s1', 100, 'credit', '2026-11-05')], [L('l1', 100, 'debit', '2026-11-08')]);
    e.run();
    expect(e.overlay.candidates('ledger', ['s1'])[0].days).toBe(3);
  });
});

describe('canStartFrom', () => {
  it('an unmatched row with a size: yes. A matched row, a row with no amount, an unknown key: no', () => {
    const e = env([S('s1', 100), S('s2', 100), S('z', 0)], [L('l1', 100), L('l2', 100)], [['s2', 'l2']]);
    e.run();
    expect(e.overlay.canStartFrom('statement', 's1')).toBe(true);
    expect(e.overlay.canStartFrom('statement', 's2')).toBe(false);
    expect(e.overlay.canStartFrom('statement', 'z')).toBe(false);
    expect(e.overlay.canStartFrom('statement', 'nope')).toBe(false);
    expect(e.overlay.canStartFrom('ledger', 'l1')).toBe(true);
    expect(e.overlay.canStartFrom('ledger', 'l2')).toBe(false);
  });
});

describe('rows are found from the engine\'s objects', () => {
  it('statementKeyOf / ledgerKeyOf by identity', () => {
    const e = env([S('s1', 100)], [L('l1', 100)]);
    e.run();
    expect(e.overlay.statementKeyOf(e.input().statement[0].row)).toBe('s1');
    expect(e.overlay.ledgerKeyOf(e.input().ledger[0].row)).toBe('l1');
    expect(e.overlay.statementKeyOf({ k: 'x' })).toBeNull();
  });
});
