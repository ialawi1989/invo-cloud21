import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { ApiService } from '@core/http';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { EntryDraft } from '../models/create-entry.types';
import { CreateEntryService, classifyHttpError, resolveMethodAccount } from './create-entry.service';

const row = (over: Partial<ReconciliationTransaction>): ReconciliationTransaction => ({
  id: 'x', reference: 'Expense', referenceId: null, referenceNumber: '', transactionDetails: '', date: '2026-11-10',
  Debit: 0, Credit: 0, reconcile: false, ...over,
} as ReconciliationTransaction);

const draft = (over: Partial<EntryDraft> = {}): EntryDraft => ({
  type: 'expense', direction: 'out', date: '2026-11-10', amount: 100, branchId: 'br-1', bankAccountId: 'bank-1',
  offsetAccountId: 'exp-1', paymentMethodId: 'pm-1', reference: 'REF-1', note: 'Bank fee', tax: null, supplierId: null,
  expenseNumber: '', ...over,
});

type Req = { kind: 'get' | 'post'; url: string; body?: any };
type Handler = (req: Req) => any;

describe('classifyHttpError', () => {
  it('a server answer (4xx / 500 with a body) is a failure carrying the server message', () => {
    const e = new HttpErrorResponse({ status: 400, error: { success: false, msg: 'Expense Number Already Used' } });
    expect(classifyHttpError(e)).toEqual({ kind: 'failed', message: 'Expense Number Already Used' });
    expect(classifyHttpError(new HttpErrorResponse({ status: 500, error: { message: 'boom' } }))).toEqual({ kind: 'failed', message: 'boom' });
    expect(classifyHttpError(new HttpErrorResponse({ status: 422, error: 'plain text' }))).toEqual({ kind: 'failed', message: 'plain text' });
  });
  it.each([0, 408, 502, 503, 504])('status %i has no usable answer: unknown', status => {
    expect(classifyHttpError(new HttpErrorResponse({ status, error: null }))).toEqual({ kind: 'unknown' });
  });
  it('a timeout or abort is unknown; any other thrown error is a plain failure', () => {
    expect(classifyHttpError(Object.assign(new Error('t'), { name: 'TimeoutError' }))).toEqual({ kind: 'unknown' });
    expect(classifyHttpError(Object.assign(new Error('a'), { name: 'AbortError' }))).toEqual({ kind: 'unknown' });
    expect(classifyHttpError(new Error('bug'))).toEqual({ kind: 'failed', message: 'bug' });
  });
});

describe('resolveMethodAccount (the server rule: branch account, else default)', () => {
  it('prefers the branch account', () => {
    const d = { accountId: 'default', branchesAccounts: [{ branchId: 'br-2', accountId: 'b2' }, { branchId: 'br-1', accountId: 'b1' }] };
    expect(resolveMethodAccount(d, 'br-1')).toBe('b1');
  });
  it('falls back to the default account, and to null without data', () => {
    expect(resolveMethodAccount({ accountId: 'default', branchesAccounts: [{ branchId: 'br-2', accountId: 'b2' }] }, 'br-1')).toBe('default');
    expect(resolveMethodAccount({ accountId: 'default', branchesAccounts: null }, 'br-1')).toBe('default');
    expect(resolveMethodAccount(null, 'br-1')).toBeNull();
  });
});

describe('CreateEntryService', () => {
  let calls: Req[];
  let handler: Handler;
  let banking: { getTransactions: ReturnType<typeof vi.fn> };
  let service: CreateEntryService;

  const sent = (url: string) => calls.filter(c => c.url === url);

  beforeEach(() => {
    calls = [];
    handler = () => ({ success: true, data: {} });
    banking = { getTransactions: vi.fn().mockResolvedValue({ list: [], count: 0, pageCount: 1 }) };
    const api = {
      get: (url: string): Req => ({ kind: 'get', url }),
      post: (url: string, body?: any): Req => ({ kind: 'post', url, body }),
      request: vi.fn(async (req: Req) => { calls.push(req); return handler(req); }),
    };
    TestBed.configureTestingModule({
      providers: [{ provide: ApiService, useValue: api }, { provide: BankingOverviewService, useValue: banking }],
    });
    service = TestBed.inject(CreateEntryService);
  });

  /** A server that numbers expenses and saves what it is sent. */
  const expenseServer = (over: Partial<Record<string, Handler>> = {}) => {
    let n = 0;
    handler = req => {
      if (req.url === 'accounts/getExpenseNumber/') return { success: true, data: { expenseNumber: `EXP-${++n}` } };
      if (req.url === 'accounts/saveExpense') return over['save']?.(req) ?? { success: true, data: { id: 'exp-9' } };
      return { success: true, data: {} };
    };
  };

  describe('create: the four outcomes are never conflated', () => {
    it('created: the REAL ledger row is returned, found by the id the server gave', async () => {
      expenseServer();
      const real = row({ id: 'exp-9', reference: 'Expense', Credit: 100, referenceNumber: 'REF-1' });
      banking.getTransactions.mockResolvedValue({ list: [row({ id: 'other' }), real], count: 2, pageCount: 1 });
      const out = await service.create(draft(), 3);
      expect(out).toEqual({ kind: 'created', id: 'exp-9', row: real });
      // the re-query is for that bank account, branch and day only
      expect(banking.getTransactions).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'bank-1', branchId: 'br-1', fromDate: '2026-11-10', toDate: '2026-11-10' }));
    });

    it('failed: a server error carries the SERVER message, writes nothing and does not touch the ledger', async () => {
      expenseServer({ save: () => { throw new HttpErrorResponse({ status: 400, error: { success: false, msg: 'Expense Number Already Used' } }); } });
      const out = await service.create(draft(), 3);
      expect(out).toEqual({ kind: 'failed', message: 'Expense Number Already Used' });
      expect(banking.getTransactions).not.toHaveBeenCalled();
      expect(sent('accounts/saveExpense')).toHaveLength(1); // never retried
    });

    it('failed: a 200 answer with success false is also a failure with its message', async () => {
      expenseServer({ save: () => ({ success: false, msg: 'Total must be Greater than Zero' }) });
      expect(await service.create(draft(), 3)).toEqual({ kind: 'failed', message: 'Total must be Greater than Zero' });
    });

    it('unknown: no server response (network) - the entry may exist, so no re-query and no retry', async () => {
      expenseServer({ save: () => { throw new HttpErrorResponse({ status: 0, error: null }); } });
      const out = await service.create(draft(), 3);
      expect(out).toMatchObject({ kind: 'unknown', ctx: { type: 'expense', accountId: 'bank-1', branchId: 'br-1', date: '2026-11-10', amount: 100, direction: 'out', reference: 'REF-1' } });
      expect(sent('accounts/saveExpense')).toHaveLength(1);
      expect(banking.getTransactions).not.toHaveBeenCalled();
    });

    it('unknown: a gateway timeout (504) is not a server answer either', async () => {
      expenseServer({ save: () => { throw new HttpErrorResponse({ status: 504, error: '<html>' }); } });
      expect((await service.create(draft(), 3)).kind).toBe('unknown');
    });

    it('unknown: "saved" with no id cannot be looked up by id', async () => {
      expenseServer({ save: () => ({ success: true, data: {} }) });
      expect((await service.create(draft(), 3)).kind).toBe('unknown');
      expect(banking.getTransactions).not.toHaveBeenCalled();
    });

    it('created but not found: we keep the returned id when the ledger does not return the row', async () => {
      expenseServer();
      banking.getTransactions.mockResolvedValue({ list: [row({ id: 'something-else' })], count: 1, pageCount: 1 });
      expect(await service.create(draft(), 3)).toMatchObject({ kind: 'not-found', id: 'exp-9' });
    });

    it('created but not found: also when the re-query itself fails', async () => {
      expenseServer();
      banking.getTransactions.mockRejectedValue(new Error('network'));
      expect(await service.create(draft(), 3)).toMatchObject({ kind: 'not-found', id: 'exp-9' });
    });

    it('a failing expense-number lookup is a failure and nothing is saved', async () => {
      handler = req => { if (req.url === 'accounts/getExpenseNumber/') throw new HttpErrorResponse({ status: 0, error: null }); return { success: true, data: { id: 'x' } }; };
      expect((await service.create(draft(), 3)).kind).toBe('failed');
      expect(sent('accounts/saveExpense')).toHaveLength(0);
    });
  });

  it('every expense gets a fresh number (numbers are not reserved)', async () => {
    expenseServer();
    banking.getTransactions.mockResolvedValue({ list: [row({ id: 'exp-9' })], count: 1, pageCount: 1 });
    await service.create(draft(), 3);
    await service.create(draft(), 3);
    expect(sent('accounts/getExpenseNumber/')).toHaveLength(2);
    expect(sent('accounts/saveExpense').map(c => c.body.expenseNumber)).toEqual(['EXP-1', 'EXP-2']);
  });

  it('journal: the real row is found by the journal id (the ledger row id is the line id)', async () => {
    handler = req => (req.url === 'accounts/saveManualJournal' ? { success: true, data: { id: 'jrn-5' } } : { success: true, data: {} });
    const real = row({ id: 'line-5', reference: 'Journal', referenceId: 'jrn-5', Debit: 100 });
    banking.getTransactions.mockResolvedValue({ list: [real], count: 1, pageCount: 1 });
    const out = await service.create(draft({ type: 'journal', direction: 'in' }), 3);
    expect(out).toEqual({ kind: 'created', id: 'jrn-5', row: real });
    const body = sent('accounts/saveManualJournal')[0].body;
    expect(body.status).toBe('Open');
    expect(body.lines[0]).toMatchObject({ accountId: 'bank-1', debit: 100 });
    expect(sent('accounts/getExpenseNumber/')).toHaveLength(0);
  });

  it('"Check ledger" finds the entry by date, amount and reference, ignoring ids already on screen', async () => {
    const ctx = { type: 'expense' as const, accountId: 'bank-1', branchId: 'br-1', date: '2026-11-10', amount: 100, direction: 'out' as const, reference: 'REF-1' };
    banking.getTransactions.mockResolvedValue({ list: [row({ id: 'seen', Credit: 100, referenceNumber: 'REF-1' }), row({ id: 'new', Credit: 100, referenceNumber: 'REF-1' })], count: 2, pageCount: 1 });
    expect((await service.checkLedger(ctx, new Set(['seen']), 3))?.id).toBe('new');
    expect(await service.checkLedger(ctx, new Set(['seen', 'new']), 3)).toBeNull();
  });

  it('only payment methods that post to the bank account at that branch are offered', async () => {
    handler = req => {
      if (req.url === 'accounts/getMiniPaymentMethodList') return { success: true, data: { list: [{ id: 'm1', name: 'Cash' }, { id: 'm2', name: 'Card' }, { id: 'm3', name: 'Broken' }, { id: 'm4', name: 'Other' }] } };
      if (req.url.endsWith('/m1')) return { data: { accountId: 'bank-1', branchesAccounts: null } };
      if (req.url.endsWith('/m2')) return { data: { accountId: 'other', branchesAccounts: [{ branchId: 'br-1', accountId: 'bank-1' }] } };
      if (req.url.endsWith('/m3')) throw new HttpErrorResponse({ status: 500, error: 'x' });
      return { data: { accountId: 'bank-1', branchesAccounts: [{ branchId: 'br-1', accountId: 'elsewhere' }] } };
    };
    const list = await service.resolveMethods('br-1', 'bank-1');
    expect(list.map(m => m.id)).toEqual(['m1', 'm2']);
  });

  it('transfer look-up asks the OTHER account for a few days around the date', async () => {
    banking.getTransactions.mockResolvedValue({ list: [row({ id: 'leg', Debit: 50, date: '2026-11-11' })], count: 1, pageCount: 1 });
    const hit = await service.transferLookalike('bank-2', { date: '2026-11-10', amount: 50, direction: 'out' }, 3);
    expect(hit?.id).toBe('leg');
    expect(banking.getTransactions).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'bank-2', fromDate: '2026-11-07', toDate: '2026-11-13' }));
  });
});
