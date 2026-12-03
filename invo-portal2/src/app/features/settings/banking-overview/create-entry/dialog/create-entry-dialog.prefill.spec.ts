import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { ModalService } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { CreateEntryService } from '../services/create-entry.service';
import { AccountOption, CreateEntryDialogData, CreateEntryPrefill, EntryPrivileges } from '../models/create-entry.types';
import { CreateEntryDialogComponent } from './create-entry-dialog.component';

const BRANCH = { id: 'br-1', name: 'Main' };
const METHOD = { id: 'pm-1', name: 'Bank transfer', accountId: 'bank-1' };
const EXPENSE: AccountOption[] = [{ id: 'e1', name: 'Bank charges', code: '5100' }, { id: 'e2', name: 'Rent', code: '5200' }, { id: 'bank-1', name: 'The bank itself' }];
const JOURNAL: AccountOption[] = [...EXPENSE, { id: 'j1', name: 'Suspense', code: '9000' }];
const TAXES = [{ id: 't1', name: 'VAT 15', taxPercentage: 15 }];

const LINE_OUT = { key: 'k', date: '2026-11-10', amount: 5, direction: 'out' as const, reference: '', description: 'POS fee Nov' };
const LINE_IN = { ...LINE_OUT, direction: 'in' as const, description: 'Salary refund' };

const rule = (over: Partial<CreateEntryPrefill> = {}): CreateEntryPrefill => ({
  type: 'expense', offsetAccountId: 'e1', offsetAccountName: 'Bank charges', description: null, vatTaxId: null, ruleName: 'Card fees', ...over,
});
const data = (prefill: CreateEntryPrefill | null | undefined, over: Partial<CreateEntryDialogData> = {}): CreateEntryDialogData => ({
  line: LINE_OUT, accountId: 'bank-1', privileges: { expense: true, journal: true }, period: { from: '2026-11-01', to: '2026-11-30' },
  knownIds: new Set<string>(), prefill, ...over,
});

describe('CreateEntryDialogComponent: a saved rule\'s prefill', () => {
  let service: Record<string, ReturnType<typeof vi.fn>>;

  const make = async (d: CreateEntryDialogData) => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: d },
        { provide: MODAL_REF, useValue: { close: vi.fn(), setResult: vi.fn(), dismiss: vi.fn() } },
        { provide: CreateEntryService, useValue: service },
        { provide: ModalService, useValue: { open: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(CreateEntryDialogComponent);
    await fixture.whenStable();
    fixture.detectChanges();
    await new Promise(r => setTimeout(r, 10));                     // the tax list is asked for asynchronously
    fixture.detectChanges();
    return { c: fixture.componentInstance, fixture, el: fixture.nativeElement as HTMLElement };
  };
  const keys = (c: CreateEntryDialogComponent) => c.prefillNotes().map(n => n.key.split('.').pop());

  beforeEach(() => {
    service = {
      getBranches: vi.fn().mockResolvedValue([BRANCH]),
      getAccounts: vi.fn(async (t: string) => (t === 'expense' ? EXPENSE : JOURNAL)),
      getTaxes: vi.fn().mockResolvedValue(TAXES),
      getLock: vi.fn().mockResolvedValue(null),
      resolveMethods: vi.fn().mockResolvedValue([METHOD]),
      transferLookalike: vi.fn().mockResolvedValue(null),
      getSuppliers: vi.fn().mockResolvedValue({ items: [], hasMore: false }),
      create: vi.fn(),
    };
  });

  it('without a prefill the dialog is exactly as before (no notes, the usual lookups)', async () => {
    const { c, el } = await make(data(undefined));
    expect(c.prefillNotes()).toEqual([]);
    expect(c.type()).toBe('expense');
    expect(c.offset()).toBeNull();
    expect(c.note()).toBe('POS fee Nov');
    expect(service['getAccounts']).toHaveBeenCalledTimes(2);
    expect(el.textContent).not.toContain('PREFILL.FROM_RULE');
    const nul = await (async () => { TestBed.resetTestingModule(); return make(data(null)); })();
    expect(nul.c.prefillNotes()).toEqual([]);
  });

  it('applies the type, the account (by id), the fixed description and the VAT, once the lists are loaded', async () => {
    const { c } = await make(data(rule({ description: 'Card fee', vatTaxId: 't1' })));
    expect(c.type()).toBe('expense');
    expect(c.offset()).toEqual(EXPENSE[0]);
    expect(c.note()).toBe('Card fee');
    expect(c.tax()).toEqual(TAXES[0]);
    expect(c.prefillNotes()).toEqual([]);
  });

  it('a null description keeps the statement\'s own description (and no placeholder is ever substituted)', async () => {
    const { c } = await make(data(rule({ description: null })));
    expect(c.note()).toBe('POS fee Nov');
    const b = await (async () => { TestBed.resetTestingModule(); return make(data(rule({ description: 'Fee {description} {reference}' }))); })();
    expect(b.c.note()).toBe('Fee {description} {reference}');
  });

  it('a Journal rule: the account comes from the chart, and a VAT in the rule is ignored', async () => {
    const { c } = await make(data(rule({ type: 'journal', offsetAccountId: 'j1', offsetAccountName: 'Suspense', vatTaxId: 't1' })));
    expect(c.type()).toBe('journal');
    expect(c.offset()).toEqual(JOURNAL[3]);
    expect(c.tax()).toBeNull();
  });

  it('is applied ONCE: changing the type afterwards does not bring the rule back', async () => {
    const { c } = await make(data(rule({ description: 'Card fee' })));
    expect(c.offset()?.id).toBe('e1');
    c.onType('journal');
    expect(c.type()).toBe('journal');
    expect(c.offset()).toBeNull();                                  // setType resets it, as ever
    c.onType('expense');
    expect(c.offset()).toBeNull();                                  // and the rule does not fill it in again
    c.note.set('typed by the user');
    c.onType('journal');
    expect(c.note()).toBe('typed by the user');
    expect(c.prefillNotes()).toEqual([]);
  });

  it('is applied AFTER init: before the lists are loaded nothing is filled in', async () => {
    let release: (v: AccountOption[]) => void = () => undefined;
    service['getAccounts'].mockImplementation((t: string) => (t === 'expense' ? new Promise(res => { release = res as typeof release; }) : Promise.resolve(JOURNAL)));
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: data(rule()) },
        { provide: MODAL_REF, useValue: { close: vi.fn(), setResult: vi.fn(), dismiss: vi.fn() } },
        { provide: CreateEntryService, useValue: service },
        { provide: ModalService, useValue: { open: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(CreateEntryDialogComponent);
    fixture.detectChanges();
    await new Promise(r => setTimeout(r, 10));
    expect(fixture.componentInstance.loading()).toBe(true);
    expect(fixture.componentInstance.offset()).toBeNull();           // the list is not there yet
    release(EXPENSE);
    await fixture.whenStable();
    await new Promise(r => setTimeout(r, 10));
    expect(fixture.componentInstance.offset()?.id).toBe('e1');
  });

  describe('what cannot be applied is said, not guessed', () => {
    it('an account that is not in the chart: nothing is filled in and the note names it', async () => {
      const { c, fixture, el } = await make(data(rule({ offsetAccountId: 'gone', offsetAccountName: 'Old fees' })));
      expect(c.offset()).toBeNull();
      expect(c.prefillNotes()).toEqual([{ key: 'BANKING_OVERVIEW.BANK_RULES.PREFILL.ACCOUNT_NOT_FOUND', name: 'Old fees' }]);
      fixture.detectChanges();
      expect(el.textContent).toContain('PREFILL.ACCOUNT_NOT_FOUND');
      expect(el.querySelector('section bdi[dir="auto"]')!.textContent).toContain('Old fees');
    });

    it('never falls back to an account with the same NAME or code', async () => {
      service['getAccounts'].mockImplementation(async (t: string) => (t === 'expense' ? [{ id: 'other', name: 'Bank charges', code: '5100' }] : JOURNAL));
      const { c } = await make(data(rule({ offsetAccountId: 'gone', offsetAccountName: 'Bank charges' })));
      expect(c.offset()).toBeNull();
      expect(keys(c)).toEqual(['ACCOUNT_NOT_FOUND']);
    });

    it('a full chart (999 accounts) that lacks the account: a "check" notice, not "not found"', async () => {
      const chart = Array.from({ length: 999 }, (_, i) => ({ id: `a${i}`, name: `Account ${i}` }));
      service['getAccounts'].mockImplementation(async (t: string) => (t === 'expense' ? EXPENSE : chart));
      const { c } = await make(data(rule({ type: 'journal', offsetAccountId: 'late', offsetAccountName: 'Late account' })));
      expect(c.offset()).toBeNull();
      expect(keys(c)).toEqual(['ACCOUNT_CHECK']);
    });

    it('a chart under the limit says "not found"', async () => {
      const { c } = await make(data(rule({ type: 'journal', offsetAccountId: 'late', offsetAccountName: 'Late account' })));
      expect(keys(c)).toEqual(['ACCOUNT_NOT_FOUND']);
    });

    it('a VAT that is not among the simple taxes is dropped with a note', async () => {
      const { c } = await make(data(rule({ vatTaxId: 'group-tax' })));
      expect(c.tax()).toBeNull();
      expect(c.offset()?.id).toBe('e1');
      expect(keys(c)).toEqual(['VAT_NOT_FOUND']);
    });

    it('a failing tax lookup is a VAT note, not an error', async () => {
      service['getTaxes'].mockRejectedValue(new Error('down'));
      const { c } = await make(data(rule({ vatTaxId: 't1' })));
      expect(c.tax()).toBeNull();
      expect(keys(c)).toEqual(['VAT_NOT_FOUND']);
      expect(c.loadError()).toBe(false);
    });

    it('an Expense rule on a statement Credit line: the usual type is kept, the account and VAT are not applied, the description is', async () => {
      const { c } = await make(data(rule({ description: 'Refund', vatTaxId: 't1' }), { line: LINE_IN }));
      expect(c.type()).toBe('journal');
      expect(c.offset()).toBeNull();
      expect(c.tax()).toBeNull();
      expect(c.note()).toBe('Refund');
      expect(keys(c)).toEqual(['TYPE_NOT_ALLOWED']);
    });

    it('an Expense rule for a user without the Expense privilege: the usual type is kept with a note', async () => {
      const privileges: EntryPrivileges = { expense: false, journal: true };
      const { c } = await make(data(rule(), { privileges }));
      expect(c.type()).toBe('journal');
      expect(c.offset()).toBeNull();
      expect(keys(c)).toEqual(['TYPE_NOT_ALLOWED']);
    });

    it('a Journal rule for a user without the Journal privilege: the usual type is kept with a note', async () => {
      const { c } = await make(data(rule({ type: 'journal', offsetAccountId: 'j1' }), { privileges: { expense: true, journal: false } }));
      expect(c.type()).toBe('expense');
      expect(keys(c)).toEqual(['TYPE_NOT_ALLOWED']);
    });

    it('when the dialog could not load its lists the rule is not applied at all', async () => {
      service['getBranches'].mockRejectedValue(new Error('down'));
      const { c } = await make(data(rule({ description: 'Card fee' })));
      expect(c.loadError()).toBe(true);
      expect(c.offset()).toBeNull();
      expect(c.note()).toBe('POS fee Nov');
      expect(c.prefillNotes()).toEqual([]);
    });

    it('"inactive" is not pretended: an account that is in the list is simply used', async () => {
      const { c } = await make(data(rule({ offsetAccountId: 'e2', offsetAccountName: 'Rent' })));
      expect(c.offset()?.id).toBe('e2');
      expect(c.prefillNotes()).toEqual([]);
    });
  });

  describe('the dialog still decides everything else, and still confirms', () => {
    it('branch, method, date and reference stay the dialog\'s own', async () => {
      const { c } = await make(data(rule()));
      expect(c.branch()).toEqual(BRANCH);                          // the one branch is picked as ever
      expect(c.date()).toBe('2026-11-10');
      expect(c.reference()).toBe('');
    });

    it('nothing is created by the prefill, even when the dialog is complete enough to be created: only the user\'s Save does it', async () => {
      const { c } = await make(data(rule({ vatTaxId: 't1' }), { line: { ...LINE_OUT, reference: 'TRX-1' } }));
      expect(c.canSubmit()).toBe(true);                               // everything is filled in: it COULD be created
      expect(service['create']).not.toHaveBeenCalled();
      await new Promise(r => setTimeout(r, 20));
      expect(service['create']).not.toHaveBeenCalled();
    });

    it('the dialog\'s own checks still apply: the bank account itself is refused as the offset', async () => {
      const { c } = await make(data(rule({ offsetAccountId: 'bank-1', offsetAccountName: 'The bank itself' })));
      expect(c.offset()?.id).toBe('bank-1');
      expect(c.errors()).toContain('OFFSET_IS_BANK');
    });

    it('shows which rule filled the dialog in (bidi-safe) and uses no new endpoint', async () => {
      const { el } = await make(data(rule({ ruleName: 'مدى POS' })));
      expect(el.querySelector('section strong[dir="auto"] bdi')!.textContent).toContain('مدى POS');
      expect(Object.keys(service).sort()).toEqual(['create', 'getAccounts', 'getBranches', 'getLock', 'getSuppliers', 'getTaxes', 'resolveMethods', 'transferLookalike']);
    });
  });
});
