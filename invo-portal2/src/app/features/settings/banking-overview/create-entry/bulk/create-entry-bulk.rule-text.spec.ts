import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { ModalService } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { CreateEntryService } from '../services/create-entry.service';
import { buildExpensePayload } from '../utils/create-entry-rules';
import { AccountOption, CreateEntryBulkData, CreateEntryPrefill, CreateOutcome, EntryDraft, EntryPrivileges, StatementLine, TaxOption } from '../models/create-entry.types';
import { CreateEntryBulkComponent } from './create-entry-bulk.component';

// Phase 4B: the rule's description and VAT apply PER LINE in Bulk, are shown in the review, and are sent in every create call.
const BRANCH = { id: 'br-1', name: 'Main' };
const METHOD = { id: 'pm-1', name: 'Bank transfer', accountId: 'bank-1' };
const EXPENSE: AccountOption[] = [{ id: 'e1', name: 'Bank charges', code: '5100' }, { id: 'e2', name: 'Rent' }];
const JOURNAL: AccountOption[] = [...EXPENSE, { id: 'j1', name: 'Suspense' }];
const VAT: TaxOption = { id: 't1', name: 'VAT 5%', taxPercentage: 5 };
const rowOf = (id: string) => ({ id, reference: 'Expense', Credit: 5 } as ReconciliationTransaction);
const line = (reference: string, over: Partial<StatementLine> = {}): StatementLine => ({ key: reference, date: '2026-11-10', amount: 105, direction: 'out', reference, description: `fee ${reference}`, ...over });
const rule = (over: Partial<CreateEntryPrefill> = {}): CreateEntryPrefill => ({ type: 'expense', offsetAccountId: 'e1', offsetAccountName: 'Bank charges', description: 'Card fee', vatTaxId: 't1', ruleName: 'Card fees', ...over });

describe('CreateEntryBulkComponent: a saved rule\'s description and VAT, per line (Phase 4B)', () => {
  let service: Record<string, ReturnType<typeof vi.fn>>;
  let confirm: boolean;

  const make = async (lines: StatementLine[], prefill: CreateEntryPrefill | null | undefined, privileges: EntryPrivileges = { expense: true, journal: true }) => {
    const data: CreateEntryBulkData = {
      lines, accountId: 'bank-1', privileges, period: { from: '2026-11-01', to: '2026-11-30' }, knownIds: new Set<string>(),
      onLineResult: vi.fn(), prefill,
    };
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: data },
        { provide: MODAL_REF, useValue: { close: vi.fn() } },
        { provide: CreateEntryService, useValue: service },
        { provide: ModalService, useValue: { open: vi.fn(() => ({ afterClosed: () => Promise.resolve(confirm) })) } },
      ],
    });
    const fixture = TestBed.createComponent(CreateEntryBulkComponent);
    await fixture.whenStable();
    fixture.detectChanges();
    await new Promise(r => setTimeout(r, 10));
    fixture.detectChanges();
    return { c: fixture.componentInstance, fixture, el: fixture.nativeElement as HTMLElement };
  };
  const drafts = () => service['create'].mock.calls.map(call => call[0] as EntryDraft);
  const keys = (c: CreateEntryBulkComponent) => c.prefillNotes().map(n => n.key.split('.').pop());

  beforeEach(() => {
    let n = 0;
    confirm = true;
    service = {
      getBranches: vi.fn().mockResolvedValue([BRANCH]),
      getAccounts: vi.fn(async (t: string) => (t === 'expense' ? EXPENSE : JOURNAL)),
      getTaxes: vi.fn().mockResolvedValue([VAT, { id: 't2', name: 'Other', taxPercentage: 10 }]),
      getLock: vi.fn().mockResolvedValue(null),
      resolveMethods: vi.fn().mockResolvedValue([METHOD]),
      transferLookalike: vi.fn().mockResolvedValue(null),
      ledgerSpan: vi.fn().mockResolvedValue([]),
      create: vi.fn(async (): Promise<CreateOutcome> => ({ kind: 'created', id: `e${++n}`, row: rowOf(`e${n}`) })),
    };
  });

  it('every line is created with the rule\'s description and VAT, in each create call', async () => {
    const { c } = await make([line('A'), line('B'), line('C')], rule());
    await c.start();
    expect(drafts()).toHaveLength(3);
    expect(drafts().map(d => d.note)).toEqual(['Card fee', 'Card fee', 'Card fee']);
    expect(drafts().every(d => d.tax?.id === 't1')).toBe(true);
    expect(drafts().every(d => d.type === 'expense' && d.offsetAccountId === 'e1')).toBe(true);
  });

  it('the payload that goes to the server carries them (the existing request shape, nothing new)', async () => {
    const { c } = await make([line('A')], rule());
    await c.start();
    const payload = buildExpensePayload({ ...drafts()[0], expenseNumber: '7' }, 3) as { note: string; isInclusiveTax: boolean; total: number; lines: { taxId: string; note: string; taxPercentage: number }[] };
    expect(payload.note).toBe('Card fee');
    expect(payload.lines[0]).toMatchObject({ taxId: 't1', note: 'Card fee', taxPercentage: 5 });
    expect(payload.isInclusiveTax).toBe(true);
    expect(payload.total).toBe(105);                                    // inclusive: the statement amount is the total, to the cent
  });

  it('a rule without a description keeps each line\'s own; one with it replaces every line\'s', async () => {
    const own = await make([line('A'), line('B')], rule({ description: null, vatTaxId: null }));
    await own.c.start();
    expect(drafts().map(d => d.note)).toEqual(['fee A', 'fee B']);
    expect(drafts().every(d => d.tax === null)).toBe(true);
    expect(service['getTaxes']).not.toHaveBeenCalled();                  // no VAT in the rule: no tax request
  });

  it('the review screen shows, per line, what will be created: the description (with the statement\'s own under it) and the VAT', async () => {
    const { el, fixture, c } = await make([line('A'), line('B', { description: '' })], rule());
    fixture.detectChanges();
    const rows = Array.from(el.querySelectorAll('tbody tr'));
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelector('.ceb-desc bdi')?.textContent).toBe('Card fee');
    expect(rows[0].querySelector('.ceb-was')?.textContent).toContain('STATEMENT_WAS');   // the statement's own text goes in {{text}}
    expect(rows[1].querySelector('.ceb-was')).toBeNull();                // nothing of its own to show
    expect(Array.from(el.querySelectorAll('thead th')).some(th => th.textContent?.includes('COL_VAT'))).toBe(true);
    expect(rows[0].textContent).toContain('VAT 5%');
    expect(rows[1].textContent).toContain('VAT 5%');
    expect(c.vatShown()).toBe(true);
    expect(el.querySelector('.ceb-desc [dir="auto"]')).not.toBeNull();   // bidi-safe
  });

  it('with no rule VAT there is no VAT column; with no rule description each line shows its own', async () => {
    const { el } = await make([line('A')], rule({ description: null, vatTaxId: null }));
    expect(Array.from(el.querySelectorAll('thead th')).some(th => th.textContent?.includes('COL_VAT'))).toBe(false);
    expect(el.querySelector('tbody .ceb-desc')?.textContent).toContain('fee A');
    expect(el.querySelector('.ceb-was')).toBeNull();
  });

  it('a Journal ignores the VAT: no tax in any entry, and the tax list is not even asked for', async () => {
    const { c, el } = await make([line('A'), line('B')], rule({ type: 'journal', offsetAccountId: 'j1', offsetAccountName: 'Suspense', vatTaxId: 't1' }));
    expect(service['getTaxes']).not.toHaveBeenCalled();
    expect(c.vatShown()).toBe(false);
    expect(Array.from(el.querySelectorAll('thead th')).some(th => th.textContent?.includes('COL_VAT'))).toBe(false);
    await c.start();
    expect(drafts().every(d => d.type === 'journal' && d.tax === null)).toBe(true);
    expect(drafts().map(d => d.note)).toEqual(['Card fee', 'Card fee']);   // the description still applies
  });

  it('changing the type to Journal afterwards drops the VAT from the entries; back to Expense brings it back', async () => {
    const { c } = await make([line('A')], rule());
    expect(c.taxFor()?.id).toBe('t1');
    c.onType('journal');
    expect(c.taxFor()).toBeNull();
    expect(c.vatShown()).toBe(false);
    c.onType('expense');
    expect(c.taxFor()?.id).toBe('t1');
  });

  it('a VAT that is not among the simple taxes is dropped with a notice; the description still applies', async () => {
    const { c } = await make([line('A')], rule({ vatTaxId: 'gone' }));
    expect(keys(c)).toEqual(['VAT_NOT_FOUND']);
    expect(c.ruleTax()).toBeNull();
    await c.start();
    expect(drafts()[0].tax).toBeNull();
    expect(drafts()[0].note).toBe('Card fee');
  });

  it('a tax list that cannot be read is the same: no VAT, a notice, nothing blocked', async () => {
    service['getTaxes'].mockRejectedValue(new Error('down'));
    const { c } = await make([line('A')], rule());
    expect(keys(c)).toEqual(['VAT_NOT_FOUND']);
    expect(c.canStart()).toBe(true);
  });

  it('nothing can be started until the rule\'s VAT is known (otherwise lines would go without it)', async () => {
    let release!: (t: TaxOption[]) => void;
    service['getTaxes'].mockReturnValue(new Promise<TaxOption[]>(r => { release = r; }));
    const { c, fixture } = await make([line('A')], rule());
    expect(c.taxPending()).toBe(true);
    expect(c.canStart()).toBe(false);
    await c.start();                                                    // ignored while pending
    expect(service['create']).not.toHaveBeenCalled();
    release([VAT]);
    await new Promise(r => setTimeout(r, 5));
    fixture.detectChanges();
    expect(c.taxPending()).toBe(false);
    expect(c.canStart()).toBe(true);
    await c.start();
    expect(drafts()[0].tax?.id).toBe('t1');
  });

  it('the prefill creates nothing: only the confirmation can, and declining creates nothing', async () => {
    const { c } = await make([line('A'), line('B')], rule());
    expect(service['create']).not.toHaveBeenCalled();
    expect(c.canStart()).toBe(true);
    expect(service['create']).not.toHaveBeenCalled();
    confirm = false;
    await c.start();
    expect(service['create']).not.toHaveBeenCalled();
    confirm = true;
    await c.start();
    expect(service['create']).toHaveBeenCalledTimes(2);
  });

  it('a type the user may not use: the usual type is kept, the description still applies, VAT is not asked for', async () => {
    const { c } = await make([line('A')], rule(), { expense: false, journal: true });
    expect(c.type()).toBe('journal');
    expect(keys(c)).toEqual(['TYPE_NOT_ALLOWED']);
    expect(service['getTaxes']).not.toHaveBeenCalled();
    expect(c.noteFor(line('A'))).toBe('Card fee');
    expect(c.taxFor()).toBeNull();
  });

  it('an account that is not found still gives its notice, and the VAT notice is separate', async () => {
    const { c } = await make([line('A')], rule({ offsetAccountId: 'gone', offsetAccountName: 'Old account', vatTaxId: 'gone-too' }));
    expect(keys(c)).toEqual(['ACCOUNT_NOT_FOUND', 'VAT_NOT_FOUND']);
    expect(c.offset()).toBeNull();
  });

  it('the lists could not be loaded: nothing of the rule is applied, neither the description nor the VAT', async () => {
    service['getBranches'].mockRejectedValue(new Error('down'));
    const { c } = await make([line('A')], rule());
    expect(c.loadError()).toBe(true);
    expect(c.ruleNote()).toBeNull();
    expect(c.taxFor()).toBeNull();
    expect(service['getTaxes']).not.toHaveBeenCalled();
  });

  it('without a rule nothing changes: each line keeps its own description, no VAT, no extra request', async () => {
    const { c } = await make([line('A')], undefined);
    expect(c.ruleNote()).toBeNull();
    expect(c.vatShown()).toBe(false);
    expect(service['getTaxes']).not.toHaveBeenCalled();
    c.offset.set(EXPENSE[0]);
    await c.start();
    expect(drafts()[0]).toMatchObject({ note: 'fee A', tax: null });
  });

  it('a very long statement text and 0.1 + 0.2 style amounts are untouched: the amount sent is the statement\'s', async () => {
    const { c } = await make([line('A', { amount: 0.1 + 0.2, description: 'x'.repeat(900) })], rule({ description: null, vatTaxId: null }));
    await c.start();
    expect(drafts()[0].amount).toBe(0.1 + 0.2);
    expect(drafts()[0].note).toHaveLength(900);
  });
});
