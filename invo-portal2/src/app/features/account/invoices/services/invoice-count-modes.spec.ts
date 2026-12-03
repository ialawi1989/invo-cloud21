import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiService } from '@core/http/services/api.service';
import { OnDemandCount } from '@shared/components/list-page/utils/on-demand-count';
import { pageInfoFromResponse, resolvePage } from '@shared/components/list-page/utils/page-info';
import { buildInvoiceCountBody, buildInvoiceListBody, InvoiceListInput } from './invoice-list-requests';
import { InvoicesService } from './invoices.service';

/**
 * Drives the real list-page count state machine with the real Invoices request builders and service, against a fake API,
 * and asserts on what goes over the wire.
 */
describe('Invoices list: on-demand total on the wire', () => {
  let sent: { url: string; body: any; signal?: AbortSignal }[];
  let service: InvoicesService;
  let countAnswer: () => Promise<any>;
  const input: InvoiceListInput = {
    page: 3, limit: 30, searchTerm: 'acme',
    sortBy: { sortValue: 'total', sortDirection: 'ASC' },
    filter: { status: ['Paid'], branches: ['b1'], fromDate: '2026-01-01T00:00:00', toDate: '2026-03-31', sources: ['POS'] },
  };
  const sigOf = (p: InvoiceListInput) => JSON.stringify([p.searchTerm || '', p.filter ?? {}]);
  const makeCount = (current: () => InvoiceListInput) => new OnDemandCount<InvoiceListInput>({
    fetch: (p, signal) => service.getInvoiceCount(buildInvoiceCountBody(p), signal),
    signature: sigOf, currentSignature: () => sigOf(current()), onChange: () => {}, sticky: () => false,
  });

  beforeEach(() => {
    sent = [];
    countAnswer = async () => ({ success: true, data: { count: 4321 } });
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [
        InvoicesService,
        { provide: TranslateService, useValue: {} },
        {
          provide: ApiService,
          useValue: {
            post: (url: string, body: any) => ({ url, body }),
            request: async (r: any, opts?: { signal?: AbortSignal }) => {
              sent.push({ url: r.url, body: r.body, signal: opts?.signal });
              if (r.body?.countOnly) return countAnswer();
              // The API honours skipCount: hasNext and no count / pageCount.
              return { success: true, data: r.body?.skipCount
                ? { list: [{ id: 1 }], hasNext: true, startIndex: 61, lastIndex: 61 }
                : { list: [{ id: 1 }], count: 99, pageCount: 4, startIndex: 61, lastIndex: 61 } };
            },
          },
        },
      ],
    });
    service = TestBed.inject(InvoicesService);
  });
  afterEach(() => vi.useRealTimers());

  it('load: ONE request, with skipCount, and no countOnly; count / pageCount stay undefined (unknown)', async () => {
    const res = await service.getInvoiceList(buildInvoiceListBody(input, true));
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe('accounts/getInvoices/');
    expect(sent[0].body.skipCount).toBe(true);
    expect(sent[0].body.countOnly).toBeUndefined();
    expect(res.count).toBeUndefined();
    expect(res.pageCount).toBeUndefined();
    expect(res.hasNext).toBe(true);
    // what the list page makes of it: total unknown, a next page exists
    expect(resolvePage(pageInfoFromResponse(res, 3, 30), 1)).toMatchObject({ totalKnown: false, hasNext: true });
  });

  it('click: exactly ONE countOnly request with the same search and filters and no page, limit or sort', async () => {
    const oc = makeCount(() => input);
    await service.getInvoiceList(buildInvoiceListBody(input, true));
    oc.observe(input);
    expect(sent).toHaveLength(1);

    oc.request(input);
    oc.request(input);                       // a second click while counting does nothing
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(2);
    const count = sent[1].body;
    expect(count.countOnly).toBe(true);
    expect(count.searchTerm).toBe('acme');
    expect(count.filter).toEqual(sent[0].body.filter);   // same search, status, branches, date range, sources
    expect(count.filter).toMatchObject({ status: ['Paid'], branches: ['b1'], fromDate: '2026-01-01', toDate: '2026-03-31' });
    for (const k of ['page', 'limit', 'sortBy', 'skipCount']) expect(k in count).toBe(false);
    expect(oc.current).toMatchObject({ status: 'known', total: 4321 });
  });

  it('page, page size and sort changes send NO count request and keep the known total', async () => {
    const oc = makeCount(() => input);
    oc.observe(input);
    oc.request(input);
    await vi.advanceTimersByTimeAsync(0);
    const before = sent.length;
    oc.observe({ ...input, page: 4 });
    oc.observe({ ...input, limit: 100 });
    oc.observe({ ...input, sortBy: { sortValue: 'invoiceDate', sortDirection: 'DESC' } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent.length).toBe(before);
    expect(oc.current).toMatchObject({ status: 'known', total: 4321 });
  });

  it('a search or filter change resets the total to unknown, requests nothing, and aborts a count in flight', async () => {
    let now = input;
    const oc = makeCount(() => now);
    oc.observe(input);
    countAnswer = () => new Promise(() => {});          // never answers: stays in flight
    oc.request(input);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent[sent.length - 1].signal?.aborted).toBe(false);
    now = { ...input, searchTerm: 'zeta' };
    oc.observe(now);
    expect(oc.current).toMatchObject({ status: 'unknown' });
    expect(sent[sent.length - 1].signal?.aborted).toBe(true);   // the HTTP call is cancelled
    const n = sent.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent.length).toBe(n);                                // and nothing new goes out by itself
  });

  it('a failed count shows as failed (Retry), leaves the list untouched, and Retry asks again', async () => {
    const oc = makeCount(() => input);
    oc.observe(input);
    const list = await service.getInvoiceList(buildInvoiceListBody(input, true));
    countAnswer = async () => { throw new Error('HTTP 500'); };
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    oc.request(input);
    await vi.advanceTimersByTimeAsync(0);
    expect(oc.current).toMatchObject({ status: 'failed' });
    expect(list.list).toHaveLength(1);                          // the loaded page is unaffected
    countAnswer = async () => ({ success: true, data: { count: 12 } });
    oc.request(input);                                          // Retry
    await vi.advanceTimersByTimeAsync(0);
    expect(oc.current).toMatchObject({ status: 'known', total: 12 });
  });

  it('a countOnly answer with no number is a failure, not a total of 0', async () => {
    const oc = makeCount(() => input);
    oc.observe(input);
    countAnswer = async () => ({ success: true, data: {} });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    oc.request(input);
    await vi.advanceTimersByTimeAsync(0);
    expect(oc.current.status).toBe('failed');
  });

  it('an API that ignores skipCount and still sends a total: it is used as known', async () => {
    const res = await service.getInvoiceList(buildInvoiceListBody(input, false));   // no flag => the API counts
    expect(res.count).toBe(99);
    expect(resolvePage(pageInfoFromResponse(res, 3, 30), 1)).toMatchObject({ totalKnown: true, total: 99 });
  });

  it('without the flag the body is the old one (no skipCount, no countOnly)', () => {
    const body = buildInvoiceListBody(input, false);
    expect('skipCount' in body).toBe(false);
    expect('countOnly' in body).toBe(false);
    expect(body).toMatchObject({ page: 3, limit: 30, searchTerm: 'acme', sortBy: { sortValue: 'total', sortDirection: 'ASC' } });
  });
});
