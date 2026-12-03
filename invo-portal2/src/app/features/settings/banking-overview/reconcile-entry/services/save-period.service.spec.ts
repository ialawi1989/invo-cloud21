import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { ApiService } from '@core/http';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { SaveReconciliationPayload } from '../../services/banking-overview.types';
import { SavePeriodService } from './save-period.service';

const payload = (over: Partial<SaveReconciliationPayload> = {}): SaveReconciliationPayload => ({
  id: '', accountId: 'bank-1', from: '2026-11-01', to: '2026-11-30', closingBalance: 100, status: 'in-progress', attachment: [], transactions: [], ...over,
});

type Req = { kind: 'post'; url: string; body: unknown };

describe('SavePeriodService', () => {
  let posted: Req[];
  let respond: (req: Req) => unknown;
  let getReconciliationList: ReturnType<typeof vi.fn>;
  let service: SavePeriodService;

  beforeEach(() => {
    posted = [];
    respond = () => ({ success: true, data: [] });
    getReconciliationList = vi.fn().mockResolvedValue({ list: [], count: 0, pageCount: 1 });
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: { post: (url: string, body: unknown): Req => ({ kind: 'post', url, body }), request: vi.fn(async (r: Req) => { posted.push(r); return respond(r); }) } },
        { provide: BankingOverviewService, useValue: {
          getReconciliationList,
          getReconciliationDate: vi.fn().mockResolvedValue({ date: '2026-11-01', minDate: '2026-01-01' }),
          getOpeningBalance: vi.fn().mockResolvedValue({ Debit: 250.5, Credit: 0, transactionDetails: 'Opening Balance', date: '2026-11-01' }),
        } },
      ],
    });
    service = TestBed.inject(SavePeriodService);
  });

  const newest = (over: Record<string, unknown> = {}) => ({
    list: [{ id: 'new-1', status: 'in-progress', from: '2026-11-01', to: '2026-11-30', ...over }], count: 1, pageCount: 1,
  });

  it('posts the payload unchanged to the existing endpoint, once', async () => {
    getReconciliationList.mockResolvedValue(newest());
    const p = payload();
    await service.save(p);
    expect(posted).toHaveLength(1);
    expect(posted[0].url).toBe('accounts/saveReconciliation');
    expect(posted[0].body).toBe(p);
  });

  describe('the outcomes are never mixed up', () => {
    it('saved: the id comes from the newest in-progress period that starts on the same day (the create answer has none)', async () => {
      getReconciliationList.mockResolvedValue(newest());
      expect(await service.save(payload())).toEqual({ kind: 'saved', id: 'new-1' });
      expect(getReconciliationList).toHaveBeenCalledWith({ accountId: 'bank-1', page: 1, limit: 1 });
    });

    it('saved, but the new period cannot be found: still saved, no id', async () => {
      getReconciliationList.mockResolvedValue({ list: [], count: 0, pageCount: 1 });
      expect(await service.save(payload())).toEqual({ kind: 'saved', id: null });
    });

    it('saved, but the newest period is another one (different start, or not in progress): no id, never a wrong one', async () => {
      getReconciliationList.mockResolvedValue(newest({ from: '2026-10-01' }));
      expect(await service.save(payload())).toEqual({ kind: 'saved', id: null });
      getReconciliationList.mockResolvedValue(newest({ status: 'reconciled' }));
      expect(await service.save(payload())).toEqual({ kind: 'saved', id: null });
    });

    it('saved, and the look-up itself fails: still saved', async () => {
      getReconciliationList.mockRejectedValue(new Error('network'));
      expect(await service.save(payload())).toEqual({ kind: 'saved', id: null });
    });

    it('failed: the SERVER message of an HTTP error, nothing looked up, nothing retried', async () => {
      respond = () => { throw new HttpErrorResponse({ status: 400, error: { success: false, msg: 'Reconciliation Date Already Used' } }); };
      expect(await service.save(payload())).toEqual({ kind: 'failed', message: 'Reconciliation Date Already Used' });
      expect(posted).toHaveLength(1);
      expect(getReconciliationList).not.toHaveBeenCalled();
    });

    it('failed: a 200 answer with success false carries its message too', async () => {
      respond = () => ({ success: false, msg: 'Please Select Transactions To reconcile' });
      expect(await service.save(payload())).toEqual({ kind: 'failed', message: 'Please Select Transactions To reconcile' });
    });

    it.each([0, 408, 502, 503, 504])('unknown: status %i is no usable answer; the list is not read and nothing is retried', async status => {
      respond = () => { throw new HttpErrorResponse({ status, error: null }); };
      expect(await service.save(payload())).toEqual({ kind: 'unknown' });
      expect(posted).toHaveLength(1);
      expect(getReconciliationList).not.toHaveBeenCalled();
    });
  });

  describe('findCreated (for "Check reconciliations list")', () => {
    it('finds the period by its start day, reading a server date-time as the calendar day', async () => {
      getReconciliationList.mockResolvedValue(newest({ from: new Date(2026, 10, 1).toISOString() }));
      expect(await service.findCreated('bank-1', '2026-11-01')).toBe('new-1');
    });
    it('is null when nothing matches', async () => {
      expect(await service.findCreated('bank-1', '2026-11-01')).toBeNull();
      getReconciliationList.mockResolvedValue(newest({ from: '2026-11-02' }));
      expect(await service.findCreated('bank-1', '2026-11-01')).toBeNull();
    });
    it('a failing look-up throws, so the caller can say it could not check', async () => {
      getReconciliationList.mockRejectedValue(new Error('network'));
      await expect(service.findCreated('bank-1', '2026-11-01')).rejects.toThrow();
    });
  });

  it('reads the server\'s suggested start and the opening balance (display only)', async () => {
    expect(await service.suggestFrom('bank-1')).toBe('2026-11-01');
    expect(await service.openingBalance('bank-1', '2026-11-01')).toBe(250.5);
  });
});
