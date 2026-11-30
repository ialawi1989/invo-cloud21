import { TestBed } from '@angular/core/testing';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { of, throwError } from 'rxjs';

import { ApiService } from '@core/http';
import { ReconciliationFilesService, toStoredFile } from './reconciliation-files.service';

const row = { id: 'f1', reconciliationId: 'r1', kind: 'attachment', fileName: 'a.pdf', contentType: 'application/pdf', sizeBytes: '12', uploadedAt: '2026-11-01T10:00:00Z' };

describe('ReconciliationFilesService', () => {
  let post: ReturnType<typeof vi.fn>;
  let api: { request: ReturnType<typeof vi.fn>; get: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };
  let svc: ReconciliationFilesService;

  beforeEach(() => {
    post = vi.fn(() => of({ success: true, data: row }));
    api = { request: vi.fn(), get: vi.fn((u: string) => ({ get: u })), delete: vi.fn((u: string) => ({ delete: u })) };
    TestBed.configureTestingModule({ providers: [{ provide: HttpClient, useValue: { post } }, { provide: ApiService, useValue: api }] });
    svc = TestBed.inject(ReconciliationFilesService);
  });

  const sent = (): FormData => post.mock.calls[0][1];
  const f = () => new File(['x'], 'a.pdf');

  it('toStoredFile reads the server row (numbers arrive as strings, an unknown kind falls back)', () => {
    expect(toStoredFile(row)).toMatchObject({ id: 'f1', kind: 'attachment', sizeBytes: 12, fileName: 'a.pdf' });
    expect(toStoredFile({}).kind).toBe('statement');
  });

  it('uploads multipart to the new endpoint with the period id', async () => {
    const out = await svc.upload(f(), 'attachment', { reconciliationId: 'r1' });
    expect(post.mock.calls[0][0]).toMatch(/accounts\/uploadReconciliationFile$/);
    expect(sent().get('kind')).toBe('attachment');
    expect(sent().get('reconciliationId')).toBe('r1');
    expect(sent().get('accountId')).toBeNull();
    expect((sent().get('file') as File).name).toBe('a.pdf');
    expect(out).toMatchObject({ kind: 'uploaded', file: { id: 'f1' } });
  });

  it('a period a save just created is addressed by account + start date', async () => {
    await svc.upload(f(), 'statement', { accountId: 'bank-1', from: '2026-11-01' });
    expect(sent().get('accountId')).toBe('bank-1');
    expect(sent().get('from')).toBe('2026-11-01');
    expect(sent().get('reconciliationId')).toBeNull();
  });

  it('the server refusing in the body is `failed` with its words', async () => {
    post.mockReturnValue(of({ success: false, msg: 'Too many files' }));
    expect(await svc.upload(f(), 'attachment', { reconciliationId: 'r1' })).toEqual({ kind: 'failed', message: 'Too many files' });
  });

  it('an HTTP error answer is `failed`; no answer / gateway errors are `unknown`', async () => {
    post.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 400, error: { msg: 'bad type' } })));
    expect(await svc.upload(f(), 'attachment', { reconciliationId: 'r1' })).toEqual({ kind: 'failed', message: 'bad type' });
    for (const status of [0, 408, 502, 503, 504]) {
      post.mockReturnValue(throwError(() => new HttpErrorResponse({ status })));
      expect(await svc.upload(f(), 'attachment', { reconciliationId: 'r1' })).toEqual({ kind: 'unknown' });
    }
  });

  it('"success" without a stored file is not trusted', async () => {
    post.mockReturnValue(of({ success: true, data: null }));
    expect(await svc.upload(f(), 'attachment', { reconciliationId: 'r1' })).toEqual({ kind: 'unknown' });
  });

  it('list reads the stored files, and refuses loudly when the server refuses', async () => {
    api.request.mockResolvedValueOnce({ success: true, data: [row] });
    expect(await svc.list('r 1')).toHaveLength(1);
    expect(api.get).toHaveBeenCalledWith('accounts/getReconciliationFiles/r%201');
    api.request.mockResolvedValueOnce({ success: false, msg: 'nope' });
    await expect(svc.list('r1')).rejects.toThrow('nope');
  });

  it('downloadUrl returns the fresh link and refuses without one', async () => {
    api.request.mockResolvedValueOnce({ success: true, data: { url: 'https://s3/x', fileName: 'a.pdf' } });
    expect(await svc.downloadUrl('f1')).toEqual({ url: 'https://s3/x', fileName: 'a.pdf' });
    api.request.mockResolvedValueOnce({ success: true, data: {} });
    await expect(svc.downloadUrl('f1')).rejects.toThrow();
  });

  it('remove reports the server refusal instead of throwing', async () => {
    api.request.mockResolvedValueOnce({ success: true, data: null });
    expect(await svc.remove('f1')).toEqual({ ok: true, message: '' });
    expect(api.delete).toHaveBeenCalledWith('accounts/deleteReconciliationFile/f1');
    api.request.mockResolvedValueOnce({ success: false, msg: 'Period is reconciled' });
    expect(await svc.remove('f1')).toEqual({ ok: false, message: 'Period is reconciled' });
  });
});
