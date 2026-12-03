import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { ModalService } from '@shared/modal/services/modal.service';
import { BankRulesStore, RulesScope } from '../utils/bank-rules.store';
import { MemoryStorage } from '../utils/bank-rules.test-utils';
import { RuleLinesSnapshot } from '../utils/rule-lines';
import { BankRulesButtonComponent } from './bank-rules-button.component';

const LINES: RuleLinesSnapshot = { subjects: [{ description: 'x', minor: 1, side: 'debit' }], notInBooks: [true] };

const make = (scope: Partial<RulesScope> = {}) => {
  const open = vi.fn();
  TestBed.configureTestingModule({ providers: [provideTranslateService({ fallbackLang: 'en' }), { provide: ModalService, useValue: { open } }] });
  const storage = new MemoryStorage();
  const store = new BankRulesStore({ scope: () => ({ companyId: 'c', employeeId: 'e', accountId: 'a', ...scope }), dp: () => 3, storage: () => storage });
  const fixture = TestBed.createComponent(BankRulesButtonComponent);
  fixture.componentRef.setInput('store', store);
  fixture.componentRef.setInput('lines', () => LINES);
  fixture.componentRef.setInput('accountName', 'Main bank');
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, open, store, comp: fixture.componentInstance, button: el.querySelector('button') as HTMLButtonElement };
};

describe('BankRulesButtonComponent', () => {
  it('opens the manager with the store, the lines, the account name and the company decimals', async () => {
    const { button, open, store } = make();
    expect(button.disabled).toBe(false);
    button.click();
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    const cfg = open.mock.calls[0][1];
    expect(cfg.data.store).toBe(store);
    expect(cfg.data.lines()).toBe(LINES);
    expect(cfg.data.accountName).toBe('Main bank');
    expect(typeof cfg.data.dp).toBe('number');
  });

  it.each([['companyId'], ['employeeId'], ['accountId']] as const)('an unknown %s: the button is disabled with a short hint and opens nothing', async part => {
    const { button, el, open, fixture } = make({ [part]: null } as Partial<RulesScope>);
    expect(button.disabled).toBe(true);
    expect(el.textContent).toContain('BANK_RULES.INERT_HINT');
    button.click();
    await fixture.whenStable();
    expect(open).not.toHaveBeenCalled();
  });

  it('even called directly (not through the disabled button) an inert button opens nothing', async () => {
    const { comp, open, store } = make({ employeeId: null });
    expect(store.inert()).toBe(true);
    await comp.open();
    expect(open).not.toHaveBeenCalled();
  });

  it('reloads the rules of the current scope before it opens the manager', async () => {
    const { comp, open, store } = make();
    const sync = vi.spyOn(store, 'syncScope');
    await comp.open();
    expect(sync).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
    expect(sync.mock.invocationCallOrder[0]).toBeLessThan(open.mock.invocationCallOrder[0]);
  });

  it('with everything known there is no hint', () => {
    expect(make().el.textContent).not.toContain('INERT_HINT');
  });

  it('opening it creates nothing: the only thing the button does is open the manager', async () => {
    const { button, open } = make();
    button.click();
    await vi.waitFor(() => expect(open).toHaveBeenCalled());
    expect(open).toHaveBeenCalledTimes(1);
  });
});
