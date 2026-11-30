/**
 * Request bodies of the customer Payments list, as pure functions (so what goes over the wire is unit-tested).
 *
 *  - list:  `accounts/getInvoicePaymentsList` (or `getFailedInvoicePaymentsList` on the Failed tab) with page, limit, search,
 *           sort and filters, plus `skipCount: true` while the total is counted on demand (the API then sends `hasNext` and no
 *           `count` / `pageCount`);
 *  - total: the same endpoint with `countOnly: true`, the same search and filters and NO page, limit or sortBy.
 */

export interface PaymentListInput {
  page?: number;
  limit?: number;
  searchTerm?: string;
  sortBy?: { sortValue: string; sortDirection: string } | null;
  filter?: Record<string, any>;
}

const ymd = (v: any): string | null => {
  if (!v) return null;
  if (typeof v === 'string') return v.slice(0, 10);
  const d = v as Date;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const arr = (v: any): any[] => (v == null || v === '' ? [] : Array.isArray(v) ? v : [v]);

/** Search / sort / filter payload shared by the list and its total. */
export function paymentQueryBody(params: Pick<PaymentListInput, 'searchTerm' | 'sortBy' | 'filter'>): any {
  const f = params.filter ?? {};
  return {
    searchTerm: params.searchTerm || '',
    sortBy: params.sortBy ? { sortValue: params.sortBy.sortValue, sortDirection: params.sortBy.sortDirection } : {},
    filter: { sources: arr(f['sources']), branches: arr(f['branches']), fromDate: ymd(f['fromDate']), toDate: ymd(f['toDate']) },
  };
}

export function buildPaymentListBody(input: PaymentListInput, deferredCount: boolean): Record<string, any> {
  const body: Record<string, any> = { page: input.page, limit: input.limit, ...paymentQueryBody(input) };
  if (deferredCount) body['skipCount'] = true;
  return body;
}

/** Same search and filters as the list; the API ignores page, limit and sort for `countOnly`, so none are sent. */
export function buildPaymentCountBody(input: PaymentListInput): Record<string, any> {
  const { searchTerm, filter } = paymentQueryBody(input);
  return { searchTerm, filter };
}
