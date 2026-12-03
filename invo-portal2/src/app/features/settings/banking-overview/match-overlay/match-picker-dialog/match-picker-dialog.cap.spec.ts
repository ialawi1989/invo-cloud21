import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi } from 'vitest';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';

import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { MatchOverlay } from '../utils/match-overlay';
import { MatchPickerData, MatchPickerDialogComponent, PICKER_PAGE } from './match-picker-dialog.component';
import { LedgerLine, OverlayInput, ReconciliationResult, StatementLine } from '../models/match-overlay.types';

// Phase 4C: the picker draws only a window of a long list. Search, order, totals and confirm work on the whole list.
const key = (i: number) => `l${String(i).padStart(4, '0')}`;

function setup(count: number) {
  const statement: StatementLine[] = [{ key: 's1', row: { k: 's1' }, side: 'credit', minor: 100, dateIso: '2026-11-05', reference: 'ref', description: 'anchor' }];
  const ledger: LedgerLine[] = Array.from({ length: count }, (_, i) => ({
    key: key(i), row: { k: key(i), __id: key(i) }, side: 'debit', minor: 100, dateIso: '2026-11-05', reference: `lref-${key(i)}`, description: `ldesc-${key(i)}`, taggedElsewhere: false,
  }));
  const engine = (): ReconciliationResult => ({ matched: [], unmatchedFile1: statement.map(x => x.row), unmatchedFile2: ledger.map(x => x.row) });
  const input: OverlayInput = { scope: {}, idle: false, afterDecimal: 3, statement, ledger, rerun: (s, l) => ({ matched: [], unmatchedFile1: [...s], unmatchedFile2: [...l] }) };
  let current: ReconciliationResult;
  const overlay = new MatchOverlay({ publish: r => { current = r; } });
  current = overlay.apply(engine(), input);
  return { overlay, result: () => current };
}

function open(count: number) {
  const s = setup(count);
  const close = vi.fn();
  const data: MatchPickerData = { overlay: s.overlay, pick: 'ledger', anchor: 's1' };
  TestBed.configureTestingModule({
    providers: [provideTranslateService({ fallbackLang: 'en' }), { provide: MODAL_DATA, useValue: data }, { provide: MODAL_REF, useValue: { close, setResult: vi.fn() } }],
  });
  const f = TestBed.createComponent(MatchPickerDialogComponent);
  f.detectChanges();
  const el = f.nativeElement as HTMLElement;
  const drawn = () => el.querySelectorAll('.mp-item').length;
  const more = () => el.querySelector<HTMLButtonElement>('.mp-more button');
  const loadMore = () => { more()!.click(); f.detectChanges(); };
  const tick = (i: number) => { el.querySelectorAll<HTMLInputElement>('.mp-row input[type=checkbox]')[i].click(); f.detectChanges(); };
  return { ...s, f, c: f.componentInstance, el, close, drawn, more, loadMore, tick };
}

describe('MatchPickerDialogComponent with thousands of rows', () => {
  it('draws only the first 200 of 5000 and says how many there are', () => {
    const p = open(5000);
    expect(PICKER_PAGE).toBe(200);
    expect(p.drawn()).toBe(200);
    expect(p.c.candidates()).toHaveLength(5000);
    expect(p.c.shown().map(c => c.key)).toEqual(p.c.candidates().slice(0, 200).map(c => c.key));   // same order
    expect(p.c.shown()[199].key).toBe(key(199));
    expect(p.el.querySelector('.mp-more')!.textContent).toContain('MATCH_OVERLAY.SHOWING');
    expect(p.more()).not.toBeNull();
  });

  it('the count values are the drawn number and the total', () => {
    const p = open(5000);
    const t = TestBed.inject(TranslateService);
    t.setTranslation('en', { BANKING_OVERVIEW: { MATCH_OVERLAY: { SHOWING: 'Showing {{shown}} of {{total}}', CHOSEN_NOT_SHOWN: '{{count}} chosen rows' } } });
    t.use('en');
    p.f.detectChanges();
    expect(p.el.querySelector('.mp-more span')!.textContent!.trim()).toBe('Showing 200 of 5,000');
    p.loadMore();
    expect(p.el.querySelector('.mp-more span')!.textContent!.trim()).toBe('Showing 400 of 5,000');
  });

  it('the "chosen rows not shown" count has no decimals', () => {
    const p = open(450);
    const t = TestBed.inject(TranslateService);
    t.setTranslation('en', { BANKING_OVERVIEW: { MATCH_OVERLAY: { CHOSEN_NOT_SHOWN: '{{count}} chosen rows' } } });
    t.use('en');
    p.c.toggle(key(300)); p.c.toggle(key(301)); p.f.detectChanges();
    expect(p.el.textContent).toContain('2 chosen rows');
    expect(p.el.textContent).not.toContain('2.000 chosen rows');
  });

  it('"Load more" adds 200 each time, until everything is drawn', () => {
    const p = open(450);
    p.loadMore();
    expect(p.drawn()).toBe(400);
    p.loadMore();
    expect(p.drawn()).toBe(450);
    expect(p.more()).toBeNull();
    expect(p.el.querySelector('.mp-more')).not.toBeNull();                     // the count stays
  });

  it('a short list has no count and no button', () => {
    const p = open(200);
    expect(p.drawn()).toBe(200);
    expect(p.el.querySelector('.mp-more')).toBeNull();
  });

  it('one row over the page: 200 drawn and a button for the last', () => {
    const p = open(201);
    expect(p.drawn()).toBe(200);
    p.loadMore();
    expect(p.drawn()).toBe(201);
  });

  it('the search finds a row far beyond the first 200, and goes back to the first 200 afterwards', () => {
    const p = open(5000);
    p.loadMore();
    p.c.onSearch(`lref-${key(4321)}`); p.f.detectChanges();
    expect(p.c.candidates().map(c => c.key)).toEqual([key(4321)]);
    expect(p.drawn()).toBe(1);
    expect(p.el.textContent).toContain(`ldesc-${key(4321)}`);
    p.c.onSearch(''); p.f.detectChanges();
    expect(p.drawn()).toBe(200);
  });

  it('a row chosen through the search still counts when it is not drawn, and the picker says so', () => {
    const p = open(5000);
    p.c.onSearch(`lref-${key(4321)}`); p.f.detectChanges();
    p.tick(0);
    p.c.onSearch(''); p.f.detectChanges();
    expect(p.c.chosen().map(c => c.key)).toEqual([key(4321)]);
    expect(p.c.chosenMinor()).toBe(100);
    expect(p.c.difference()).toBe(0);
    expect(p.c.chosenNotShown()).toBe(1);
    expect(p.el.textContent).toContain('CHOSEN_NOT_SHOWN');
    p.c.confirm();
    expect(p.close).toHaveBeenCalledWith(true);
    expect(p.result().matched.map(m => (m.file2 as unknown as { k: string }).k)).toEqual([key(4321)]);
  });

  it('chosen rows that are drawn raise no note; totals and confirm are as before', () => {
    const p = open(5000);
    p.tick(0);
    p.loadMore();
    p.tick(300);
    expect(p.c.chosenNotShown()).toBe(0);
    expect(p.el.textContent).not.toContain('CHOSEN_NOT_SHOWN');
    expect(p.c.chosenMinor()).toBe(200);
    expect(p.c.difference()).toBe(-100);
    p.c.confirm();
    expect(p.result().matched).toHaveLength(2);
  });
});
