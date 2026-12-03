import { signal } from '@angular/core';
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';

import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { CreateEntryPrefill, CreateOutcome, EntryPrivileges } from '../models/create-entry.types';
import { CreateEntryFlow, FlowDeps, FlowHost } from './create-entry-flow';
import { lineFromModalRow } from './create-entry-rules';

const feeRow = (over: Record<string, string> = {}) => ({ Reference: 'R1', Amount: '-100', Date: '2026-11-10', Description: 'Fee', ...over });
const prefill: CreateEntryPrefill = { type: 'expense', offsetAccountId: 'e1', offsetAccountName: 'Bank charges', description: 'Card fee', vatTaxId: 't1', ruleName: 'Card fees' };
const real = (id = 'exp-9'): ReconciliationTransaction => ({ id, reference: 'Expense', referenceId: null, referenceNumber: 'REF-1', transactionDetails: '', date: '2026-11-10', Debit: 0, Credit: 100, reconcile: false } as ReconciliationTransaction);

describe('CreateEntryFlow: a saved rule\'s prefill', () => {
  let rows: ReturnType<typeof signal<Record<string, string>[]>>;
  let privileges: EntryPrivileges;
  let outcomes: Array<CreateOutcome | null | undefined>;
  let modalOpen: Mock<(...a: any[]) => any>;
  let onCreated: Mock<(r: ReconciliationTransaction) => void>;
  let flow: CreateEntryFlow<Record<string, string>>;

  const dataOf = (call = 0) => modalOpen.mock.calls[call][1].data;

  beforeEach(() => {
    rows = signal<Record<string, string>[]>([feeRow(), feeRow({ Reference: 'R2' })]);
    privileges = { expense: true, journal: true };
    outcomes = [];
    modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(outcomes.shift()) }));
    onCreated = vi.fn();
    const host: FlowHost<Record<string, string>> = {
      rows: () => rows(),
      toLine: r => lineFromModalRow(r, true),
      base: () => ({ accountId: 'bank-1', privileges, period: { from: '2026-11-01', to: '2026-11-30' }, knownIds: new Set<string>() }),
      onCreated: (r: ReconciliationTransaction) => onCreated(r),
    };
    const deps: FlowDeps = { modal: { open: modalOpen } as any, service: { checkLedger: vi.fn() } as any, toast: { success: vi.fn(), warning: vi.fn(), info: vi.fn(), error: vi.fn() } as any, translate: { instant: (k: string) => k } as any };
    flow = new CreateEntryFlow(host, deps);
  });

  it('createOne without a prefill passes none (the dialog data is as it always was)', async () => {
    await flow.createOne(flow.view()[0]);
    expect(modalOpen).toHaveBeenCalledTimes(1);
    expect(dataOf().prefill).toBeUndefined();
    expect(Object.keys(dataOf()).sort()).toEqual(['accountId', 'knownIds', 'line', 'period', 'prefill', 'privileges']);
    expect(dataOf().line.reference).toBe('R1');
  });

  it('createOneWithPrefill passes the prefill into the single dialog\'s data', async () => {
    await flow.createOneWithPrefill(flow.view()[0], prefill);
    expect(dataOf().prefill).toBe(prefill);
    expect(dataOf().line.reference).toBe('R1');
  });

  it('the prefill is for that one call: the next plain createOne has none', async () => {
    await flow.createOneWithPrefill(flow.view()[0], prefill);
    await flow.createOne(flow.view()[1]);
    expect(modalOpen).toHaveBeenCalledTimes(2);
    expect(dataOf(1).prefill).toBeUndefined();
  });

  it('createSelected without a prefill passes none; createSelectedWithPrefill passes it into the bulk data', async () => {
    flow.toggleAll(true);
    await flow.createSelected();
    expect(dataOf(0).prefill).toBeUndefined();
    expect(dataOf(0).lines).toHaveLength(2);
    flow.toggleAll(true);
    await flow.createSelectedWithPrefill(prefill);
    expect(dataOf(1).prefill).toBe(prefill);
    flow.toggleAll(true);
    await flow.createSelected();
    expect(dataOf(2).prefill).toBeUndefined();
  });

  it('the bulk data holds exactly the selected lines', async () => {
    flow.toggle(flow.view()[1].id);
    await flow.createSelectedWithPrefill(prefill);
    expect(dataOf().lines.map((l: { reference: string }) => l.reference)).toEqual(['R2']);
  });

  it('the payment dialog never gets a prefill', async () => {
    privileges = { expense: true, journal: true, customerPayment: true, supplierPayment: true };
    await flow.createPayment(flow.view()[0]);
    expect(modalOpen).toHaveBeenCalledTimes(1);
    expect(dataOf().prefill).toBeUndefined();
  });

  it('a line that cannot be created opens nothing, with or without a prefill', async () => {
    privileges = { expense: false, journal: false };
    await flow.createOneWithPrefill(flow.view()[0], prefill);
    expect(modalOpen).not.toHaveBeenCalled();
  });

  it('nothing is created by passing a prefill: with the dialog dismissed no entry is reported', async () => {
    outcomes.push(null);
    await flow.createOneWithPrefill(flow.view()[0], prefill);
    expect(onCreated).not.toHaveBeenCalled();
    expect(flow.createdCount()).toBe(0);
    flow.toggleAll(true);
    outcomes.push(undefined);
    await flow.createSelectedWithPrefill(prefill);
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('the created entry still goes through the same outcome handling', async () => {
    outcomes.push({ kind: 'created', id: 'exp-9', row: real() });
    await flow.createOneWithPrefill(flow.view()[0], prefill);
    expect(onCreated).toHaveBeenCalledWith(real());
    expect(flow.view()[0].state).toEqual({ kind: 'created', id: 'exp-9', rowId: 'exp-9' });
  });

  it('a second call while one is open does nothing (busy), and the prefill does not leak into it', async () => {
    let release: (v: CreateOutcome | null) => void = () => undefined;
    modalOpen.mockImplementationOnce(() => ({ afterClosed: () => new Promise(res => { release = res as typeof release; }) }));
    const first = flow.createOneWithPrefill(flow.view()[0], prefill);
    await new Promise(r => setTimeout(r, 5));
    await flow.createOne(flow.view()[1]);                              // busy: returns at once
    expect(modalOpen).toHaveBeenCalledTimes(1);
    release(null);
    await first;
    await flow.createOne(flow.view()[1]);
    expect(dataOf(1).prefill).toBeUndefined();
  });
});
