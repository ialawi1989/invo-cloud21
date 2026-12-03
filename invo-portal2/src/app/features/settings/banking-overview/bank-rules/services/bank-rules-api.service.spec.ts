import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi } from 'vitest';

import { ApiService } from '@core/http/services/api.service';
import { BankRulesApi } from './bank-rules-api.service';

const envelope = { v: 2, rev: 3, dp: 3, rules: [] };
const ok = { success: true, msg: '', data: { envelope, updatedBy: null, updatedAt: null } };
const refused = (msg: string, data: unknown = null) => ({ success: false, msg, data });
const http = (status: number, error?: unknown) => new HttpErrorResponse({ status, error, url: 'http://x/y' });

const make = (answer: () => unknown) => {
  const api = {
    get: vi.fn((url: string) => url), post: vi.fn((url: string, body: unknown) => ({ url, body })),
    request: vi.fn(async () => answer()),
  };
  TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: api }] });
  return { api, rules: TestBed.inject(BankRulesApi) };
};
const throws = (e: unknown) => make(() => { throw e; });

describe('BankRulesApi', () => {
  it('reads one account from the exact route, with the id encoded', async () => {
    const { api, rules } = make(() => ok);
    expect(await rules.load('a/b')).toEqual({ kind: 'ok', envelope });
    expect(api.get).toHaveBeenCalledWith('accounts/getBankRules/a%2Fb');
  });

  it('saves with the exact route and body', async () => {
    const { api, rules } = make(() => ok);
    expect(await rules.save('acc', 2, [])).toEqual({ kind: 'saved', envelope });
    expect(api.post).toHaveBeenCalledWith('accounts/saveBankRules', { accountId: 'acc', expectedRev: 2, rules: [] });
    expect(api.request).toHaveBeenCalledTimes(1);
  });

  it('a success:false answer on load is a refusal with the server\'s words', async () => {
    expect(await make(() => refused('Account not found')).rules.load('a')).toEqual({ kind: 'refused', message: 'Account not found' });
  });

  it('an answered 401 / 403 with success:false is a refusal too', async () => {
    expect(await throws(http(403, refused('No'))).rules.load('a')).toEqual({ kind: 'refused', message: 'No' });
  });

  it.each([0, 404, 408, 500, 502, 503, 504])('load: status %i is unreachable, never a refusal', async status => {
    expect(await throws(http(status, refused('x'))).rules.load('a')).toEqual({ kind: 'unreachable' });
  });

  it('load: a malformed success body or a thrown non-HTTP error is unreachable', async () => {
    expect(await make(() => ({ success: true, data: {} })).rules.load('a')).toEqual({ kind: 'unreachable' });
    TestBed.resetTestingModule();
    expect(await throws(new Error('boom')).rules.load('a')).toEqual({ kind: 'unreachable' });
  });

  it('save: a conflict carries the current envelope', async () => {
    expect(await make(() => refused('changed', { conflict: true, envelope })).rules.save('a', 1, [])).toEqual({ kind: 'conflict', envelope });
  });

  it('save: problems per rule', async () => {
    const issues = [{ index: 0, field: 'name', code: 'REQUIRED' }];
    expect(await make(() => refused('Some rules are not valid', { issues })).rules.save('a', 1, [])).toEqual({ kind: 'invalid', issues, message: 'Some rules are not valid' });
  });

  it('save: another refusal keeps the message', async () => {
    expect(await make(() => refused('At most 100 rules can be saved')).rules.save('a', 1, [])).toEqual({ kind: 'refused', message: 'At most 100 rules can be saved' });
  });

  it.each([0, 408, 502, 503, 504])('save: status %i means it may or may not be saved', async status => {
    expect(await throws(http(status)).rules.save('a', 1, [])).toEqual({ kind: 'unknown' });
  });

  it.each([404, 500])('save: status %i means the server could not write', async status => {
    expect(await throws(http(status, refused('x'))).rules.save('a', 1, [])).toEqual({ kind: 'unreachable' });
  });

  it('save: a timeout or an answer with no envelope is unknown, never saved', async () => {
    expect(await throws(Object.assign(new Error('t'), { name: 'TimeoutError' })).rules.save('a', 1, [])).toEqual({ kind: 'unknown' });
    TestBed.resetTestingModule();
    expect(await make(() => ({ success: true })).rules.save('a', 1, [])).toEqual({ kind: 'unknown' });
  });
});
