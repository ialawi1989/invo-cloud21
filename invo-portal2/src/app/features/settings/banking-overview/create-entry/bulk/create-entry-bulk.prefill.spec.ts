import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { ModalService } from '@shared/modal/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/modal.tokens';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { CreateEntryService } from '../create-entry.service';
import { AccountOption, CreateEntryBulkData, CreateEntryPrefill, CreateOutcome, EntryDraft, EntryPrivileges, StatementLine } from '../create-entry.types';
import { CreateEntryBulkComponent } from './create-entry-bulk.component';

const BRANCH = { id: 'br-1', name: 'Main' };
const METHOD = { id: 'pm-1', name: 'Bank transfer', accountId: 'bank-1' };
const EXPENSE: AccountOption[] = [{ id: 'e1', name: 'Bank charges', code: '5100' }, { id: 'e2', name: 'Rent' }];
const JOURNAL: AccountOption[] = [...EXPENSE, { id: 'j1', name: 'Suspense' }];
const rowOf = (id: string) => ({ id, reference: 'Expense', Credit: 5 } as ReconciliationTransaction);
const line = (reference: string, over: Partial<StatementLine> = {}): StatementLine => ({ key: reference, date: '2026-11-10', amount: 5, direction: 'out', reference, description: `fee ${reference}`, ...over });
const rule = (over: Partial<CreateEntryPrefill> = {}): CreateEntryPrefill => ({ type: 'expense', offsetAccountId: 'e1', offsetAccountName: 'Bank charges', description: null, vatTaxId: null, ruleName: 'Card fees', ...over });

describe('CreateEntryBulkComponent: a saved rule\'s prefill', () => {
  let service: Record<string, ReturnType<typeof vi.fn>>;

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
        { provide: ModalService, useValue: { open: vi.fn(() => ({ afterClosed: () => Promise.resolve(true) })) } },
      ],
    });
    const fixture = TestBed.createComponent(CreateEntryBulkComponent);
    await fixture.whenStable();
    fixture.detectChanges();
    await new Promise(r => setTimeout(r, 10));
    fixture.detectChanges();
    return { c: fixture.componentInstance, fixture, el: fixture.nativeElement as HTMLElement };
  };
  const keys = (c: CreateEntryBulkComponent) => c.prefillNotes().map(n => n.key.split('.').pop());

  beforeEach(() => {
    let n = 0;
    service = {
      getBranches: vi.fn().mockResolvedValue([BRANCH]),
      getAccounts: vi.fn(async (t: string) => (t === 'expense' ? EXPENSE : JOURNAL)),
      getLock: vi.fn().mockResolvedValue(null),
      resolveMethods: vi.fn().mockResolvedValue([METHOD]),
      transferLookalike: vi.fn().mockResolvedValue(null),
      ledgerSpan: vi.fn().mockResolvedValue([]),
      create: vi.fn(async (): Promise<CreateOutcome> => ({ kind: 'created', id: `e${++n}`, row: rowOf(`e${n}`) })),
    };
  });

  it('without a prefill nothing changes: the account is chosen by the user', async () => {
    const { c } = await make([line('A')], undefined);
    expect(c.offset()).toBeNull();
    expect(c.prefillNotes()).toEqual([]);
  });

  it('fills in the type and the offset account (by id) and nothing else', async () => {
    const { c } = await make([line('A'), line('B')], rule());
    expect(c.type()).toBe('expense');
    expect(c.offset()).toEqual(EXPENSE[0]);
    expect(c.branch()).toEqual(BRANCH);                               // the dialog's own choice
    expect(c.prefillNotes()).toEqual([]);
    expect(c.rows().map(r => r.line.reference)).toEqual(['A', 'B']);  // exactly the lines it was given
  });

  it('a Journal rule: the account comes from the chart', async () => {
    const { c } = await make([line('A')], rule({ type: 'journal', offsetAccountId: 'j1', offsetAccountName: 'Suspense' }));
    expect(c.type()).toBe('journal');
    expect(c.offset()).toEqual(JOURNAL[2]);
  });

  it('the rule\'s description and VAT do not apply in bulk and the dialog says so (visibly)', async () => {
    const withText = await make([line('A')], rule({ description: 'Card fee' }));
    expect(keys(withText.c)).toEqual(['BULK_NOT_APPLIED']);
    expect(withText.el.textContent).toContain('PREFILL.BULK_NOT_APPLIED');
    TestBed.resetTestingModule();
    const withVat = await make([line('A')], rule({ vatTaxId: 't1' }));
    expect(keys(withVat.c)).toEqual(['BULK_NOT_APPLIED']);
    TestBed.resetTestingModule();
    const neither = await make([line('A')], rule());
    expect(neither.c.prefillNotes()).toEqual([]);
    expect(neither.el.textContent).not.toContain('BULK_NOT_APPLIED');
  });

  it('each line keeps its own description in the entries (the rule\'s text is not used)', async () => {
    const { c } = await make([line('A'), line('B')], rule({ description: 'Card fee' }));
    await c.start();
    const drafts = service['create'].mock.calls.map(call => call[0] as EntryDraft);
    expect(drafts.map(d => d.note)).toEqual(['fee A', 'fee B']);
    expect(drafts.every(d => d.tax === null)).toBe(true);
  });

  it('an account that is not in the chart: nothing is filled in, the note names it, no fallback by name', async () => {
    service['getAccounts'].mockImplementation(async (t: string) => (t === 'expense' ? [{ id: 'other', name: 'Bank charges' }] : JOURNAL));
    const { c } = await make([line('A')], rule({ offsetAccountId: 'gone', offsetAccountName: 'Bank charges' }));      // the SAME name as an account that is in the list
    expect(c.offset()).toBeNull();
    expect(c.prefillNotes()).toEqual([{ key: 'BANKING_OVERVIEW.BANK_RULES.PREFILL.ACCOUNT_NOT_FOUND', name: 'Bank charges' }]);
  });

  it('a full chart (999) without the account: a "check" notice', async () => {
    const chart = Array.from({ length: 999 }, (_, i) => ({ id: `a${i}`, name: `A${i}` }));
    service['getAccounts'].mockImplementation(async (t: string) => (t === 'expense' ? EXPENSE : chart));
    const { c } = await make([line('A')], rule({ type: 'journal', offsetAccountId: 'late', offsetAccountName: 'Late' }));
    expect(keys(c)).toEqual(['ACCOUNT_CHECK']);
  });

  it('a type the user may not use: the usual type is kept with a note', async () => {
    const { c } = await make([line('A')], rule(), { expense: false, journal: true });
    expect(c.type()).toBe('journal');
    expect(c.offset()).toBeNull();
    expect(keys(c)).toEqual(['TYPE_NOT_ALLOWED']);
  });

  it('the bulk dialog\'s own direction rule still applies: an Expense preset on a statement Credit line is an error on that line', async () => {
    const { c } = await make([line('OUT'), line('IN', { direction: 'in' })], rule());
    const view = c.view();
    expect(view[0].error).toBeNull();
    expect(view[1].error).toBe('TYPE_NOT_ALLOWED');
  });

  it('is applied once: changing the type afterwards does not bring the rule back', async () => {
    const { c } = await make([line('A')], rule());
    c.onType('journal');
    expect(c.offset()).toBeNull();
    c.onType('expense');
    expect(c.offset()).toBeNull();
  });

  it('nothing is created by the prefill: the run button is the confirmation', async () => {
    const { c } = await make([line('A'), line('B')], rule());
    expect(service['create']).not.toHaveBeenCalled();
    expect(c.canStart()).toBe(true);
    expect(service['create']).not.toHaveBeenCalled();
    await c.start();
    expect(service['create']).toHaveBeenCalledTimes(2);
  });

  it('no rule applied when the lists could not be loaded', async () => {
    service['getBranches'].mockRejectedValue(new Error('down'));
    const { c } = await make([line('A')], rule());
    expect(c.loadError()).toBe(true);
    expect(c.offset()).toBeNull();
    expect(c.prefillNotes()).toEqual([]);
  });

  it('shows which rule filled it in, bidi-safe', async () => {
    const { el } = await make([line('A')], rule({ ruleName: 'مدى POS' }));
    expect(el.querySelector('strong[dir="auto"] bdi')!.textContent).toContain('مدى POS');
  });
});
