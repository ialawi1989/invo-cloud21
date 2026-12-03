import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { ApiService } from '@core/http';
import { BankingOverviewService } from './banking-overview.service';
import { SaveReconciliationPayload } from './banking-overview.types';

describe('BankingOverviewService: the server\'s answer to a write', () => {
  let api: { post: ReturnType<typeof vi.fn>; put: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn>; request: ReturnType<typeof vi.fn> };
  let service: BankingOverviewService;

  beforeEach(() => {
    api = { post: vi.fn((u: string) => u), put: vi.fn((u: string) => u), delete: vi.fn((u: string) => u), request: vi.fn() };
    TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: api }] });
    service = TestBed.inject(BankingOverviewService);
  });
  const payload = { id: '', accountId: 'a1' } as unknown as SaveReconciliationPayload;

  it('save / delete / undo: a success is ok with no message; a refusal (HTTP 200, success:false) carries the server text', async () => {
    api.request.mockResolvedValueOnce({ success: true, data: {} });
    expect(await service.saveResult(payload)).toEqual({ ok: true, message: '' });
    api.request.mockResolvedValueOnce({ success: false, msg: 'Reconciliation Date Already Used' });
    expect(await service.saveResult(payload)).toEqual({ ok: false, message: 'Reconciliation Date Already Used' });
    api.request.mockResolvedValueOnce({ success: false, msg: 'Reconciliation not found' });
    expect(await service.deleteResult('r1')).toEqual({ ok: false, message: 'Reconciliation not found' });
    api.request.mockResolvedValueOnce({ success: false, msg: 'Only Latest Reconciliation Can Be Edited' });
    expect(await service.undoResult('r1')).toEqual({ ok: false, message: 'Only Latest Reconciliation Can Be Edited' });
  });

  it('they call the same three endpoints as the boolean methods', async () => {
    api.request.mockResolvedValue({ success: true });
    await service.saveResult(payload);
    await service.deleteResult('r1');
    await service.undoResult('r1');
    expect(api.post).toHaveBeenCalledWith('accounts/saveReconciliation', payload);
    expect(api.delete).toHaveBeenCalledWith('accounts/deleteReconcilation/r1');
    expect(api.put).toHaveBeenCalledWith('accounts/undoReconcilation/r1', {});
  });

  it('a request with NO ANSWER still throws (it is not turned into a refusal)', async () => {
    api.request.mockRejectedValue(new HttpErrorResponse({ status: 0, error: null }));
    await expect(service.saveResult(payload)).rejects.toBeInstanceOf(HttpErrorResponse);
    await expect(service.undoResult('r1')).rejects.toBeInstanceOf(HttpErrorResponse);
    await expect(service.deleteResult('r1')).rejects.toBeInstanceOf(HttpErrorResponse);
  });

  it('the boolean methods are unchanged', async () => {
    api.request.mockResolvedValueOnce({ success: false, msg: 'x' });
    expect(await service.save(payload)).toBe(false);
    api.request.mockResolvedValueOnce({ success: true });
    expect(await service.delete('r1')).toBe(true);
  });

  it('opening balance: a refusal throws with the server text instead of reading as a balance of 0', async () => {
    api.request.mockResolvedValueOnce({ success: false, msg: 'Account not found' });
    await expect(service.getOpeningBalance('a1', '2026-11-01')).rejects.toThrow('Account not found');
  });

  it('opening balance: a normal answer, and an answer with no data, behave as before', async () => {
    api.request.mockResolvedValueOnce({ success: true, data: { Debit: '12.5', Credit: 0, transactionDetails: 'Opening Balance', date: '2026-11-01' } });
    expect(await service.getOpeningBalance('a1', '2026-11-01')).toMatchObject({ Debit: 12.5, Credit: 0 });
    api.request.mockResolvedValueOnce({ success: true });
    expect(await service.getOpeningBalance('a1', '2026-11-01')).toMatchObject({ Debit: 0, Credit: 0, date: '2026-11-01' });
  });
});
