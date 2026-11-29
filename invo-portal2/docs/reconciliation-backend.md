# Bank Reconciliation — How the Backend Works and How the Frontend Uses It

Companion to [`reconciliation-feature.md`](./reconciliation-feature.md) (screens) and [`reconcile-by-file-spec.md`](./reconcile-by-file-spec.md) (file matching).

Source read on 2026-11-29 (static reading, nothing was run):

| Layer | File (in `InvoCloudBack`) |
|---|---|
| Routes | `src/routes/v1/app/accounts.ts` lines 404–414 (`bankOverView` at line 68) |
| Controller | `src/controller/app/Accounts/Reconciliation.controller.ts` |
| Repository (all SQL and rules) | `src/repo/app/accounts/reconciliation.Repo.ts` |
| Models | `src/models/account/Reconciliation.ts` (`Reconciliation`, `ReconciliationTransaction`) |
| Overview | `src/controller/app/Accounts/account.controller.ts` (`bankOverView`) |

Frontend counterpart: `invo-portal2/src/app/features/settings/banking-overview/services/banking-overview.service.ts` (+ `.types.ts`).

---

## 1. Architecture in one picture

```
Angular page ──ApiService──▶ router (accounts.ts) ──▶ ReconciliationController ──▶ ReconciliationRepo ──▶ PostgreSQL
                                   │                          │                          │
                           auth middleware sets         opens/commits the         SQL + business rules,
                       res.locals.company / .user        DB transaction (save)      returns ResponseData
```

- **Auth and tenant:** the controllers read the logged-in `company` and `user` (employee id) from `res.locals`, which an earlier middleware fills (that middleware was not read for this document). Every query filters by `company.id`; the frontend never sends a company id.
- **Response envelope:** every endpoint returns `ResponseData { success, msg, data }`. The frontend reads `res.data`.
- **Errors:** business rules throw `ValidationException` (message is meant for the user); anything else is a plain `Error`. Controllers rethrow; turning them into the HTTP response is left to the app's error handling (not read for this document).
- **Paths:** the misspelled `Reconcilation` in several paths is real and must be kept.

## 2. Data model

### `Reconciliations` (one row per reconciled period of one account)

| Column | Notes |
|---|---|
| `id` | uuid |
| `accountId`, `companyId`, `branchId`, `employeeId` | owner, creator |
| `from`, `to` | period window (dates) |
| `closingBalance` | statement closing balance entered by the user |
| `status` | `'in-progress'` or `'reconciled'` |
| `total` | `Σdebit − Σcredit` of the ticked rows (opening balance excluded) |
| `reconciledAt` | set when the status first becomes `reconciled` |
| `attachment` | jsonb array of media ids (statement files) |
| `createdAt` | |

### How a ledger row is marked reconciled
The ledger is not one table. Each money movement lives in its own table, and each has a nullable **`reconciliationId`** column. A row is *reconciled* when that column is not null.

| UI `reference` text | Table updated |
|---|---|
| Invoice Payment | `InvoicePayments` |
| CreditNote Refund | `CreditNoteRefundLines` |
| Billing Payment | `BillingPayments` |
| Supplier Refund | `SupplierRefundLines` |
| Expense | `Expenses` |
| Journal | `JournalLines` |
| PayOut | `Payouts` |
| Vat Payments | `VatPayments` |
| Bill of Entry | `BillOfEntries` |
| Opening Balance | none (synthetic row, never ticked) |

This is why the frontend must send each row's **`reference`** and **`id`** back unchanged: the server picks the table from `reference` (an unknown value throws `Invalid Transaction Type`).

## 3. The ledger query (`getRecords`)

One SQL statement: a `values` CTE (the parameters) and a `transactions` CTE that is a `UNION ALL` of one `SELECT` per source table above, plus the Opening Balance row. Each branch returns the same columns:

`id, referenceId, reference, Debit, Credit, date, referenceNumber, transactionDetails, reconcile, user`

Filters applied inside every branch:

| Parameter | Meaning |
|---|---|
| `companyId` | from the session |
| `accountId` | the bank/cash account (matched against `paymentMethodAccountId` / `accountId` of each table) |
| `branchId` | optional |
| `fromDate` (inclusive), `toDate` (exclusive) | when both dates are sent, the repo turns the UI's inclusive end date into `toDate + 1 day` |
| `reconcile` | `null` = all, `true` = attached to a period, `false` = open |
| `searchValue` | lower-cased and used as a **regular expression** (`~`) on reference fields |
| `referenceNumbers[]` | exact `lower(trim(referenceNumber))` list (used by file reconciliation) |
| `sortDirection` | whitelisted to `ASC`/`DESC` (`resolveSortDirection`) |
| `limit` / `page` | normalised (`normalizePaging`, max 100000); paging is applied only when `page` is sent |

Notes:
- **Debit / Credit:** from the account's point of view: money in is `Debit`, money out is `Credit`. For invoice payments the amount is `paidAmount − bankCharge` (or `tenderAmount × rate − bankCharge` when a tender amount exists); only `status = 'SUCCESS'` payments are listed.
- **Opening Balance row:** the sum of `OpeningBalance.openingBalance` for the account; positive → `Debit`, negative → `Credit`; its `id` is `null`.
- **Response data:** `{ list, count, pageCount, startIndex, lastIndex }`. `count` comes from `count(id) over()`.
- The whole call runs inside `BEGIN … COMMIT` but only reads.

## 4. Endpoints

All are under `accounts/`. "Front" = who calls it in the Angular app.

### 4.1 `POST bankOverView` — accounts overview
Returns bank/cash accounts with balance, transaction count, last transaction date, last reconciled `to`, open-reconciliation flag. Balance is always "as of now": the repo ignores a `from`/`to` range, so the frontend sends none. *Front:* overview list.

### 4.2 `POST getReconcilationsRecords` — ledger
Body `{ searchTerm, page, limit, filter: { accountId, branchId, fromDate, toDate, reconcile, sortDirection } }` → section 3. *Front:* transactions screen, form "Start", file-reconciliation page.

### 4.3 `POST getReconcilationByTransactionNumber`
Body `{ accountId, branchId?, transactionNumbers[], reconcile? }`. Empty list or missing account → empty page, no SQL. Otherwise the same ledger query with `referenceNumbers`. *Front:* file page, sends the file's reference column in chunks of 1000, merges hits with the date-range rows (de-duplicated by id).

### 4.4 `POST getReconcilationRecordsById`
Body `{ filter: { reconcilationId, reconcile }, page?, limit? }` (note the spelling `reconcilationId`). Returns the rows attached to one period; with `reconcile = true` only ticked rows. *Front:* form for an existing period (`reconciled` periods load ticked rows only).

### 4.5 `POST getReconcilationList`
Body `{ searchTerm, page, limit, branches[], filter: { accountId, status, from, to } }`. Lists periods of the company; a period is returned when its `[from, to]` window overlaps the requested `[from, to]`; ordered by `to` descending. Returns `id, from, to, closingBalance, status, total, reconciledAt, accountName, branchName, employeeName`. *Front:* reconciliations list (and the "latest period" lookup that decides whether Start is allowed).

### 4.6 `GET getReconcilation/:id`
Header of one period (not its rows) with the attachments expanded from `Media`. *Front:* form load.

### 4.7 `POST getReconcilationDate`
Body `{ accountId }`. Returns the suggested `from`: **`max(to) + 1 day`** of the account's periods; if none exists yet, the earliest unreconciled transaction date of the account. Response is `{ data: <date> }` inside the envelope. *Front:* pre-fills the new period's `from`.

### 4.8 `POST getAccountOpeningBalance`
Body `{ accountId, date }`. Returns one row `{ Debit, Credit: 0, transactionDetails: 'Opening Balance', date }`:
1. the **closing balance of the latest earlier period** (`from < date`), as `Debit`; or, if there is no earlier period,
2. the sum of `JournalRecords.amount` before `date`.

*Front:* the pinned Opening Balance row of the form.

### 4.9 `POST saveReconciliation` — create or edit
The controller opens one DB transaction, then calls create when `id` is empty, otherwise edit; commit on success, rollback on any error.

**Create**
1. stamp `companyId` and `employeeId` (from the session);
2. if status is `reconciled`, set `reconciledAt = now`;
3. reject if the account's most recent period (by `to`) is `in-progress` → *"Not Allowed To Create New Reconciliation While Other Reconciliation is 'In Progress'"*;
4. reject if `from` falls inside an existing period of the account → *"Reconciliation Date Already Used"*;
5. reject an empty `transactions` list → *"Please Select Transactions To reconcile"*;
6. compute the opening balance on the server (4.8);
7. `calculateTotal`: `opening + Σdebit(ticked) − Σcredit(ticked)` (each `Math.abs`, rounded to the company's decimals). When `status = 'reconciled'` this **must equal `closingBalance`**, otherwise a plain `Error` ("The Concilied amount is less than closing Balance …");
8. insert the period; then for every row with `reconcile = true` set its `reconciliationId`.

**Edit** (same endpoint, `id` present)
- checks the period overlap again (excluding itself) and the empty-list rule; recomputes opening balance and the total;
- updates **only** `closingBalance, status, attachment, reconciledAt, total` — `from`, `to` and the account cannot change;
- for each sent row that has an `id`: `reconcile = false` → clear its link; `reconcile = true` → set it. Rows not sent are left as they are.

*Front:* "Save and Reconcile Later" (`status: 'in-progress'`), "Reconcile" (`status: 'reconciled'`, after the form's own balance gate).

### 4.10 `PUT undoReconcilation/:id`
Allowed only for the account's **latest** period (another period with a later `to` exists → *"Only Latest Reconciliation Can Be Edited"*). Sets `status = 'in-progress'`. The ticked rows stay attached and `reconciledAt` is not cleared. *Front:* form "Undo Reconciliation" and the list's Undo.

### 4.11 `DELETE deleteReconcilation/:id`
Latest period only (same message). Clears `reconciliationId` on `InvoicePayments, CreditNoteRefundLines, BillingPayments, SupplierRefundLines, Expenses, JournalLines, Payouts`, then deletes the period. No status check: a reconciled period can be deleted. *Front:* list Delete (after a confirm dialog).

## 5. State machine

```
            save(in-progress)               save(reconciled)  [balance must match]
 (none) ───────────────────────▶ in-progress ──────────────────────────────▶ reconciled
                                    ▲   │  save(in-progress) edits rows/closing      │
                                    │   └───────────────┐                             │
                                    └────── undo ───────┴─────────────────────────────┘
 in-progress / reconciled ── delete (latest only) ──▶ (none)  [rows released]
```

Invariants enforced by the server:
- at most one `in-progress` period per account at a time when creating;
- periods of an account do not overlap on `from`;
- only the latest period (by `to`) can be edited, undone or deleted;
- a `reconciled` period always satisfies `opening + Σdebit − Σcredit = closingBalance`.

## 6. How the frontend uses each rule

| Frontend behaviour | Backend rule behind it |
|---|---|
| New period `from` is pre-filled and `to` empty | 4.7 `max(to)+1 day` |
| "Start new" disabled when the latest period is in progress or today is inside it | mirrors create rules 3 and 4 (the server re-checks) |
| Opening-balance row, pinned and always ticked | 4.8; the server recomputes it, the frontend value is only for display |
| Reconcile button needs `difference = 0` and ≥ 1 ticked row | create/edit rules 5 and 7 |
| Edit / Undo / Delete shown only for the latest period | 4.10 / 4.11 (server rejects the others) |
| Form loads the whole period once, filters client-side | 4.2 with `limit = 100000` |
| Ledger date range is inclusive of the end day | server adds one day to `toDate` |
| Rows sent on save keep `id`, `reference`, `reconcile` | table lookup by `reference` (section 2) |
| Toast with `COMMON.SAVE_FAILED` plus the server message | `ValidationException` messages |
| Sort value `'ASC'` / `'DESC'` in upper case | `resolveSortDirection` whitelist |
| Money arrives as strings sometimes | Postgres `numeric`; the service normalises (`num()`) |

## 7. Transactions and concurrency
- `saveReconciliation`, `delete`, `undo`, `getRecords`, `getReconcilationDate`, `getAccountOpeningBalance` each run inside `BEGIN … COMMIT/ROLLBACK`; a failed save leaves no partial state.
- There is no row locking and no version check: two users editing the same period at once, last write wins. The "one in-progress period" check is a read before the insert, not a constraint.

## 8. Things in the backend to be aware of

1. **Edit only releases rows that are sent with `reconcile = false`.** The new frontend sends ticked rows only, so unticking a previously saved row is not persisted (the legacy form sent changed rows). Needs a frontend fix, or the server could release rows not present in the payload.
2. **A draft with nothing ticked is rejected** (*"Please Select Transactions To reconcile"*), although the frontend skips its own gate for "Save and Reconcile Later".
3. **Delete does not clear `VatPayments` and `BillOfEntries`**, which save and unreconcile do handle: those rows would keep a dangling `reconciliationId`.
4. **Undo keeps rows attached and `reconciledAt`** (a TODO in the repo mentions this).
5. **A balance mismatch on `reconciled` is a generic `Error`**, not a `ValidationException`, so the user may see a generic failure instead of a clear message.
6. **`searchValue` is used as a regex** (`~`): a search containing regex characters changes the match or can make the query fail.
7. **List query join bug:** `LEFT JOIN "Employees" ON "Employees".id = "Employees"."branchId"` never matches, so `employeeName` is wrong (see `InvoCloudBack/docs/tickets/reconciliation-employee-join-never-matches.md`).
8. **Overview ignores its date range** (`to` is always now).
9. Reconciliation periods cannot be moved: edit keeps `from`/`to`/account.
10. `getReconcilationRecords` (a second controller method) exists but has no route in `accounts.ts`; the frontend does not call it.

## 9. Where the frontend does the same checks (so they stay in sync)

| Rule | Frontend location |
|---|---|
| Header valid (`from`, `to ≥ from`, closing > 0) | `reconciliation-form.component.ts` `headerValid` |
| Balance gate | `difference`, `canSave` in the same file |
| Start allowed | `reconciliations.component.ts` `initiateDisabled` |
| Latest-only row actions | `reconciliations.component.ts` row menu |
| Payload shape | `SaveReconciliationPayload` in `banking-overview.types.ts` and `doSave()` in the form |

When a rule changes on the server, change both columns of this table.
