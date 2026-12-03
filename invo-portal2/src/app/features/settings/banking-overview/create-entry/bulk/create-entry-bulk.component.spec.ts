import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { ModalService } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { CreateEntryService } from '../services/create-entry.service';
import { CheckContext, CreateEntryBulkData, CreateOutcome, EntryDraft, StatementLine } from '../models/create-entry.types';
import { CreateEntryBulkComponent } from './create-entry-bulk.component';

const BRANCH = { id: 'br-1', name: 'Main' };
const OFFSET = { id: 'exp-1', name: 'Bank charges', type: 'Expense' };
const METHOD = { id: 'pm-1', name: 'Bank transfer', accountId: 'bank-1' };
const ctx: CheckContext = { type: 'expense', accountId: 'bank-1', branchId: 'br-1', date: '2026-11-10', amount: 5, direction: 'out', reference: 'A' };
const rowOf = (id: string) => ({ id, reference: 'Expense', Credit: 5 } as ReconciliationTransaction);

const line = (reference: string, over: Partial<StatementLine> = {}): StatementLine => ({
  key: reference, date: '2026-11-10', amount: 5, direction: 'out', reference, description: `fee ${reference}`, ...over,
});

describe('CreateEntryBulkComponent', () => {
  let service: Record<string, Mock<(...args: any[]) => any>>;
  let onLineResult: Mock<(l: StatementLine, o: CreateOutcome) => void>;
  let confirm: { value: boolean };
  let modalOpen: Mock<(...args: any[]) => any>;
  let ref: { close: Mock<() => void> };

  const make = async (lines: StatementLine[], over: Partial<CreateEntryBulkData> = {}) => {
    const data: CreateEntryBulkData = {
      lines, accountId: 'bank-1', privileges: { expense: true, journal: true }, period: { from: '2026-11-01', to: '2026-11-30' },
      knownIds: new Set<string>(), onLineResult, ...over,
    };
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: data },
        { provide: MODAL_REF, useValue: ref },
        { provide: CreateEntryService, useValue: service },
        { provide: ModalService, useValue: { open: modalOpen } },
      ],
    });
    const fixture = TestBed.createComponent(CreateEntryBulkComponent);
    await fixture.whenStable();
    fixture.detectChanges();
    const c = fixture.componentInstance;
    c.offset.set(OFFSET);
    return { c, fixture };
  };

  const sentDrafts = () => service['create'].mock.calls.map(call => call[0] as EntryDraft);

  beforeEach(() => {
    onLineResult = vi.fn<(l: StatementLine, o: CreateOutcome) => void>();
    ref = { close: vi.fn<() => void>() };
    confirm = { value: true };
    modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(confirm.value) }));
    let n = 0;
    service = {
      getBranches: vi.fn().mockResolvedValue([BRANCH]),
      getAccounts: vi.fn().mockResolvedValue([OFFSET]),
      getLock: vi.fn().mockResolvedValue(null),
      resolveMethods: vi.fn().mockResolvedValue([METHOD]),
      transferLookalike: vi.fn().mockResolvedValue(null),
      ledgerSpan: vi.fn().mockResolvedValue([]),
      create: vi.fn(async (): Promise<CreateOutcome> => ({ kind: 'created', id: `e${++n}`, row: rowOf(`e${n}`) })),
    };
  });

  it('creates every ready line one by one through the same create call, each with its own reference', async () => {
    const { c } = await make([line('A'), line('B'), line('C')]);
    expect(c.canStart()).toBe(true);
    await c.start();
    expect(sentDrafts().map(d => d.reference)).toEqual(['A', 'B', 'C']);
    expect(sentDrafts().every(d => d.branchId === 'br-1' && d.offsetAccountId === 'exp-1' && d.paymentMethodId === 'pm-1')).toBe(true);
    expect(c.rows().map(r => r.status)).toEqual(['created', 'created', 'created']);
    expect(onLineResult).toHaveBeenCalledTimes(3);
    expect(c.finished()).toBe(true);
  });

  it('partial failure: a failed line shows the SERVER message, the others still go, nothing is rolled back or retried', async () => {
    service['create']
      .mockResolvedValueOnce({ kind: 'created', id: 'e1', row: rowOf('e1') })
      .mockResolvedValueOnce({ kind: 'failed', message: 'Total must be Greater than Zero' })
      .mockResolvedValueOnce({ kind: 'created', id: 'e3', row: rowOf('e3') });
    const { c } = await make([line('A'), line('B'), line('C')]);
    await c.start();
    expect(c.rows().map(r => r.status)).toEqual(['created', 'failed', 'created']);
    expect(c.rows()[1].message).toBe('Total must be Greater than Zero');
    expect(service['create']).toHaveBeenCalledTimes(3);       // B was not retried
    expect(onLineResult).toHaveBeenCalledTimes(2);            // a failed line reports nothing: it stays creatable
    expect(c.summary()).toMatchObject({ created: 2, failed: 1 });
  });

  it('a failed line\'s message is cut to 300 characters and shown bidi-safe; a non-message shows the generic text; an unknown line is not a refusal', async () => {
    service['create']
      .mockResolvedValueOnce({ kind: 'failed', message: 'z'.repeat(900) })
      .mockResolvedValueOnce({ kind: 'failed', message: '   ' })
      .mockResolvedValueOnce({ kind: 'unknown', ctx });
    const { c, fixture } = await make([line('A'), line('B'), line('C')]);
    await c.start();
    fixture.detectChanges();
    expect(Array.from(c.rows()[0].message).length).toBe(300);
    expect(c.rows()[1].message).toBe('BANKING_OVERVIEW.CREATE_ENTRY.ERR_GENERIC');
    expect(c.rows()[2].status).toBe('unknown');
    expect((fixture.nativeElement as HTMLElement).querySelector('.ceb-msg bdi[dir="auto"]')?.textContent).toBe(c.rows()[0].message);
  });

  it('created but not found is reported as such and keeps the id', async () => {
    service['create'].mockResolvedValueOnce({ kind: 'not-found', id: 'e1', ctx });
    const { c } = await make([line('A'), line('B')]);
    await c.start();
    expect(c.rows()[0]).toMatchObject({ status: 'not-found', message: 'e1' });
    expect(c.rows()[1].status).toBe('created');
    expect(onLineResult).toHaveBeenCalledWith(expect.objectContaining({ reference: 'A' }), expect.objectContaining({ kind: 'not-found' }));
  });

  it('an UNKNOWN answer stops the run: later lines are not sent, and nothing is retried', async () => {
    service['create']
      .mockResolvedValueOnce({ kind: 'created', id: 'e1', row: rowOf('e1') })
      .mockResolvedValueOnce({ kind: 'unknown', ctx });
    const { c } = await make([line('A'), line('B'), line('C'), line('D')]);
    await c.start();
    expect(c.rows().map(r => r.status)).toEqual(['created', 'unknown', 'skipped', 'skipped']);
    expect(service['create']).toHaveBeenCalledTimes(2);
    expect(onLineResult).toHaveBeenCalledTimes(2);            // the unknown one is reported so the host can lock it
    expect(c.summary()).toMatchObject({ created: 1, unknown: 1, skipped: 2 });
  });

  it('nothing is sent when the confirmation is declined', async () => {
    confirm.value = false;
    const { c } = await make([line('A')]);
    await c.start();
    expect(service['create']).not.toHaveBeenCalled();
    expect(c.rows()[0].status).toBe('ready');
    expect(c.finished()).toBe(false);
  });

  it('a second start while running is ignored (in-flight lock)', async () => {
    let release!: () => void;
    service['create'].mockImplementation(() => new Promise<CreateOutcome>(r => { release = () => r({ kind: 'created', id: 'e1', row: rowOf('e1') }); }));
    const { c } = await make([line('A')]);
    const first = c.start();
    await new Promise(r => setTimeout(r));
    expect(c.running()).toBe(true);
    expect(c.canStart()).toBe(false);
    await c.start();                                           // double click
    release();
    await first;
    expect(service['create']).toHaveBeenCalledTimes(1);
    expect(modalOpen).toHaveBeenCalledTimes(1);                // and no second confirmation dialog
  });

  it('a line without a usable reference waits until one is typed; NONREF is never sent', async () => {
    const { c } = await make([line('NONREF', { description: 'monthly fee' }), line('B')]);
    expect(c.view()[0].error).toBe('NO_REFERENCE');
    expect(c.toCreate().map(v => v.r.line.key)).toEqual(['B']);
    c.setReference(0, 'FEE-11');
    expect(c.view()[0].error).toBeNull();
    await c.start();
    expect(sentDrafts().map(d => d.reference)).toEqual(['FEE-11', 'B']);
  });

  it('a reference is pre-filled from the description when the line has none', async () => {
    const { c } = await make([line('', { description: 'TRF 601FIO263050064' })]);
    expect(c.rows()[0].reference).toBe('601FIO263050064');
  });

  it('unticked lines are not sent', async () => {
    const { c } = await make([line('A'), line('B')]);
    c.setInclude(0, false);
    await c.start();
    expect(sentDrafts().map(d => d.reference)).toEqual(['B']);
    expect(c.rows()[0].status).toBe('ready');
  });

  it('lines whose date is outside the form period cannot be created', async () => {
    const { c } = await make([line('A', { date: '2026-12-02' }), line('B')]);
    expect(c.view()[0].error).toBe('DATE_OUTSIDE_PERIOD');
    expect(c.toCreate()).toHaveLength(1);
  });

  it('money-in lines cannot be expenses; as a journal they can', async () => {
    const { c } = await make([line('A', { direction: 'in' })]);
    expect(c.view()[0].error).toBe('TYPE_NOT_ALLOWED');
    c.onType('journal');
    c.offset.set(OFFSET);                                      // switching the type clears the account: the lists differ
    expect(c.view()[0].error).toBeNull();
    expect(c.canStart()).toBe(true);
  });

  it('lines without a direction need the chosen direction', async () => {
    const { c, fixture } = await make([line('A', { direction: null })]);
    expect(c.view()[0].error).toBe('NO_DIRECTION');
    c.fallbackDirection.set('out');
    fixture.detectChanges();
    expect(c.view()[0].error).toBeNull();
  });

  describe('setup rules', () => {
    it('the bank account itself is blocked as the offset', async () => {
      const { c } = await make([line('A')]);
      c.offset.set({ id: 'bank-1', name: 'Main bank', type: 'Bank' });
      expect(c.setupError()).toBe('OFFSET_IS_BANK');
      expect(c.canStart()).toBe(false);
    });

    it('another bank / cash account needs an acknowledgement, and flags lines that look like a recorded transfer', async () => {
      service['ledgerSpan'].mockResolvedValue([{ id: 'leg', reference: 'Journal', Debit: 5, Credit: 0, date: '2026-11-10', reconcile: false } as ReconciliationTransaction]);
      const { c, fixture } = await make([line('A'), line('B', { amount: 7 })]);
      c.offset.set({ id: 'bank-2', name: 'Second bank', type: 'Bank' });
      fixture.detectChanges();
      await fixture.whenStable();
      expect(c.setupError()).toBe('TRANSFER_ACK');
      expect(c.canStart()).toBe(false);
      expect(c.view().map(v => v.lookalike)).toEqual([true, false]);
      c.ackTransfer.set(true);
      expect(c.setupError()).toBeNull();
      expect(c.canStart()).toBe(true);
    });

    it('an expense needs a payment method that posts to the bank account', async () => {
      service['resolveMethods'].mockResolvedValue([]);
      const { c } = await make([line('A')]);
      expect(c.setupError()).toBe('NO_METHOD');
      expect(c.canStart()).toBe(false);
    });
  });
});
