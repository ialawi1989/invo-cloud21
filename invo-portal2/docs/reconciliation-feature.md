# Bank Reconciliation (Banking Overview) — Feature Documentation

Code: `src/app/features/settings/banking-overview/` · URL prefix: `/account/banking-overview` (registered in `app.routes.ts`).
Detail for the file-matching tool: [`reconcile-by-file-spec.md`](./reconcile-by-file-spec.md).

---

## 1. What the feature does

Lets an accountant check that a bank / cash account's ledger agrees with the bank's statement, and close a period once it does.

Two ways to reconcile a period:

| Way | Where | Persists? |
|---|---|---|
| **Manual** — tick ledger rows until the sheet balances to the statement's closing balance | Reconciliation form | yes (draft or closed) |
| **By file** — upload the statement (CSV / Excel / **MT940**); matches are ticked for you (form) or just listed (page) | modal inside the form, and a standalone page | form: only when the form is saved; page: never |

## 2. Screens and routes

All routes use one privilege: `bankingOverview.actions.view.access` (`privilegeGuard`). There is no separate privilege for file reconciliation (it is compare-only on its own page).

| # | Route | Component | Purpose |
|---|---|---|---|
| 1 | `/account/banking-overview` | `overview` | Bank & cash accounts with balances and reconciliation status |
| 2 | `…/transactions/:accountId` | `transactions` | Per-account ledger |
| 3 | `…/reconciliations/:accountId` | `reconciliations` | Reconciliation periods of one account |
| 4 | `…/reconciliations/:accountId/form/:id` (`id` = `0` for new) | `reconciliation-form` | Create / edit / view a period. Guarded by `unsavedChangesGuard` |
| 5 | `…/file-reconciliation/:accountId` | `file-reconciliation` | Statement-vs-ledger comparison page (read-only) |

Shared pieces: `components/account-header` (account title strip), `components/file-reconcile-modal` (file matching inside the form), `services/banking-overview.service.ts` and `.types.ts`.

### 2.1 Accounts overview
- List of accounts: name, type, transaction count, last transaction date, last reconciled-to date, reconciliation status, balance.
- Filters: account type; status (`in-progress` / never reconciled).
- Row menu: **View transactions**, **Reconciliations**, **Reconcile by file**.
- Balance is "as of today": the backend ignores any date range for this call.

### 2.2 Transactions ledger
- Server-side paging, search, sort `ASC`/`DESC`.
- Filters: date range, reconcile status (all / reconciled / unreconciled), branch.
- Columns include reference type, reference number, details, date, Debit, Credit, reconcile status; the reference links to its source document when `referenceId` + `reference` exist.
- Button **Reconcile** → screen 3.
- Reference types: Invoice Payment, CreditNote Refund, Billing Payment, Supplier Refund, Expense, Journal, PayOut, Vat Payments, Bill of Entry, Opening Balance.

### 2.3 Reconciliations list
- Columns: reconciled date, period (from → to), closing balance, status (`in-progress` shown as *Unreconciled*, `reconciled`).
- Filters: status, date range, branch. Paging, search and URL state follow the shared list-page pattern.
- **Start new reconciliation** is disabled when: not on page 1; the latest period is still `in-progress`; or today falls inside the latest period's from/to.
- Row menu (server rule: **only the latest reconciliation can be edited, undone or deleted**):
  - not reconciled → **Edit**
  - reconciled → **Undo**
  - **Delete** (confirm dialog)
- Undo / Delete ask for confirmation, then refresh the list.

### 2.4 Reconciliation form
Three stages: **new** → **in-progress** (editable sheet) → **reconciled** (read-only).

**Header (new period):** `from` date is suggested by the server (the day after the previous period); the user enters `to` and the statement's **closing balance** (must be > 0; `to ≥ from`).

**Start Reconciliation** loads the account's *unreconciled* transactions for the range in one call (limit 100000, ascending) and drops zero-amount rows and stray "Opening Balance" rows. From here everything (filter, search, paging of 15) is client-side.

**Sheet:**
- A pinned **Opening Balance** pseudo-row (always ticked, not togglable, not counted in "selected").
- Each ledger row has a tick (`reconcile`); select-all is available; filter chips all / reconciled / unreconciled / debit / credit; search.
- Totals: `totalDebit` = opening debit + ticked debits; `totalCredit` = opening credit + ticked credits.

**Formulas**
```
clearedAmount = totalDebit − totalCredit
difference    = closingBalance − clearedAmount
```

**Actions**

| Button | Enabled when | Effect |
|---|---|---|
| Save and Reconcile Later | status in-progress | saves ticked rows with `status: 'in-progress'`; skips the balance gate |
| **Reconcile** | header valid **and** `difference = 0` **and** at least 1 ticked row | confirm dialog → saves with `status: 'reconciled'` |
| Reconcile by file | status in-progress and rows loaded | opens the modal (see `reconcile-by-file-spec.md`); ticks the matched rows |
| Undo Reconciliation | status reconciled | confirm → calls undo → reloads as in-progress |
| Attachments | any | attach statement files via the media picker |

Saving shows a success toast and returns to the list; failures show `COMMON.SAVE_FAILED` (with the server message when present). Leaving with unsaved changes asks for confirmation.

### 2.5 File reconciliation page
Upload a statement, map columns (or auto-mapped for MT940), pick the ledger date range (default last 90 days), choose the method and tolerance / date window, **Run**. Results tabs: **Matched / Bank / Invo Books**. Nothing is saved.

## 3. Debit / Credit convention

- **Ledger (Invo Books):** `Debit` = money into the bank account, `Credit` = money out.
- **Bank statement files:** `Credit` = money in (deposit, interest, incoming transfer); `Debit` = money out (withdrawal, cheque, charge).
- A statement Credit therefore corresponds to a ledger Debit; the file-matching modal compares the amounts with that sign flip.

## 4. Data model (frontend types, verified against the backend)

`ReconciliationTransaction`: `id, referenceId?, reference, referenceNumber?, transactionDetails?, date, Debit, Credit, reconcile, reconciliationId?, user?` plus UI-only `isChanged`.

`SaveReconciliationPayload`: `id` (`''` for new), `accountId`, `from`, `to`, `closingBalance`, `status` (`in-progress` | `reconciled`), `attachment[]`, `transactions[]` (only the ticked rows).

Money fields from Postgres numerics may arrive as strings; the service normalises them with `num()` / `str()`.

## 5. API (all `accounts/…`; the misspelling `Reconcilation` is the real path)

| Call | Used for |
|---|---|
| `POST bankOverView` | accounts overview |
| `POST getReconcilationsRecords` | ledger (transactions screen, form start, file page) |
| `POST getReconcilationByTransactionNumber` | file page: ledger rows whose reference number is in the file |
| `POST getReconcilationRecordsById` | form: rows of an existing period |
| `POST getReconcilationList` | periods list |
| `GET getReconcilation/:id` | period header |
| `POST saveReconciliation` | create / update (draft or closed) |
| `POST getReconcilationDate` | suggested `from` date |
| `POST getAccountOpeningBalance` | opening-balance row |
| `PUT undoReconcilation/:id` | undo |
| `DELETE deleteReconcilation/:id` | delete |
| `GET getAccountName/:accountId` | headers / breadcrumbs |

Backend source: `InvoCloudBack/src/routes/v1/app/accounts.ts`, `controller/app/Accounts/Reconciliation.controller.ts`, `repo/app/accounts/reconciliation.Repo.ts`.

## 5a. Backend behaviour and how the frontend relies on it

Read from `InvoCloudBack` (`controller/app/Accounts/Reconciliation.controller.ts`, `repo/app/accounts/reconciliation.Repo.ts`, `models/account/Reconciliation.ts`) on 2026-11-29. Statements below are what the code does, not what was observed at runtime.

### Data model on the server
- Table `Reconciliations`: `from, to, closingBalance, companyId, branchId, accountId, employeeId, status, createdAt, attachment (jsonb), reconciledAt, total`.
- A ledger row is "reconciled" when its source table has a non-null `reconciliationId`. Supported source tables (set and unset): `InvoicePayments, CreditNoteRefundLines, BillingPayments, SupplierRefundLines, Expenses, JournalLines, Payouts, VatPayments, BillOfEntries`. The ledger query itself is a large `UNION` over these tables plus the opening balance; the row's `reference` text (e.g. `'Invoice Payment'`) is what maps it back to the table on save, so the frontend must send `reference` and `id` unchanged.

### Endpoint rules

| Endpoint | What the server does | What the frontend depends on |
|---|---|---|
| `saveReconciliation` (create when `id` empty, else edit) | one DB transaction (`BEGIN`/`COMMIT`, rollback on error) | a failure leaves nothing half-saved |
| – create | rejects if the account's latest period (by `to`) is `in-progress`; rejects if `from` falls inside an existing period of the account; rejects an empty `transactions` list; recomputes the opening balance itself; inserts the period; sets `reconciliationId` on every row sent with `reconcile = true`; stamps `reconciledAt` when status is `reconciled` | form sends only ticked rows with `from`, `to`, `closingBalance`, `status`, `attachment` |
| – edit | updates only `closingBalance, status, attachment, reconciledAt, total` (**`from`/`to`/account cannot change**); for each sent row with an id: `reconcile = false` clears its link, `reconcile = true` sets it; empty `transactions` list is rejected | see finding 1 |
| – balance check | when `status = 'reconciled'`: `openingBalance + Σdebit(ticked) − Σcredit(ticked)` (rounded to the company's decimals) must equal `closingBalance`, otherwise a plain `Error` is thrown | matches the form's `difference = 0` gate; the server is the final authority |
| `getReconcilationDate` | `max(to) + 1 day` of the account; if there is no period yet, the earliest unreconciled transaction date | pre-fills the new period's `from` |
| `getAccountOpeningBalance` | closing balance of the latest earlier period (returned as `Debit`); if none, the sum of `JournalRecords.amount` before the date | the pinned Opening Balance row |
| `getReconcilationsRecords` | the ledger for an account / date range / reconcile flag / search, optional exact `referenceNumbers[]`; `ASC`/`DESC` whitelisted (`resolveSortDirection`), paging normalised (`normalizePaging`, max 100000) | transactions screen, form start, file page |
| `getReconcilationByTransactionNumber` | same query restricted to `lower(trim(referenceNumber))` in the given list; empty list returns an empty page without querying | file page reference lookup (sent in chunks of 1000) |
| `getReconcilationRecordsById` | the rows attached to one period (`reconcile` flag filters to ticked rows) | form for an existing period |
| `getReconcilationList` | periods of a company, optional account / status / branches / search / period overlap; ordered by `to` desc | reconciliations list |
| `undoReconcilation/:id` | allowed only for the account's **latest** period (else `"Only Latest Reconciliation Can Be Edited"`); sets `status = 'in-progress'`; **rows stay attached**; `reconciledAt` is not cleared | form and list reload the period as editable |
| `deleteReconcilation/:id` | latest period only; clears `reconciliationId` on 7 source tables, then deletes the period; no status check (a reconciled period can be deleted) | list Delete |

Error style: business rules throw `ValidationException` (shown to the user); other failures are generic errors. The frontend shows `COMMON.SAVE_FAILED` plus the server message when present.

### Frontend ↔ backend contract in practice
- Dates are sent as `yyyy-MM-dd`; the server adds one day to `toDate` for the ledger range so the end day is inclusive.
- Amounts: `Debit` = money in, `Credit` = money out; the server uses `Math.abs` and rounds with the company decimals, the frontend normalises numeric strings.
- The frontend duplicates the server rules for UX (disabled buttons, balance gate) but the server re-checks them; nothing in the file-matching tool calls the server to write.

## 6. File-based reconciliation (summary)

- Accepts CSV / TSV / TXT / Excel / **MT940** (`.sta`, `.mt940`, `.940`, or a `.txt` starting `:20:`).
- Matches by **reference** and/or **amount + date** (± days window, amount tolerance); first unused ledger row wins; nearest date and smallest amount difference break ties.
- MT940 columns are fixed (`Transaction Date, Value Date, Description, Debit, Credit, Reference, Payment_Method, Counterparty_IBAN, Direction, Currency, Bank_Account`) and the mapping is locked; balance / gap / skipped-line warnings never block.
- Full rules: [`reconcile-by-file-spec.md`](./reconcile-by-file-spec.md).

## 7. i18n

`i18n/en.json` and `i18n/ar.json` (loaded with `withTranslations('settings/banking-overview')`). Main groups under `BANKING_OVERVIEW`: `LIST`, `TRANSACTIONS`, `RECONCILIATIONS`, `FORM`, `FILTERS`, `STATUS`, `FILE_RECONCILIATION`. English and Arabic must keep identical keys.

## 8. Tests

`ng test --watch=false --include='**/banking-overview/**/*.spec.ts'`

| Spec | Covers |
|---|---|
| `file-reconciliation-engine.spec.ts` | matching engine, date window |
| `file-reconcile-modal.component.spec.ts` | column detection, signed matching, apply |
| `file-reconciliation-mt940.spec.ts` | MT940 parsing, validations, end-to-end sample |

No automated tests exist for the overview, transactions, list or form screens.

## 9. Known limits and open points

1. **Account IBAN check** — the MT940 parser can warn when `:25:` differs from the account, but the app has no account IBAN to pass in, so the warning never shows.
2. **MT940 `:86:` layout** — verified only against a sample generated from the CSV, not a real BBK file.
3. **Page vs modal direction** — the file page compares amounts without direction (unsigned); the modal is signed.
4. **Overview date range** — accepted by the UI but ignored by the backend (`to` = now).
5. Only the **latest** period can be edited, undone or deleted (backend rule); the list hides nothing, the server rejects the others.
6. File reconciliation has no dedicated privilege.
7. Statement amounts and the ledger use plain numbers, so currency conversion is not handled; the feature assumes the statement is in the account's currency (BHD in the tests).
8. **Finding 1 (suspected regression) — unticking an already-saved row is not saved.** The server only releases a row when it is sent with `reconcile = false` on edit. The new form sends `transactions.filter(t => t.reconcile)` (ticked rows only), so a row that was ticked and saved earlier and is then unticked stays reconciled on the server. The legacy form sent the changed rows (`isChanged`). Not reproduced; confirm, then send changed rows including unticked ones.
9. **Finding 2 — "Save and Reconcile Later" with nothing ticked fails.** The server rejects an empty `transactions` list even for a draft (`"Please Select Transactions To reconcile"`), although the frontend skips its own gate for drafts.
10. **Finding 3 — delete leaves links on two source tables.** `deleteReconcilation` clears `reconciliationId` on 7 tables but not `VatPayments` or `BillOfEntries`, which save/unreconcile do handle. Rows of those types would keep a dangling reference after a delete.
11. **Finding 4 — undo keeps the rows attached and `reconciledAt`.** Intended by the current code (a TODO in the repo says "when undo remove…"); the period is simply reopened.
12. **Finding 5 — balance mismatch is a generic error.** For `status = 'reconciled'` a mismatch throws a plain `Error` (message "The Concilied amount is less than closing Balance …"), not a `ValidationException`, so the user may see a generic failure.
13. The list query's join `LEFT JOIN "Employees" ON "Employees".id = "Employees"."branchId"` never matches (see `InvoCloudBack/docs/tickets/reconciliation-employee-join-never-matches.md`).
14. Edit cannot change the period dates or account; to change them the period has to be deleted and recreated.
