import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import type { StatementLine } from '../../create-entry/models/create-entry.types';
import { mkRule } from '../utils/bank-rules.test-utils';
import { BankRule } from '../models/bank-rules.types';
import { OfferRow, RuleOffers } from '../utils/rule-offers';
import { RuleCellComponent, RuleCellRow } from './rule-cell.component';

const line = (description: string): StatementLine => ({ key: description, date: '2026-11-05', amount: 10, direction: 'out', reference: '', description });
const row = (id: string, description: string, canCreate = true): OfferRow => ({ id, canCreate, line: line(description) });

const make = (rules: BankRule[], rows: OfferRow[], entry: RuleCellRow, busy = false) => {
  TestBed.configureTestingModule({ providers: [provideTranslateService({ fallbackLang: 'en' })] });
  const offers = TestBed.runInInjectionContext(() => new RuleOffers({ rules: () => rules, rows: () => rows, dp: () => 3 }));
  TestBed.tick();
  const flow = { busy: vi.fn(() => busy), createOneWithPrefill: vi.fn(async () => undefined) };
  const fixture = TestBed.createComponent(RuleCellComponent);
  fixture.componentRef.setInput('offers', offers);
  fixture.componentRef.setInput('entry', entry);
  fixture.componentRef.setInput('flow', flow);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, flow, offers };
};

const RULE = mkRule({ id: 'a', name: 'Card fees', match: { text: 'pos fee' }, action: { type: 'expense', description: 'Card fee', vatTaxId: 't1', offsetAccount: { id: 'e1', name: 'Bank charges', code: '5100' } } });

describe('RuleCellComponent', () => {
  it('shows the rule\'s badge (bidi-safe name) and a "Create from rule" button for a line a rule applies to', () => {
    const { el } = make([RULE], [row('1', 'POS fee Nov')], { id: '1', canCreate: true });
    expect(el.querySelector('.rc-badge')!.textContent).toContain('OFFER.BADGE');
    expect(el.querySelector('.rc-badge bdi[dir="auto"]')!.textContent).toBe('Card fees');
    expect(el.querySelector('.rc-btn')!.textContent).toContain('OFFER.CREATE');
  });

  it('draws nothing when no rule applies', () => {
    expect(make([RULE], [row('1', 'something else')], { id: '1', canCreate: true }).el.querySelector('.rc')).toBeNull();
  });

  it('draws nothing for a line that can not be created (matched, created, or no privilege)', () => {
    const { el } = make([RULE], [row('1', 'POS fee Nov')], { id: '1', canCreate: false });
    expect(el.querySelector('.rc')).toBeNull();
  });

  it('draws nothing when there are no rules (an inert store has none)', () => {
    expect(make([], [row('1', 'POS fee Nov')], { id: '1', canCreate: true }).el.querySelector('.rc')).toBeNull();
  });

  it('draws nothing for a disabled rule', () => {
    expect(make([{ ...RULE, enabled: false }], [row('1', 'POS fee Nov')], { id: '1', canCreate: true }).el.querySelector('.rc')).toBeNull();
  });

  it('the button opens the single dialog with the rule\'s prefill, and only on a click', async () => {
    const { el, flow } = make([RULE], [row('1', 'POS fee Nov')], { id: '1', canCreate: true });
    expect(flow.createOneWithPrefill).not.toHaveBeenCalled();                  // drawing it creates and opens nothing
    (el.querySelector('.rc-btn') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(flow.createOneWithPrefill).toHaveBeenCalledTimes(1));
    const [entry, prefill] = flow.createOneWithPrefill.mock.calls[0] as unknown as [RuleCellRow, unknown];
    expect(entry.id).toBe('1');
    expect(prefill).toEqual({ type: 'expense', offsetAccountId: 'e1', offsetAccountName: 'Bank charges', description: 'Card fee', vatTaxId: 't1', ruleName: 'Card fees' });
  });

  it('Phase 4B: a rule with a reference condition is offered only for a line whose reference matches, and the tooltip lists both conditions', () => {
    const withRef = mkRule({ id: 'r', name: 'By ref', match: { text: 'pos | fee', reference: { mode: 'contains', text: 'TRX' } } });
    const hit: OfferRow = { id: '1', canCreate: true, line: { ...line('POS fee Nov'), reference: 'trx-9' } };
    const noRef: OfferRow = { id: '2', canCreate: true, line: { ...line('POS fee Nov'), reference: '' } };
    const wrongRef: OfferRow = { id: '3', canCreate: true, line: { ...line('POS fee Nov'), reference: 'INV-1' } };
    const made = make([withRef], [hit, noRef, wrongRef], { id: '1', canCreate: true });
    expect(made.el.querySelector('.rc-badge')).not.toBeNull();
    expect(made.offers.offerFor('2')).toBeNull();                              // no reference on the line
    expect(made.offers.offerFor('3')).toBeNull();                              // another reference
    const cell = made.fixture.componentInstance;
    const tip = cell.tip(made.offers.offerFor('1')!);
    const FSI = String.fromCharCode(0x2068);
    const PDI = String.fromCharCode(0x2069);
    expect(tip).toContain('LIST.DESCRIPTION');
    expect(tip).toContain('LIST.REFERENCE');
    expect(tip).toContain(`${FSI}pos${PDI} + ${FSI}fee${PDI}`);
    expect(tip).toContain(`${FSI}TRX${PDI}`);
  });

  it('the button is off while another dialog is open', () => {
    const { el } = make([RULE], [row('1', 'POS fee Nov')], { id: '1', canCreate: true }, true);
    expect((el.querySelector('.rc-btn') as HTMLButtonElement).disabled).toBe(true);
  });

  it('follows the rules: a change of the first matching rule changes the badge', async () => {
    const rules = signal<BankRule[]>([RULE]);
    TestBed.configureTestingModule({ providers: [provideTranslateService({ fallbackLang: 'en' })] });
    const rows = [row('1', 'POS fee Nov')];
    const offers = TestBed.runInInjectionContext(() => new RuleOffers({ rules: () => rules(), rows: () => rows, dp: () => 3 }));
    TestBed.tick();
    const fixture = TestBed.createComponent(RuleCellComponent);
    fixture.componentRef.setInput('offers', offers);
    fixture.componentRef.setInput('entry', { id: '1', canCreate: true });
    fixture.componentRef.setInput('flow', { busy: () => false, createOneWithPrefill: vi.fn() });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('bdi').textContent).toBe('Card fees');
    rules.set([mkRule({ id: 'z', name: 'Earlier', match: { text: 'pos' } }), RULE]);
    TestBed.tick();
    await new Promise(r => setTimeout(r, 10));
    TestBed.tick();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('bdi').textContent).toBe('Earlier');
  });
});
