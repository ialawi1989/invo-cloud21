import { signal } from '@angular/core';
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';

import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { CheckContext, CreateOutcome, EntryPrivileges, StatementLine } from '../models/create-entry.types';
import { CreateEntryFlow, FlowDeps, FlowHost } from './create-entry-flow';
import { LineStateStore, occurrenceIndexes } from './create-entry-state';
import { lineFromModalRow } from './create-entry-rules';

const real = (id = 'exp-9'): ReconciliationTransaction => ({
  id, reference: 'Expense', referenceId: null, referenceNumber: 'REF-1', transactionDetails: '', date: '2026-11-10',
  Debit: 0, Credit: 100, reconcile: false,
} as ReconciliationTransaction);

const ctx: CheckContext = { type: 'expense', accountId: 'bank-1', branchId: 'br-1', date: '2026-11-10', amount: 100, direction: 'out', reference: 'REF-1' };

/** Statement rows exactly as the modal shows them (signed amount: negative = money out). */
const feeRow = (over: Record<string, string> = {}) => ({ Reference: 'R1', Amount: '-100', Date: '2026-11-10', Description: 'Fee', ...over });

describe('LineStateStore and occurrence indexes', () => {
  it('numbers identical keys in order', () => {
    expect(occurrenceIndexes(['a', 'b', 'a', 'a', 'b'])).toEqual([0, 0, 1, 2, 1]);
  });
  it('keeps a list of states per key; counts created and unknown separately', () => {
    const s = new LineStateStore();
    s.push('k', { kind: 'created', id: '1', rowId: 'r1' });
    s.push('k', { kind: 'not-found', id: '2', ctx });
    s.push('u', { kind: 'unknown', ctx });
    expect(s.createdCount()).toBe(2);
    expect(s.unknownCount()).toBe(1);
    expect(s.at('k', 0)?.kind).toBe('created');
    expect(s.at('k', 1)?.kind).toBe('not-found');
    expect(s.at('k', 2)).toBeNull();
    s.remove('u', 0);
    expect(s.unknownCount()).toBe(0);
    s.replace('k', 1, { kind: 'created', id: '2', rowId: 'r2' });
    expect(s.createdCount()).toBe(2);
    expect(s.at('k', 1)?.kind).toBe('created');
  });
});

describe('CreateEntryFlow', () => {
  let rows: ReturnType<typeof signal<Record<string, string>[]>>;
  let privileges: EntryPrivileges;
  let outcomes: Array<CreateOutcome | null | undefined>;
  let modalOpen: ReturnType<typeof vi.fn>;
  let host: FlowHost<Record<string, string>>;
  let onCreated: Mock<(r: ReconciliationTransaction) => void>;
  let afterCreated: Mock<() => void>;
  let deps: FlowDeps;
  let toast: { success: ReturnType<typeof vi.fn>; warning: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let service: { checkLedger: ReturnType<typeof vi.fn> };
  let flow: CreateEntryFlow<Record<string, string>>;

  beforeEach(() => {
    rows = signal<Record<string, string>[]>([feeRow()]);
    privileges = { expense: true, journal: true };
    outcomes = [];
    modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(outcomes.shift()) }));
    toast = { success: vi.fn(), warning: vi.fn(), info: vi.fn(), error: vi.fn() };
    service = { checkLedger: vi.fn() };
    onCreated = vi.fn<(r: ReconciliationTransaction) => void>();
    afterCreated = vi.fn<() => void>();
    host = {
      rows: () => rows(),
      toLine: r => lineFromModalRow(r, true),
      base: () => ({ accountId: 'bank-1', privileges, period: { from: '2026-11-01', to: '2026-11-30' }, knownIds: new Set<string>() }),
      onCreated: (r: ReconciliationTransaction) => onCreated(r),
      afterCreated: () => afterCreated(),
    };
    deps = { modal: { open: modalOpen } as any, service: service as any, toast: toast as any, translate: { instant: (k: string) => k } as any };
    flow = new CreateEntryFlow(host, deps);
  });

  it('every line starts creatable when the user may add the type', () => {
    expect(flow.view()[0].canCreate).toBe(true);
    expect(flow.creatable()).toHaveLength(1);
  });

  it('a line is not creatable without an add privilege for any type that fits it', () => {
    privileges = { expense: false, journal: false };
    expect(flow.view()[0].canCreate).toBe(false);
    privileges = { expense: true, journal: false };
    rows.set([feeRow({ Amount: '100' })]); // money in can only be a journal
    expect(flow.view()[0].canCreate).toBe(false);
  });

  describe('created', () => {
    it('hands the REAL ledger row to the host, marks the line created and keeps it visible', async () => {
      const row = real();
      outcomes.push({ kind: 'created', id: 'exp-9', row });
      await flow.createOne(flow.view()[0]);
      expect(onCreated).toHaveBeenCalledTimes(1);
      expect(onCreated).toHaveBeenCalledWith(row);
      expect(afterCreated).toHaveBeenCalledTimes(1);
      const v = flow.view();
      expect(v).toHaveLength(1);                         // still listed: never removed
      expect(v[0].state).toEqual({ kind: 'created', id: 'exp-9', rowId: 'exp-9' });
      expect(v[0].canCreate).toBe(false);                // its Create button is gone
      expect(flow.createdCount()).toBe(1);               // "created: N"
      expect(rows()).toHaveLength(1);                    // the statement rows (and so the tile totals) are untouched
    });

    it('identical statement lines are interchangeable: creating one leaves the other creatable', async () => {
      rows.set([feeRow(), feeRow()]);
      outcomes.push({ kind: 'created', id: 'exp-9', row: real() });
      await flow.createOne(flow.view()[0]);
      expect(flow.view().map(v => v.canCreate)).toEqual([false, true]);
    });
  });

  describe('created but not found', () => {
    it('is locked as created: no Create again, the id is kept, nothing is added to the sheet', async () => {
      outcomes.push({ kind: 'not-found', id: 'exp-9', ctx });
      await flow.createOne(flow.view()[0]);
      const v = flow.view()[0];
      expect(v.state).toEqual({ kind: 'not-found', id: 'exp-9', ctx });
      expect(v.canCreate).toBe(false);
      expect(onCreated).not.toHaveBeenCalled();     // no real row to give
      expect(afterCreated).toHaveBeenCalledTimes(1); // but the server did write something
      expect(flow.createdCount()).toBe(1);
      expect(toast.warning).toHaveBeenCalled();
    });
  });

  describe('unknown', () => {
    beforeEach(async () => {
      outcomes.push({ kind: 'unknown', ctx });
      await flow.createOne(flow.view()[0]);
    });

    it('disables re-create and adds nothing to the sheet', () => {
      const v = flow.view()[0];
      expect(v.state?.kind).toBe('unknown');
      expect(v.canCreate).toBe(false);
      expect(onCreated).not.toHaveBeenCalled();
      expect(afterCreated).not.toHaveBeenCalled();
      expect(flow.unknownCount()).toBe(1);
      expect(flow.createdCount()).toBe(0);
    });

    it('"Check ledger" that finds the entry turns it into created and gives the host the real row', async () => {
      const found = real('exp-9');
      service.checkLedger.mockResolvedValue(found);
      await flow.check(flow.view()[0]);
      expect(service.checkLedger).toHaveBeenCalledWith(ctx, expect.any(Set), expect.any(Number));
      expect(onCreated).toHaveBeenCalledWith(found);
      expect(flow.view()[0].state?.kind).toBe('created');
    });

    it('"Check ledger" that finds nothing releases the line so the user can create it again', async () => {
      service.checkLedger.mockResolvedValue(null);
      await flow.check(flow.view()[0]);
      expect(flow.view()[0].state).toBeNull();
      expect(flow.view()[0].canCreate).toBe(true);
      expect(toast.info).toHaveBeenCalled();
    });

    it('a failed check keeps the line locked', async () => {
      service.checkLedger.mockRejectedValue(new Error('network'));
      await flow.check(flow.view()[0]);
      expect(flow.view()[0].state?.kind).toBe('unknown');
      expect(toast.error).toHaveBeenCalled();
    });

    it('never creates anything by itself: no automatic retry', () => {
      expect(modalOpen).toHaveBeenCalledTimes(1);
    });
  });

  it('"Check ledger" only acts on a line whose outcome is unknown', async () => {
    outcomes.push({ kind: 'created', id: 'exp-9', row: real() });
    await flow.createOne(flow.view()[0]);
    await flow.check(flow.view()[0]);
    expect(service.checkLedger).not.toHaveBeenCalled();
    await flow.check({ ...flow.view()[0], state: null });
    expect(service.checkLedger).not.toHaveBeenCalled();
  });

  it('cancelling the dialog changes nothing', async () => {
    outcomes.push(null);
    await flow.createOne(flow.view()[0]);
    expect(flow.view()[0].state).toBeNull();
    expect(onCreated).not.toHaveBeenCalled();
    expect(afterCreated).not.toHaveBeenCalled();
  });

  it('a second click while the first is still open is ignored (in-flight lock)', async () => {
    outcomes.push({ kind: 'created', id: 'exp-9', row: real() });
    const first = flow.createOne(flow.view()[0]);
    await flow.createOne(flow.view()[0]);               // double click
    await first;
    expect(modalOpen).toHaveBeenCalledTimes(1);
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(flow.busy()).toBe(false);
  });

  it('a line already created cannot be sent again', async () => {
    outcomes.push({ kind: 'created', id: 'exp-9', row: real() });
    await flow.createOne(flow.view()[0]);
    await flow.createOne(flow.view()[0]);
    expect(modalOpen).toHaveBeenCalledTimes(1);
  });

  describe('bulk', () => {
    it('applies each line result as it arrives and refreshes once at the end', async () => {
      rows.set([feeRow({ Reference: 'A' }), feeRow({ Reference: 'B' }), feeRow({ Reference: 'C' })]);
      flow.toggleAll(true);
      expect(flow.selectedRows()).toHaveLength(3);
      modalOpen.mockImplementation((_c, cfg: any) => ({
        afterClosed: async () => {
          const lines: StatementLine[] = cfg.data.lines;
          cfg.data.onLineResult(lines[0], { kind: 'created', id: 'e1', row: real('e1') });
          cfg.data.onLineResult(lines[1], { kind: 'unknown', ctx });
          // the run stopped after the unknown answer: the third line was never sent
        },
      }));
      await flow.createSelected();
      await Promise.resolve();
      const v = flow.view();
      expect(v.map(x => x.state?.kind ?? null)).toEqual(['created', 'unknown', null]);
      expect(v[2].canCreate).toBe(true);
      expect(onCreated).toHaveBeenCalledTimes(1);
      expect(afterCreated).toHaveBeenCalledTimes(1);
      expect(flow.selected().size).toBe(0);
    });

    it('does nothing without a selection', async () => {
      await flow.createSelected();
      expect(modalOpen).not.toHaveBeenCalled();
    });
  });
});
