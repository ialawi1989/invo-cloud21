# On-demand list total ("Count" chip / "Show total")

Written from the code as of 2026-11-30 (commits `fdd81909` invoices, `71e2ad9f` bills/estimates/POs/customers/suppliers; products list earlier).

## Why

`COUNT(*)` over a big filtered table is the slow part of a list request. A page load now fetches only the rows and a `hasNext` flag; the grand total is
computed **only when the user clicks** the header **Count** chip or the footer **Show total** link.

## What the user sees

| State | Header chip | Footer |
|---|---|---|
| unknown (default after load) | `Count` button | `Showing 1–15  Show total`, Previous / Next only |
| counting | skeleton | skeleton |
| known | the number | `Showing 1–15 of N`, numbered pages, first/last |
| failed / timeout (30 s) | `Couldn't count. Retry` | same, Retry |

## Backend (InvoCloudBack)

Two **opt-in** flags on the existing list endpoints. Without them a request behaves exactly as before.

| Flag | Effect |
|---|---|
| `skipCount: true` | no `COUNT` query; response has `list`, `hasNext`, `startIndex`, `lastIndex` and **no** `count` / `pageCount` |
| `countOnly: true` | returns just `{ count }` for the same search + filters; page / limit / sort are ignored and not validated |

- **Engine:** `src/utilts/TableDataService.ts`. Request fields `skip_count`, `count_only`, `probe_next`.
  - `probe_next` fetches `page_size + 1` rows, trims the extra one, and reports `has_next`. That is how `hasNext` is known without a total.
  - `count_only` runs the count query only and returns early with no rows.
  - `skip_count` skips the count query (`total_count` is then 0 and must not be used).
- **Envelope:** `src/utilts/listPaging.ts` `buildListEnvelope()`. `count`/`pageCount` are added only when a total was computed.
- **Endpoints wired:** products (`product.repo.ts` ~L1750-2255, plus `productChildrenList.ts`), `getInvoices`, `getBillingList`, `getEstimates`, `getPurchaseList`,
  `getCustomerList`, `getSupplierList`. Each has a `*.countModes.test.ts` (shared `listCountModes.testkit.ts`).
- Other lists (credit notes, expenses, bills of entry, supplier credits, recurring, …) are unchanged.

## Frontend (invo-portal2)

### State machine: `shared/components/list-page/utils/on-demand-count.ts` (`OnDemandCount`)

Framework-free class, one per list. States: `unknown → counting → known | failed`.

- **Signature** = search + filters + type. Page, page size and sort are *not* in it, so changing them keeps a known total and makes no request.
- Signature change → back to `unknown`, and any in-flight count is aborted (`AbortController`); a late answer for an old signature is ignored.
- `request()` (click / Retry): a second click while counting, or when already known, does nothing. One in-flight request per signature.
- `adopt(params, total)`: if an older API ignores `skipCount` and still sends a total, it is used as the known total with no request.
- Failure: HTTP error, non-numeric answer, or 30 s timeout → `failed`. The list itself is never touched.
- `countStickyPerVisit` (default **false**): if on, after the first click every later search/filter change recounts automatically (debounced 300 ms). Off by default because a total must
  reset on filter change and be asked for again on purpose. Override: `localStorage['invo.countStickyPerVisit']`.

### Shared list page: `shared/components/list-page/`

- `<app-list-page [countMode]="'onDemand'" [countSource]="fn">`. Default mode is `auto` (total fetched in parallel with every load).
- `listPageConfig` (`list-page.config.ts`) switches, no code change needed:
  - `localStorage['invo.countMode'] = 'auto' | 'onDemand'` overrides every page;
  - `localStorage['invo.useDeferredCount'] = 'false'` restores the old "total in the normal response".
- `list-page.component.ts` sends `skipCount: true` on the list request, calls `onDemandCount.observe()` after every load, `adopt()` if a total arrives anyway, and wires the chip/footer buttons to `request()`.
- `utils/page-info.ts` is the single place that reads `count` / `pageCount` / `hasNext` from a response. `onDemandChrome()` maps the state to chip/footer rendering. With no total, `hasNext` comes from the API.

### Per-feature wiring

- **Products:** `products-list.component.html` sets `[countSource]="countProducts" countMode="onDemand"`; `countProducts` → `ProductsService.getProductCount(buildCountBody(params), signal)`.
- **Invoices:** `invoice-list-requests.ts` (pure `list` / `count` body builders) + `InvoicesService.getInvoiceCount(signal)`; `getInvoiceList` keeps `count`/`pageCount` **undefined** when skipped (it used to coerce to 0).
- **Bills, estimates, POs:** `features/account/services/doc-list-requests.ts` (`buildDocListBody`, `buildDocCountBody`, `postDocList`, `postDocCount`) and `DocumentListBase` opt-in via `countMode = 'onDemand'` + `countFetch`. The base passes the list's `AbortSignal`.
- **Customers, suppliers:** own list components, same builders.

Count request body: only `searchTerm` (+ `filter`) and `countOnly: true`. No page, limit, sort or columns.
`postDocCount` throws if no number comes back, which gives "Couldn't count. Retry" rather than a false 0.

## Request flow

```
page load      POST list  { page, limit, search, sort, filters, skipCount:true }
               ← { list, hasNext, startIndex, lastIndex }          (one query, LIMIT n+1)
click Count    POST list  { search, filters, countOnly:true }
               ← { count }                                         (one COUNT query)
next page/sort POST list  { ..., skipCount:true }                  (total kept, no count)
search/filter  POST list  { ..., skipCount:true }                  (total reset to unknown, count aborted)
```

## Tests

- Frontend: `on-demand-count.spec.ts` (races, aborts, sticky), `list-page.count-mode.spec.ts`, `invoice-count-modes.spec.ts`, `list-count-modes.spec.ts` (drives the real base against a fake API and asserts the wire, including that auto-mode lists send no flags).
- Backend: `*.countModes.test.ts` per endpoint, `TableDataService.paging.test.ts`.

## Compatibility

New frontend + old API: still works, the API sends a total, the list adopts it (chip shows the number, no click needed).
Old frontend + new API: no flags sent, so the response is as before.

## Adding another list

1. Backend: honour `skipCount` / `countOnly` (use `probe_next` + `buildListEnvelope`); add a `*.countModes.test.ts`.
2. Frontend: build list/count bodies with the pure builders, provide a `countSource(params, signal)` that returns a number, set `countMode="onDemand"`.
