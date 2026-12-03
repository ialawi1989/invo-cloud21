/**
 * Request bodies and API calls of the lists whose API supports the opt-in count modes (`skipCount` / `countOnly`).
 *
 *  - list:  the endpoint's usual body (page, limit, search, sort, filters, columns), plus `skipCount: true` while the total is
 *           counted on demand: the API then sends `hasNext` and NO `count` / `pageCount`;
 *  - total: the same endpoint with `countOnly: true`, the same search and filters and NO page, limit, sort or columns.
 *
 * Pure functions, so what goes over the wire is unit-tested (see list-count-modes.spec.ts).
 */
import type { ApiService } from '@core/http/services/api.service';

export interface DocListPaging {
  page?: number;
  limit?: number;
  columns?: string[];
}

/** The search + sort body of the lists that have no filters (customers, suppliers). */
export function simpleQuery(params: { searchTerm?: string; sortBy?: { sortValue: string; sortDirection: string } | null }): Record<string, any> {
  return {
    searchTerm: params.searchTerm || '',
    sortBy: params.sortBy ? { sortValue: params.sortBy.sortValue, sortDirection: params.sortBy.sortDirection } : {},
  };
}

/** `query` is the list's search / sort / filter body (what each list's `buildBody` makes). */
export function buildDocListBody(query: Record<string, any>, paging: DocListPaging, deferredCount: boolean): Record<string, any> {
  const body: Record<string, any> = { page: paging.page, limit: paging.limit, ...query };
  if (paging.columns?.length) body['columns'] = paging.columns;
  if (deferredCount) body['skipCount'] = true;
  return body;
}

/** Same search and filters as the list; the API ignores page, limit and sort for `countOnly`, so none are sent. */
export function buildDocCountBody(query: Record<string, any>): Record<string, any> {
  const body: Record<string, any> = { searchTerm: query['searchTerm'] ?? '' };
  if ('filter' in query) body['filter'] = query['filter'];
  return body;
}

/**
 * POSTs a list request and keeps what the API said about paging: `count` / `pageCount` stay undefined when the API skipped
 * them (the total is then unknown), `hasNext` is passed through when it sent one.
 */
export async function postDocList(api: ApiService, url: string, body: any, signal?: AbortSignal): Promise<any> {
  const res = await api.request<any>(api.post(url, body), signal ? { signal } : undefined);
  const d = res?.data;
  if (!d) return { list: [], count: 0, pageCount: 0 };
  return {
    list: d.list, count: d.count, pageCount: d.pageCount, startIndex: d.startIndex, lastIndex: d.lastIndex,
    hasNext: typeof d.hasNext === 'boolean' ? d.hasNext : undefined,
  };
}

/** The total (`countOnly`). Throws when no number comes back, so the list shows "Couldn't count. Retry" rather than 0. */
export async function postDocCount(api: ApiService, url: string, body: any, signal?: AbortSignal): Promise<number> {
  const res = await api.request<any>(api.post(url, { ...body, countOnly: true }), signal ? { signal } : undefined);
  const n = Number(typeof res?.data === 'number' ? res.data : res?.data?.count);
  if (!Number.isFinite(n)) throw new Error('countOnly returned no count');
  return n;
}
