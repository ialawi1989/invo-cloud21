/**
 * Request bodies of the Invoices list, as pure functions (so what goes over the wire is unit-tested).
 *
 *  - list:  `accounts/getInvoices` with page, limit, search, sort and filters, plus `skipCount: true` while the total is
 *           counted on demand (the API then sends `hasNext` and no `count` / `pageCount`);
 *  - total: the same endpoint with `countOnly: true`, the same search and filters and NO page, limit or sortBy.
 */

export interface InvoiceListInput {
  page?: number;
  limit?: number;
  searchTerm?: string;
  sortBy?: { sortValue: string; sortDirection: string } | null;
  filter?: Record<string, any>;
  columns?: string[];
}

const ymd = (v: any): string | null => {
  if (!v) return null;
  if (typeof v === 'string') return v.slice(0, 10);
  const d = v as Date;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const arr = (v: any): any[] => (v == null || v === '' ? [] : Array.isArray(v) ? v : [v]);

/** Legacy `getInvoices` search / sort / filter payload (shared by the list, the board and the calendar). */
export function invoiceQueryBody(params: Pick<InvoiceListInput, 'searchTerm' | 'sortBy' | 'filter'>): any {
  const f = params.filter ?? {};
  return {
    searchTerm: params.searchTerm || '',
    sortBy: params.sortBy ? { sortValue: params.sortBy.sortValue, sortDirection: params.sortBy.sortDirection } : {},
    filter: {
      sources: arr(f['sources']),
      status: arr(f['status']),
      branches: arr(f['branches']),
      fromDate: ymd(f['fromDate']),
      toDate: ymd(f['toDate']),
      salesEmployeeId: f['salesEmployeeId'] || null,
      productId: f['productId'] || null,
    },
  };
}

export function buildInvoiceListBody(input: InvoiceListInput, deferredCount: boolean): Record<string, any> {
  const body: Record<string, any> = { page: input.page, limit: input.limit, ...invoiceQueryBody(input) };
  if (input.columns?.length) body['columns'] = input.columns;
  if (deferredCount) body['skipCount'] = true;
  return body;
}

/** Same search and filters as the list; the API ignores page, limit and sort for `countOnly`, so none are sent. */
export function buildInvoiceCountBody(input: InvoiceListInput): Record<string, any> {
  const { searchTerm, filter } = invoiceQueryBody(input);
  return { searchTerm, filter };
}
