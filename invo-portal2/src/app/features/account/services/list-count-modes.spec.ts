import { Injector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { TranslateService } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiService } from '@core/http/services/api.service';
import { LanguageService } from '@core/i18n/language.service';
import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { OnDemandCount } from '@shared/components/list-page/utils/on-demand-count';
import { pageInfoFromResponse, resolvePage } from '@shared/components/list-page/utils/page-info';

import { DocumentListBase } from './document-list-base';
import { TransactionLockService } from './transaction-lock.service';
import { buildDocCountBody, buildDocListBody, simpleQuery } from './doc-list-requests';
import { BillsService } from '../bills/services/bills.service';
import { EstimatesService } from '../estimates/services/estimates.service';
import { PurchaseOrdersService } from '../purchase-orders/services/purchase-orders.service';
import { CustomersService } from '../customers/services/customers.service';
import { SuppliersService } from '../suppliers/services/suppliers.service';

/**
 * The lists whose API supports skipCount / countOnly (bills, estimates, purchase orders, customers, suppliers), driven through
 * the real shared base / services / on-demand state machine against a fake API, asserting on what goes over the wire.
 */
type Sent = { url: string; body: any; signal?: AbortSignal };

describe('count on demand: lists built on DocumentListBase', () => {
  let sent: Sent[];
  let apiHandler: (r: Sent) => Promise<any>;
  const params: any = {
    page: 3, limit: 30, searchTerm: 'acme', columns: ['id', 'total'],
    sortBy: { sortValue: 'total', sortDirection: 'ASC' },
    filter: { status: ['Paid'], branches: ['b1'], fromDate: '2026-01-01T00:00:00', toDate: '2026-03-31', sources: ['POS'] },
  };

  const fakeApi = {
    post: (url: string, body: any) => ({ url, body }),
    request: async (r: any, opts?: { signal?: AbortSignal }) => {
      const s: Sent = { url: r.url, body: r.body, signal: opts?.signal };
      sent.push(s);
      return apiHandler(s);
    },
  };

  beforeEach(() => {
    sent = [];
    apiHandler = async (s) => ({ success: true, data: s.body?.countOnly ? { count: 321 } : s.body?.skipCount ? { list: [{ id: 1 }], hasNext: true } : { list: [{ id: 1 }], count: 99, pageCount: 4 } });
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: fakeApi },
        { provide: TranslateService, useValue: {} },
        { provide: HttpClient, useValue: {} },
        { provide: Router, useValue: {} },
        { provide: LanguageService, useValue: { instant: (k: string) => k, loadFeature: async () => {} } },
        { provide: ModalService, useValue: {} },
        { provide: ToastService, useValue: {} },
        { provide: TransactionLockService, useValue: { transactionsDate: async () => null } },
        { provide: PrivilegeService, useValue: {} },
        BillsService, EstimatesService, PurchaseOrdersService, CustomersService, SuppliersService,
      ],
    });
  });
  afterEach(() => vi.useRealTimers());

  // A list opting in (as bills / estimates / purchase orders do) and one that does not (every other document list).
  const make = (onDemand: boolean) => {
    const inj = TestBed.inject(Injector);
    const url = 'accounts/getBillingList';
    return runInInjectionContext(inj, () => {
      class TestList extends DocumentListBase {
        readonly meta = { features: [], logsSource: 'X', sheet: 'X', filePrefix: 'x', dateKeys: [], hasStatus: true, listTitleKey: 'k', dashboardCrumbKey: 'k' } as any;
        override readonly countMode: 'auto' | 'onDemand' = onDemand ? 'onDemand' : 'auto';
        protected fetch = async (body: any, signal?: AbortSignal) => {
          const res: any = await fakeApi.request(fakeApi.post(url, body), { signal });
          const d = res.data; return { list: d.list, count: d.count, pageCount: d.pageCount, hasNext: d.hasNext };
        };
        protected override countFetch = onDemand ? async (body: any, signal?: AbortSignal) => {
          const res: any = await fakeApi.request(fakeApi.post(url, { ...body, countOnly: true }), { signal }); return res.data.count;
        } : undefined;
      }
      return new TestList();
    });
  };

  it('onDemand: the load sends skipCount and NO countOnly; count / pageCount stay undefined (unknown), hasNext is passed on', async () => {
    const list = make(true);
    const res: any = await list.load(params);
    expect(sent).toHaveLength(1);
    expect(sent[0].body.skipCount).toBe(true);
    expect(sent[0].body.countOnly).toBeUndefined();
    expect(res.count).toBeUndefined();
    expect(res.pageCount).toBeUndefined();
    expect(res.hasNext).toBe(true);
    expect(resolvePage(pageInfoFromResponse(res, 3, 30), 1)).toMatchObject({ totalKnown: false, hasNext: true });
  });

  it('onDemand: the click sends ONE countOnly with the same search and filters and no page, limit, sort or columns', async () => {
    const list = make(true);
    const sigOf = (p: any) => JSON.stringify([p.searchTerm || '', p.filter ?? {}]);
    const oc = new OnDemandCount<any>({ fetch: (p, signal) => list.countSource(p, signal), signature: sigOf, currentSignature: () => sigOf(params), onChange: () => {}, sticky: () => false });
    await list.load(params);
    oc.observe(params);
    expect(sent).toHaveLength(1);
    oc.request(params); oc.request(params);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(2);
    const count = sent[1].body;
    expect(count.countOnly).toBe(true);
    expect(count.searchTerm).toBe('acme');
    expect(count.filter).toEqual(sent[0].body.filter);
    for (const k of ['page', 'limit', 'sortBy', 'columns', 'skipCount']) expect(k in count).toBe(false);
    expect(oc.current).toMatchObject({ status: 'known', total: 321 });
    // page / page size / sort: nothing is requested, the total stays
    const n = sent.length;
    oc.observe({ ...params, page: 4 }); oc.observe({ ...params, limit: 100 }); oc.observe({ ...params, sortBy: { sortValue: 'x', sortDirection: 'DESC' } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent.length).toBe(n);
    expect(oc.current).toMatchObject({ status: 'known', total: 321 });
  });

  it('onDemand: a filter change resets to unknown, aborts a count in flight and requests nothing by itself', async () => {
    const list = make(true);
    let now = params;
    const sigOf = (p: any) => JSON.stringify([p.searchTerm || '', p.filter ?? {}]);
    apiHandler = () => new Promise(() => {});                 // the count never answers
    const oc = new OnDemandCount<any>({ fetch: (p, signal) => list.countSource(p, signal), signature: sigOf, currentSignature: () => sigOf(now), onChange: () => {}, sticky: () => false });
    oc.observe(params); oc.request(params);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent[sent.length - 1].signal?.aborted).toBe(false);
    now = { ...params, searchTerm: 'zeta' }; oc.observe(now);
    expect(oc.current.status).toBe('unknown');
    expect(sent[sent.length - 1].signal?.aborted).toBe(true);
    const n = sent.length; await vi.advanceTimersByTimeAsync(5000);
    expect(sent.length).toBe(n);
  });

  it('onDemand: a failed count shows as failed (Retry) with the list untouched; an answer with no number is a failure, not 0', async () => {
    const list = make(true);
    const sigOf = (p: any) => JSON.stringify([p.searchTerm || '', p.filter ?? {}]);
    const oc = new OnDemandCount<any>({ fetch: (p, signal) => list.countSource(p, signal), signature: sigOf, currentSignature: () => sigOf(params), onChange: () => {}, sticky: () => false });
    const res: any = await list.load(params);
    oc.observe(params);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    apiHandler = async () => { throw new Error('HTTP 500'); };
    oc.request(params); await vi.advanceTimersByTimeAsync(0);
    expect(oc.current.status).toBe('failed');
    expect(res.list).toHaveLength(1);
    apiHandler = async () => ({ success: true, data: { count: 12 } });
    oc.request(params); await vi.advanceTimersByTimeAsync(0);
    expect(oc.current).toMatchObject({ status: 'known', total: 12 });
  });

  it('an API that ignores skipCount and still sends a total: it is used as known', async () => {
    const list = make(true);
    apiHandler = async () => ({ success: true, data: { list: [{ id: 1 }], count: 99, pageCount: 4 } });
    const res: any = await list.load(params);
    expect(resolvePage(pageInfoFromResponse(res, 3, 30), 1)).toMatchObject({ totalKnown: true, total: 99 });
  });

  it("every OTHER document list (auto mode) is unchanged: no skipCount, no countOnly, count / pageCount default to 0", async () => {
    const list = make(false);
    apiHandler = async () => ({ success: true, data: { list: [{ id: 1 }] } });
    const res: any = await list.load(params);
    expect(sent).toHaveLength(1);
    expect('skipCount' in sent[0].body).toBe(false);
    expect('countOnly' in sent[0].body).toBe(false);
    expect(res).toEqual({ list: [{ id: 1 }], count: 0, pageCount: 0 });
  });
});

describe('count on demand: the five services on the wire', () => {
  let sent: Sent[];
  beforeEach(() => {
    sent = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: { post: (url: string, body: any) => ({ url, body }), request: async (r: any, o?: any) => { sent.push({ url: r.url, body: r.body, signal: o?.signal }); return { success: true, data: r.body?.countOnly ? { count: 55 } : r.body?.skipCount ? { list: [1], hasNext: false } : { list: [1], count: 7, pageCount: 1 } }; } } },
        { provide: TranslateService, useValue: {} }, { provide: HttpClient, useValue: {} },
        BillsService, EstimatesService, PurchaseOrdersService, CustomersService, SuppliersService,
      ],
    });
  });

  const cases: Array<[string, () => { list: (b: any, s?: AbortSignal) => Promise<any>; count: (b: any, s?: AbortSignal) => Promise<number> }, string, boolean]> = [
    ['bills', () => { const s = TestBed.inject(BillsService); return { list: (b, sg) => s.getBillingList(b, sg), count: (b, sg) => s.getBillingCount(b, sg) }; }, 'accounts/getBillingList', true],
    ['estimates', () => { const s = TestBed.inject(EstimatesService); return { list: (b, sg) => s.getEstimateList(b, sg), count: (b, sg) => s.getEstimateCount(b, sg) }; }, 'accounts/getEstimates/', true],
    ['purchase orders', () => { const s = TestBed.inject(PurchaseOrdersService); return { list: (b, sg) => s.getPurchaseList(b, sg), count: (b, sg) => s.getPurchaseCount(b, sg) }; }, 'accounts/getPurchaseList/', true],
    ['customers', () => { const s = TestBed.inject(CustomersService); return { list: (b, sg) => s.getCustomerList(b, sg), count: (b, sg) => s.getCustomerCount(b, sg) }; }, 'accounts/getCustomerList', false],
    ['suppliers', () => { const s = TestBed.inject(SuppliersService); return { list: (b, sg) => s.getSuppliersList(b, sg), count: (b, sg) => s.getSuppliersCount(b, sg) }; }, 'accounts/getSupplierList', false],
  ];

  it.each(cases)('%s: list with skipCount, count with countOnly, to the same endpoint, the signal is passed on', async (_n, make, url, _paged) => {
    const api = make();
    const ac = new AbortController();
    const body = buildDocListBody(simpleQuery({ searchTerm: 'x' }), { page: 2, limit: 15 }, true);
    const res = await api.list(body, ac.signal);
    expect(sent[0]).toMatchObject({ url, signal: ac.signal });
    expect(sent[0].body.skipCount).toBe(true);
    const list = (res as any).list ?? res.list;
    expect(list).toBeTruthy();
    expect(await api.count(buildDocCountBody(simpleQuery({ searchTerm: 'x' })), ac.signal)).toBe(55);
    expect(sent[1].url).toBe(url);
    expect(sent[1].body).toEqual({ searchTerm: 'x', countOnly: true });
  });

  it.each(cases)('%s: a countOnly answer with no number is a failure', async (_n, make) => {
    TestBed.inject(ApiService as any);
    const api = make();
    (TestBed.inject(ApiService) as any).request = async () => ({ success: true, data: {} });
    await expect(api.count({ searchTerm: '' })).rejects.toThrow();
  });
});

describe('request builders', () => {
  it('count body carries the search and filter only', () => {
    expect(buildDocCountBody({ searchTerm: 'a', sortBy: { sortValue: 'x' }, filter: { status: ['Paid'] }, page: 3 })).toEqual({ searchTerm: 'a', filter: { status: ['Paid'] } });
    expect(buildDocCountBody({ searchTerm: 'a', sortBy: {} })).toEqual({ searchTerm: 'a' });
  });
  it('list body: skipCount only when asked, columns only when given', () => {
    expect(buildDocListBody({ searchTerm: '' }, { page: 1, limit: 15 }, false)).toEqual({ page: 1, limit: 15, searchTerm: '' });
    expect(buildDocListBody({ searchTerm: '' }, { page: 1, limit: 15, columns: ['id'] }, true)).toEqual({ page: 1, limit: 15, searchTerm: '', columns: ['id'], skipCount: true });
  });
});
