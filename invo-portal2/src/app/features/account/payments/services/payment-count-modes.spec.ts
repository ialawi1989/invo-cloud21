import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiService } from '@core/http/services/api.service';
import { OnDemandCount } from '@shared/components/list-page/utils/on-demand-count';
import { pageInfoFromResponse, resolvePage } from '@shared/components/list-page/utils/page-info';
import { buildPaymentCountBody, buildPaymentListBody, PaymentListInput } from './payment-list-requests';
import { PaymentsService } from './payments.service';

/**
 * Drives the real list-page count state machine with the real Payments request builders and service, against a fake API,
 * and asserts on what goes over the wire (the successful list and the Failed tab share the machinery, not the endpoint).
 */
describe('Payments list: on-demand total on the wire', () => {
  let sent: { url: string; body: any; signal?: AbortSignal }[];
  let service: PaymentsService;
  let countAnswer: () => Promise<any>;
  let failedTab: boolean;
  const input: PaymentListInput = {
    page: 3, limit: 30, searchTerm: 'acme',
    sortBy: { sortValue: 'paidAmount', sortDirection: 'ASC' },
    filter: { sources: ['POS'], branches: ['b1'], fromDate: '2026-01-01T00:00:00', toDate: '2026-03-31' },
  };
  const sigOf = (p: PaymentListInput) => JSON.stringify([p.searchTerm || '', p.filter ?? {}]);
  const makeCount = (current: () => PaymentListInput) => new OnDemandCount<PaymentListInput>({
    fetch: (p, signal) => service.getInvoicePaymentCount(buildPaymentCountBody(p), failedTab, signal),
    signature: sigOf, currentSignature: () => sigOf(current()), onChange: () => {}, sticky: () => false,
  });

  beforeEach(() => {
    sent = [];
    failedTab = false;
    countAnswer = async () => ({ success: true, data: { count: 4321 } });
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [
        PaymentsService,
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
    service = TestBed.inject(PaymentsService);
  });
  afterEach(() => vi.useRealTimers());

  it('load: ONE request, with skipCount, and no countOnly; count / pageCount stay undefined (unknown)', async () => {
    const res = await service.getInvoicePaymentsList(buildPaymentListBody(input, true));
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe('accounts/getInvoicePaymentsList');
    expect(sent[0].body.skipCount).toBe(true);
    expect(sent[0].body.countOnly).toBeUndefined();
    expect(res.count).toBeUndefined();
    expect(res.pageCount).toBeUndefined();
    expect(res.hasNext).toBe(true);
    expect(resolvePage(pageInfoFromResponse(res, 3, 30), 1)).toMatchObject({ totalKnown: false, hasNext: true });
  });

  it('click: exactly ONE countOnly request with the same search and filters and no page, limit or sort', async () => {
    const oc = makeCount(() => input);
    await service.getInvoicePaymentsList(buildPaymentListBody(input, true));
    oc.observe(input);
    expect(sent).toHaveLength(1);

    oc.request(input);
    oc.request(input);                       // a second click while counting does nothing
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(2);
    expect(sent[1].url).toBe('accounts/getInvoicePaymentsList');
    const count = sent[1].body;
    expect(count.countOnly).toBe(true);
    expect(count.searchTerm).toBe('acme');
    expect(count.filter).toEqual(sent[0].body.filter);   // same search, sources, branches, date range
    expect(count.filter).toMatchObject({ sources: ['POS'], branches: ['b1'], fromDate: '2026-01-01', toDate: '2026-03-31' });
    for (const k of ['page', 'limit', 'sortBy', 'skipCount']) expect(k in count).toBe(false);
    expect(oc.current).toMatchObject({ status: 'known', total: 4321 });
  });

  it('the Failed tab lists and counts through the failed endpoint, never the successful one', async () => {
    failedTab = true;
    const oc = makeCount(() => input);
    await service.getFailedInvoicePaymentsList(buildPaymentListBody(input, true));
    oc.observe(input);
    oc.request(input);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.map(s => s.url)).toEqual(['accounts/getFailedInvoicePaymentsList', 'accounts/getFailedInvoicePaymentsList']);
    expect(sent[0].body.skipCount).toBe(true);
    expect(sent[1].body.countOnly).toBe(true);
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
    oc.observe({ ...input, sortBy: { sortValue: 'paymentDate', sortDirection: 'DESC' } });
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
    expect(sent[sent.length - 1].signal?.aborted).toBe(true);
    const n = sent.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent.length).toBe(n);
  });

  it('switching tab refreshes the list: the total resets to unknown and a count of the other tab is aborted', async () => {
    const oc = makeCount(() => input);
    oc.observe(input);
    countAnswer = () => new Promise(() => {});          // the successful tab's count is still in flight
    oc.request(input);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent[sent.length - 1].signal?.aborted).toBe(false);
    failedTab = true;
    oc.observe(input, true);                            // what the list page does on `refresh()` (selectTab)
    expect(oc.current).toMatchObject({ status: 'unknown' });
    expect(sent[sent.length - 1].signal?.aborted).toBe(true);
    countAnswer = async () => ({ success: true, data: { count: 7 } });
    oc.request(input);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent[sent.length - 1].url).toBe('accounts/getFailedInvoicePaymentsList');
    expect(oc.current).toMatchObject({ status: 'known', total: 7 });
  });

  it('a failed count shows as failed (Retry), leaves the list untouched, and Retry asks again', async () => {
    const oc = makeCount(() => input);
    oc.observe(input);
    const list = await service.getInvoicePaymentsList(buildPaymentListBody(input, true));
    countAnswer = async () => { throw new Error('HTTP 500'); };
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    oc.request(input);
    await vi.advanceTimersByTimeAsync(0);
    expect(oc.current).toMatchObject({ status: 'failed' });
    expect(list.list).toHaveLength(1);
    countAnswer = async () => ({ success: true, data: { count: 12 } });
    oc.request(input);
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
    const res = await service.getInvoicePaymentsList(buildPaymentListBody(input, false));   // no flag => the API counts
    expect(res.count).toBe(99);
    expect(resolvePage(pageInfoFromResponse(res, 3, 30), 1)).toMatchObject({ totalKnown: true, total: 99 });
  });

  it('without the flag the body is the old one (no skipCount, no countOnly), exactly the legacy payload', () => {
    const body = buildPaymentListBody(input, false);
    expect('skipCount' in body).toBe(false);
    expect('countOnly' in body).toBe(false);
    expect(body).toEqual({
      page: 3, limit: 30, searchTerm: 'acme',
      sortBy: { sortValue: 'paidAmount', sortDirection: 'ASC' },
      filter: { sources: ['POS'], branches: ['b1'], fromDate: '2026-01-01', toDate: '2026-03-31' },
    });
  });

  it('the record rail (payment view) still gets count / pageCount: it sends no skipCount and its call keeps working', async () => {
    const res = await service.getInvoicePaymentsList({ page: 1, limit: 20, searchTerm: '', sortBy: {}, filter: { status: ['SUCCESS'] } });
    expect(sent[0].body.skipCount).toBeUndefined();
    expect(res).toMatchObject({ count: 99, pageCount: 4 });
  });
});
