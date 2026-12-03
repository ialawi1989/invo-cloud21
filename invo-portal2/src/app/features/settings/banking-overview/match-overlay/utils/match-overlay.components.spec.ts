import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { ModalService } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { MatchOverlay } from './match-overlay';
import { MatchOverlayBarComponent } from '../match-overlay-bar/match-overlay-bar.component';
import { MatchPickerDialogComponent, MatchPickerData } from '../match-picker-dialog/match-picker-dialog.component';
import { MatchRowActionComponent } from '../match-row-action/match-row-action.component';
import { CsvRow, LedgerLine, OverlayInput, ReconciliationResult, Side, StatementLine } from '../models/match-overlay.types';

const S = (key: string, minor: number, side: Side | null = 'credit', dateIso: string | null = '2026-11-05'): StatementLine =>
  ({ key, row: { k: key }, side, minor, dateIso, reference: `ref-${key}`, description: `desc-${key}` });
const L = (key: string, minor: number, side: Side = 'debit', dateIso: string | null = '2026-11-05', tagged = false): LedgerLine =>
  ({ key, row: { k: key, __id: key }, side, minor, dateIso, reference: `lref-${key}`, description: `ldesc-${key}`, taggedElsewhere: tagged });

function setup(statement: StatementLine[], ledger: LedgerLine[], auto: [string, string][] = [], idle = false) {
  const scope = {};
  const engineFor = (s: readonly CsvRow[], l: readonly CsvRow[]): ReconciliationResult => {
    const sRow = (k: string) => statement.find(x => x.key === k)!.row;
    const lRow = (k: string) => ledger.find(x => x.key === k)!.row;
    const matched = auto.filter(([a, b]) => s.includes(sRow(a)) && l.includes(lRow(b))).map(([a, b]) => ({ file1: sRow(a), file2: lRow(b), matchedBy: 'amount-date' as const }));
    return { matched, unmatchedFile1: s.filter(r => !matched.some(m => m.file1 === r)), unmatchedFile2: l.filter(r => !matched.some(m => m.file2 === r)) };
  };
  const input: OverlayInput = { scope, idle, afterDecimal: 3, statement, ledger, rerun: (s, l) => engineFor(s, l) };
  let current: ReconciliationResult;
  const overlay = new MatchOverlay({ publish: r => { current = r; } });
  const engine = engineFor(statement.map(x => x.row), ledger.map(x => x.row));
  current = overlay.apply(engine, input);
  return { overlay, result: () => current, statement, ledger };
}

describe('MatchRowActionComponent', () => {
  let open: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    open = vi.fn();
    TestBed.configureTestingModule({ providers: [provideTranslateService({ fallbackLang: 'en' }), { provide: ModalService, useValue: { open } }] });
  });

  const render = (s: ReturnType<typeof setup>, mode: 'statement' | 'ledger' | 'matched', row: CsvRow, pair: any = null) => {
    const f = TestBed.createComponent(MatchRowActionComponent);
    f.componentRef.setInput('overlay', s.overlay);
    f.componentRef.setInput('result', s.result());
    f.componentRef.setInput('row', row);
    f.componentRef.setInput('mode', mode);
    f.componentRef.setInput('pair', pair);
    f.detectChanges();
    return { f, el: f.nativeElement as HTMLElement, c: f.componentInstance };
  };

  it('an unmatched statement line offers "Match..."', () => {
    const s = setup([S('s1', 100)], [L('l1', 100)]);
    const { el } = render(s, 'statement', s.statement[0].row);
    expect(el.querySelector('button')?.textContent).toContain('MATCH_OVERLAY.MATCH');
  });

  it('an unmatched ledger row offers "Match..." too', () => {
    const s = setup([S('s1', 100)], [L('l1', 100)]);
    expect(render(s, 'ledger', s.ledger[0].row).el.querySelector('button')).not.toBeNull();
  });

  it('a row with no amount offers nothing', () => {
    const s = setup([S('s0', 0)], [L('l1', 100)]);
    expect(render(s, 'statement', s.statement[0].row).el.querySelector('button')).toBeNull();
  });

  it('while the overlay is idle (Date order undecided) nothing is offered', () => {
    const s = setup([S('s1', 100)], [L('l1', 100)], [], true);
    expect(render(s, 'statement', s.statement[0].row).el.textContent?.trim()).toBe('');
  });

  it('pressing "Match..." opens the picker for the other side with the row as its anchor', async () => {
    const s = setup([S('s1', 100)], [L('l1', 100)]);
    const { c } = render(s, 'statement', s.statement[0].row);
    await c.match();
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][1].data).toMatchObject({ pick: 'ledger', anchor: 's1' });
    expect(open.mock.calls[0][1].data.overlay).toBe(s.overlay);
    await render(s, 'ledger', s.ledger[0].row).c.match();
    expect(open.mock.calls[1][1].data).toMatchObject({ pick: 'statement', anchor: 'l1' });
  });

  it('a matched pair shows "Unmatch", and pressing it dissolves the group', () => {
    const s = setup([S('s1', 100)], [L('l1', 100)], [['s1', 'l1']]);
    const pair = s.result().matched[0];
    const { el } = render(s, 'matched', pair.file1, pair);
    const btn = el.querySelector('button')!;
    expect(btn.textContent).toContain('MATCH_OVERLAY.UNMATCH');
    btn.click();
    expect(s.result().matched).toEqual([]);
  });

  it('a manual match is badged "Manual"; an engine match is not', () => {
    const s = setup([S('s1', 100), S('s2', 100)], [L('l1', 100), L('l2', 100)], [['s1', 'l1']]);
    s.overlay.match({ statement: ['s2'], ledger: ['l2'] });
    const [manual, engine] = [s.result().matched.find(p => p.file1['k'] === 's2')!, s.result().matched.find(p => p.file1['k'] === 's1')!];
    expect(render(s, 'matched', manual.file1, manual).el.textContent).toContain('BADGE_MANUAL');
    expect(render(s, 'matched', engine.file1, engine).el.textContent).not.toContain('BADGE_MANUAL');
  });

  it('a 1:n and an n:1 group say so', () => {
    const a = setup([S('s1', 100)], [L('l1', 60), L('l2', 40)]);
    a.overlay.match({ statement: ['s1'], ledger: ['l1', 'l2'] });
    expect(render(a, 'matched', a.result().matched[0].file1, a.result().matched[0]).el.textContent).toContain('SHAPE_ONE_TO_MANY');
    const b = setup([S('s1', 60), S('s2', 40)], [L('l1', 100)]);
    b.overlay.match({ statement: ['s1', 's2'], ledger: ['l1'] });
    expect(render(b, 'matched', b.result().matched[0].file1, b.result().matched[0]).el.textContent).toContain('SHAPE_MANY_TO_ONE');
  });

  it('an engine pair whose sides do not mirror is FLAGGED (and stays matched)', () => {
    const s = setup([S('s1', 100, 'credit')], [L('l1', 100, 'credit')], [['s1', 'l1']]);
    const pair = s.result().matched[0];
    expect(s.result().matched).toHaveLength(1);
    expect(render(s, 'matched', pair.file1, pair).el.textContent).toContain('SIDES_DIFFER');
  });

  it('a pair that includes a row of another period is flagged', () => {
    const s = setup([S('s1', 100)], [L('l1', 100, 'debit', '2026-11-05', true)], [['s1', 'l1']]);
    const pair = s.result().matched[0];
    expect(render(s, 'matched', pair.file1, pair).el.textContent).toContain('TAGGED');
  });
});

describe('MatchOverlayBarComponent', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideTranslateService({ fallbackLang: 'en' })] }));
  const render = (s: ReturnType<typeof setup>) => {
    const f = TestBed.createComponent(MatchOverlayBarComponent);
    f.componentRef.setInput('overlay', s.overlay);
    f.componentRef.setInput('result', s.result());
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  };

  it('says nothing when there is nothing to say', () => {
    expect(render(setup([S('s1', 100)], [L('l1', 100)], [['s1', 'l1']])).textContent?.trim()).toBe('');
  });

  it('after a manual change: how many, and "Reset manual changes", which brings the engine\'s result back', () => {
    const s = setup([S('s1', 100)], [L('l1', 100)]);
    s.overlay.match({ statement: ['s1'], ledger: ['l1'] });
    const el = render(s);
    expect(el.textContent).toContain('MANUAL_COUNT');
    el.querySelector<HTMLButtonElement>('button')!.click();
    expect(s.result().matched).toEqual([]);
  });

  it('after an unmatch it counts the rows kept out of auto-matching', () => {
    const s = setup([S('s1', 100)], [L('l1', 100)], [['s1', 'l1']]);
    s.overlay.unmatch(s.overlay.info(s.result())!.groups[0].id);
    expect(render(s).textContent).toContain('VETOED_COUNT');
  });

  it('idle: explains that the Date order has to be chosen first', () => {
    expect(render(setup([S('s1', 100)], [L('l1', 100)], [], true)).textContent).toContain('IDLE_NOTE');
  });

  it('an unsigned statement and mismatched sides are announced', () => {
    expect(render(setup([S('s1', 100, null)], [L('l1', 100)])).textContent).toContain('UNSIGNED_NOTE');
    expect(render(setup([S('s1', 100, 'credit')], [L('l1', 100, 'credit')], [['s1', 'l1']])).textContent).toContain('MISMATCH_NOTE');
  });

  it('a manual match dropped because a row is gone is announced', () => {
    const scope = {};
    const statement = [S('s1', 100)];
    const first = [L('l1', 100)];
    const mk = (ledger: LedgerLine[]): OverlayInput => ({ scope, idle: false, afterDecimal: 3, statement, ledger, rerun: (s, l) => ({ matched: [], unmatchedFile1: [...s], unmatchedFile2: [...l] }) });
    let cur: ReconciliationResult;
    const overlay = new MatchOverlay({ publish: r => { cur = r; } });
    cur = overlay.apply({ matched: [], unmatchedFile1: [statement[0].row], unmatchedFile2: [first[0].row] }, mk(first));
    overlay.match({ statement: ['s1'], ledger: ['l1'] });
    cur = overlay.apply({ matched: [], unmatchedFile1: [statement[0].row], unmatchedFile2: [] }, mk([]));
    const f = TestBed.createComponent(MatchOverlayBarComponent);
    f.componentRef.setInput('overlay', overlay);
    f.componentRef.setInput('result', cur);
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).textContent).toContain('STALE_NOTE');
  });
});

describe('MatchPickerDialogComponent', () => {
  let close: ReturnType<typeof vi.fn>;
  beforeEach(() => { close = vi.fn(); });

  const open = (s: ReturnType<typeof setup>, pick: 'ledger' | 'statement', anchor: string) => {
    const data: MatchPickerData = { overlay: s.overlay, pick, anchor };
    TestBed.configureTestingModule({
      providers: [provideTranslateService({ fallbackLang: 'en' }), { provide: MODAL_DATA, useValue: data }, { provide: MODAL_REF, useValue: { close, setResult: vi.fn() } }],
    });
    const f = TestBed.createComponent(MatchPickerDialogComponent);
    f.detectChanges();
    return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement };
  };
  const pickRow = (el: HTMLElement, i: number) => { el.querySelectorAll<HTMLInputElement>('.mp-row input[type=checkbox]')[i].click(); };

  it('lists the compatible rows, nearest date first, and nothing is chosen at first', () => {
    const s = setup([S('s1', 100000, 'credit', '2026-11-10')], [L('far', 100000, 'debit', '2026-11-20'), L('near', 100000, 'debit', '2026-11-11'), L('wrong', 100000, 'credit', '2026-11-10')]);
    const { c, el } = open(s, 'ledger', 's1');
    expect(c.candidates().map(x => x.key)).toEqual(['near', 'far']);
    expect(el.querySelectorAll('.mp-item')).toHaveLength(2);
    expect(c.canConfirm()).toBe(false);
  });

  it('choosing rows shows both totals and the difference; a difference warns but does not block', () => {
    const s = setup([S('s1', 100000)], [L('l1', 60000), L('l2', 30000)]);
    const { c, el, f } = open(s, 'ledger', 's1');
    pickRow(el, 0); pickRow(el, 1); f.detectChanges();
    expect(c.chosenMinor()).toBe(90000);
    expect(c.difference()).toBe(10000);                       // statement minus ledger
    expect(el.querySelector('.mp-totals')).not.toBeNull();
    expect(el.textContent).toContain('TOTALS_DIFFER');
    expect(c.canConfirm()).toBe(true);
  });

  it('exact totals: no warning', () => {
    const s = setup([S('s1', 100000)], [L('l1', 60000), L('l2', 40000)]);
    const { c, el, f } = open(s, 'ledger', 's1');
    pickRow(el, 0); pickRow(el, 1); f.detectChanges();
    expect(c.difference()).toBe(0);
    expect(el.textContent).not.toContain('TOTALS_DIFFER');
  });

  it('confirm makes the match and closes', () => {
    const s = setup([S('s1', 100000)], [L('l1', 100000)]);
    const { c, el, f } = open(s, 'ledger', 's1');
    pickRow(el, 0); f.detectChanges();
    c.confirm();
    expect(close).toHaveBeenCalledWith(true);
    expect(s.result().matched).toHaveLength(1);
    expect(s.overlay.info(s.result())!.manualGroups).toBe(1);
  });

  it('a ledger row of another period: the confirm button stays off until the explicit confirmation is ticked', () => {
    const s = setup([S('s1', 100000)], [L('l1', 100000, 'debit', '2026-11-05', true)]);
    const { c, el, f } = open(s, 'ledger', 's1');
    pickRow(el, 0); f.detectChanges();
    expect(c.needsTagged()).toBe(true);
    expect(c.canConfirm()).toBe(false);
    el.querySelector<HTMLInputElement>('.mp-check input')!.click(); f.detectChanges();
    expect(c.canConfirm()).toBe(true);
    c.confirm();
    expect(s.overlay.info(s.result())!.groups[0].taggedElsewhere).toBe(true);
  });

  it('an unsigned statement: the user must confirm it too', () => {
    const s = setup([S('s1', 100000, null)], [L('l1', 100000)]);
    const { c, el, f } = open(s, 'ledger', 's1');
    pickRow(el, 0); f.detectChanges();
    expect(c.needsUnsigned()).toBe(true);
    expect(c.canConfirm()).toBe(false);
    el.querySelector<HTMLInputElement>('.mp-check input')!.click(); f.detectChanges();
    expect(c.canConfirm()).toBe(true);
  });

  it('a ledger row as the anchor: pick several statement lines (n:1)', () => {
    const s = setup([S('s1', 60000), S('s2', 40000)], [L('l1', 100000)]);
    const { c, el, f } = open(s, 'statement', 'l1');
    pickRow(el, 0); pickRow(el, 1); f.detectChanges();
    expect(c.difference()).toBe(0);
    c.confirm();
    expect(s.overlay.info(s.result())!.groups[0].shape).toBe('n:1');
  });

  it('the search narrows the list', () => {
    const s = setup([S('s1', 100)], [L('l1', 100), L('l2', 100)]);
    const { c, f } = open(s, 'ledger', 's1');
    c.onSearch('lref-l2'); f.detectChanges();
    expect(c.candidates().map(x => x.key)).toEqual(['l2']);
  });

  it('nothing to pair: says so', () => {
    const s = setup([S('s1', 100)], []);
    expect(open(s, 'ledger', 's1').el.textContent).toContain('NONE_FOUND');
  });

  it('a refusal by the overlay is shown instead of closing', () => {
    const s = setup([S('s1', 100000)], [L('l1', 100000)]);
    const { c, el, f } = open(s, 'ledger', 's1');
    pickRow(el, 0); f.detectChanges();
    s.overlay.match({ statement: ['s1'], ledger: ['l1'] });         // someone else matched it meanwhile
    c.confirm();
    expect(close).not.toHaveBeenCalled();
    expect(c.refusal()).toBe('ALREADY_MATCHED');
  });

  it('cancel closes without changing anything', () => {
    const s = setup([S('s1', 100)], [L('l1', 100)]);
    const { c } = open(s, 'ledger', 's1');
    c.cancel();
    expect(close).toHaveBeenCalledWith(false);
    expect(s.result().matched).toEqual([]);
  });

  it('shows the side of every row in words: statement Credit / ledger Debit', () => {
    const s = setup([S('s1', 100, 'credit')], [L('l1', 100, 'debit')]);
    const { el } = open(s, 'ledger', 's1');
    expect(el.textContent).toContain('SIDE.STATEMENT_CREDIT');
    expect(el.textContent).toContain('SIDE.LEDGER_DEBIT');
  });
});
