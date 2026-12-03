import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { CompanyService } from '@core/auth/services/company.service';
import type { StatementLine } from '../../create-entry/models/create-entry.types';
import { mkRule } from '../utils/bank-rules.test-utils';
import { BankRule } from '../models/bank-rules.types';
import { OfferRow, RuleOffers } from '../utils/rule-offers';
import { RuleBulkMenuComponent } from './rule-bulk-menu.component';

const row = (id: string, description: string, canCreate = true): OfferRow =>
  ({ id, canCreate, line: { key: id, date: '2026-11-05', amount: 10, direction: 'out', reference: '', description } as StatementLine });
const stepClock = (step: number) => { let t = 0; return () => { t += step; return t; }; };

const A = mkRule({ id: 'a', name: 'POS', match: { text: 'pos' }, action: { type: 'expense', description: 'Card fee', vatTaxId: 't1', offsetAccount: { id: 'e1', name: 'Bank charges' } } });
const B = mkRule({ id: 'b', name: 'Fees', match: { text: 'fee' }, action: { type: 'journal', offsetAccount: { id: 'j1', name: 'Suspense' } } });
const ROWS = [row('1', 'pos one'), row('2', 'bank fee'), row('3', 'pos two'), row('4', 'other'), row('5', 'created pos', false)];

const make = (rules: BankRule[], rows: OfferRow[] = ROWS, guard?: object) => {
  TestBed.configureTestingModule({ providers: [provideTranslateService({ fallbackLang: 'en' }), { provide: CompanyService, useValue: { settings: () => ({ settings: { afterDecimal: 3 } }) } }] });
  const offers = TestBed.runInInjectionContext(() => new RuleOffers({ rules: () => rules, rows: () => rows, dp: () => 3, guard }));
  TestBed.tick();
  const selected = { set: vi.fn((_s: Set<string>) => undefined) };
  const flow = { busy: vi.fn(() => false), selected, createSelectedWithPrefill: vi.fn(async (_p: unknown) => undefined) };
  const fixture = TestBed.createComponent(RuleBulkMenuComponent);
  fixture.componentRef.setInput('offers', offers);
  fixture.componentRef.setInput('flow', flow);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, flow, selected, comp: fixture.componentInstance, offers };
};

describe('RuleBulkMenuComponent ("Create all from rule")', () => {
  it('lists each rule that applies to creatable lines, with how many (a number from the shared number pipe)', () => {
    const { comp } = make([A, B]);
    const labels = comp.items().map(i => i.label);
    expect(labels[0]).toMatch(/^POS \(2(\.0+)?\)$/);                             // the shared number pipe, as everywhere
    expect(labels[1]).toMatch(/^Fees \(1(\.0+)?\)$/);
    expect(labels).toHaveLength(2);
  });

  it('shows nothing when no rule applies to a creatable line', () => {
    const { el } = make([A], [row('1', 'other')]);
    expect(el.querySelector('app-dropdown-menu-btn')).toBeNull();
  });

  it('shows the button when something applies', () => {
    expect(make([A, B]).el.querySelector('app-dropdown-menu-btn')).not.toBeNull();
  });

  it('choosing a rule selects exactly THAT rule\'s lines and opens the Bulk dialog with its prefill; nothing else', async () => {
    const { comp, flow, selected } = make([A, B]);
    await comp.items()[0].click();
    await vi.waitFor(() => expect(flow.createSelectedWithPrefill).toHaveBeenCalledTimes(1));
    expect([...(selected.set.mock.calls[0][0] as Set<string>)]).toEqual(['1', '3']);       // not the "fee" line, not the created line
    expect(flow.createSelectedWithPrefill.mock.calls[0][0]).toMatchObject({ ruleName: 'POS', type: 'expense', offsetAccountId: 'e1', description: 'Card fee', vatTaxId: 't1' });
  });

  it('the second rule works on its own lines only', async () => {
    const { comp, flow, selected } = make([A, B]);
    await comp.items()[1].click();
    await vi.waitFor(() => expect(flow.createSelectedWithPrefill).toHaveBeenCalledTimes(1));
    expect([...(selected.set.mock.calls[0][0] as Set<string>)]).toEqual(['2']);
    expect(flow.createSelectedWithPrefill.mock.calls[0][0]).toMatchObject({ ruleName: 'Fees', type: 'journal', vatTaxId: null });
  });

  it('nothing is opened just by drawing the menu', () => {
    const { flow, selected } = make([A, B]);
    expect(flow.createSelectedWithPrefill).not.toHaveBeenCalled();
    expect(selected.set).not.toHaveBeenCalled();
  });

  it('does nothing while another dialog is busy', async () => {
    const { comp, flow } = make([A, B]);
    flow.busy.mockReturnValue(true);
    await comp.run(comp.groups()[0]);
    expect(flow.createSelectedWithPrefill).not.toHaveBeenCalled();
  });

  it('a rule the time guard paused is announced as paused (never as "no match") and gives no menu entry', () => {
    const { el, comp } = make([mkRule({ id: 'slow', name: 'Slow', match: { mode: 'pattern', text: 'pos' } }), B], ROWS, { clock: stepClock(6), testMs: 5, runMs: 1e9 });
    expect(el.textContent).toContain('OFFER.PAUSED');
    expect(comp.items().map(i => i.label).join('|')).not.toContain('Slow');
    expect(el.textContent).not.toContain('NO_MATCH');
  });

  it('no paused note when nothing was paused', () => {
    expect(make([A, B]).el.textContent).not.toContain('OFFER.PAUSED');
  });

  it('says how far the checking got while it is still running', () => {
    const many = Array.from({ length: 120 }, (_, i) => row(`r${i}`, 'pos'));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideTranslateService({ fallbackLang: 'en' }), { provide: CompanyService, useValue: { settings: () => ({ settings: { afterDecimal: 3 } }) } }] });
    const offers = TestBed.runInInjectionContext(() => new RuleOffers({ rules: () => [A], rows: () => many, dp: () => 3, guard: { clock: stepClock(1), runMs: 20 }, yieldFn: () => new Promise<void>(() => undefined) }));
    TestBed.tick();
    const fixture = TestBed.createComponent(RuleBulkMenuComponent);
    fixture.componentRef.setInput('offers', offers);
    fixture.componentRef.setInput('flow', { busy: () => false, selected: { set: vi.fn() }, createSelectedWithPrefill: vi.fn() });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('OFFER.CHECKING');
  });
});
