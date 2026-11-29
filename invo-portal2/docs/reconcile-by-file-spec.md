# Reconcile by File — Feature Specification

Status: sections 1–9 document the behaviour; **MT940 support (section 10) is implemented** in `file-reconciliation-mt940.ts` and wired into the modal and the page. Result tabs/tiles are titled **Matched / Bank / Invo Books** (in that order). Account-IBAN check is parser-ready but not wired (the app has no account IBAN to compare).
Code: `src/app/features/settings/banking-overview/`

## Task for the implementing agent

**Goal:** make "Reconcile by file" accept MT940 bank statements (`.sta`, `.mt940`, `.940`, or `.txt` starting with `:20:`) in addition to the formats it reads today.

**Read first:** sections 1–9 (current behaviour, which must not change), then section 10 (the MT940 requirements).

**Where to change**
- `pages/file-reconciliation/file-reconciliation-csv.ts` — add `parseMt940(text): ParsedCsv`, detect MT940 in `parseReconciliationFile()`, and add the extensions to `RECONCILIATION_FILE_ACCEPT`. This is the only file that has to change for parsing.
- `components/file-reconcile-modal/` and `pages/file-reconciliation/` — pre-fill the column mapping from the MT940 output headers, show the section 10.5 warnings, and add i18n keys to `i18n/en.json` and `i18n/ar.json`.
- Do **not** change `file-reconciliation-engine.ts`: the parser's output is the same `{ headers, rows }` shape as a CSV.

**Constraints**
- Parsing stays in the browser; no new backend call.
- Debit/Credit follow the bank convention in section 5 (statement Credit = money in).
- Amounts use 3 decimals (BHD), dates are `YYYY-MM-DD`, and empty amounts are blank, not `0`.
- No "Total" row in the output.
- Add unit tests for the cases in 10.7; do not run `ng build`. Type-check with `npx ngc -p tsconfig.app.json --noEmit`.
- No real MT940 sample was available when this spec was written. Treat 10.3 as the SWIFT-standard mapping and confirm it against the real BBK file before finishing.

---

## 1. Purpose

Let a user compare a bank (or payment-gateway) statement file against the account's own ledger and find:

| Result | Meaning |
|---|---|
| **Matched** | statement line and ledger entry agree |
| **Not in books** | on the statement, no ledger entry (bank charges, interest, missed receipts) |
| **Outstanding** | in the ledger, not on the statement (uncleared cheques, deposits in transit) |

Matching is done in the browser. The file is never uploaded or stored.

## 2. Two entry points (same engine)

| | Reconcile modal | File Reconciliation page |
|---|---|---|
| Where | "Reconcile by file" button inside the reconciliation form (`reconciliation-form`, status `in-progress`) | `/account/banking-overview/file-reconciliation/:accountId` (row menu on the Banking Overview list) |
| Books side | the transactions already loaded in the form | fetched for a chosen date range (default last 90 days) + looked up by reference number |
| Output | ticks the matched rows in the form (nothing saved until the form is saved) | read-only result tabs; nothing is written |
| Files | `components/file-reconcile-modal/` | `pages/file-reconciliation/` |

Shared: `file-reconciliation-csv.ts` (file reading) and `file-reconciliation-engine.ts` (matching).

## 3. Accepted files

`.csv .tsv .txt .xlsx .xlsm .xls .ods` (`RECONCILIATION_FILE_ACCEPT`).

- Excel: first sheet that has data (SheetJS, lazy-loaded). Dates are read as text `yyyy-mm-dd hh:mm:ss`.
- Text: delimiter auto-picked (tab / semicolon / comma) from the first lines; BOM stripped.
- **Header row is detected, not assumed**: first row (within the first 30) that is at least half as wide as the widest row and ≥70 % non-numeric text. Title/metadata blocks above it are ignored. Falls back to row 1.
- Blank rows and empty trailing columns are dropped; duplicate headers are made unique.
- Errors: no columns found → `ERROR_EMPTY_FILE`; read failure → `ERROR_PARSE_FAILED`.

## 4. Column mapping (user-confirmed, pre-filled by header names)

| Field | Required for | Auto-detect hints (whole-word match on header) |
|---|---|---|
| Reference | reference matching | reference, ref, rrn, retrieval, receipt, invoice, transaction id, txn id, trx id, auth code, approval code |
| Date | amount + date matching | date, datetime, timestamp, time |
| Amount | amount + date matching | amount, amt, total, value, sum |
| Debit / Credit (split mode) | amount + date matching | Debit: debit, withdrawal, paid out, payment · Credit: credit, deposit, paid in, received |
| Description (modal only, optional) | display | description, narration, details… |

Rules:
- Columns with no values are never auto-picked.
- **One amount column** or **separate Debit / Credit columns** (toggle). If both Debit and Credit headers are found and no single amount header exists, split mode is selected automatically.
- All pickers are editable.

## 5. Debit / Credit convention

**Statement file (bank convention):** Credit = money in (deposits, interest, incoming transfers). Debit = money out (withdrawals, cheques paid, charges).

**Books side:** the ledger's `Debit` = money into the bank account, `Credit` = money out.
So a statement **Credit** corresponds to a books **Debit**.

- **Modal:** statement amount = `Credit − Debit` (signed). A deposit can therefore never match a withdrawal of the same size. Signed mode is also used when a single amount column contains negatives; otherwise amounts are compared unsigned. A note ("debits match debits…") is shown when signed.
- **Page:** statement amount = `|Debit − Credit|` (unsigned); books side is unsigned too. Direction is **not** checked.

## 6. Matching algorithm (`reconcile()`)

Input: statement rows, books rows, a column mapping for each, method, amount tolerance, date window.

Methods: `reference`, `amount-date`, `both` (modal default; page default is `reference`).

For each statement row, in file order:

1. **Reference** (if method uses it): compare `trim().toLowerCase()`. First unused books row with that reference wins.
2. **Amount + date** (if still unmatched and method uses it):
   - date normalised to `YYYY-MM-DD`; amount parsed by stripping everything except digits, `.` and `-`;
   - look at the same day, then ±1, ±2 … ±`dateWindow` days;
   - a candidate qualifies when `|amountDiff| ≤ tolerance` and it is unused;
   - among candidates the **smallest amount difference** wins; on equal amounts the **nearest date** wins (same-day is searched first).
3. A books row can be matched once only. Leftovers: statement rows → *Not in books*, books rows → *Outstanding*.

Settings:

| Setting | Modal | Page | Default |
|---|---|---|---|
| Amount tolerance (absolute, BHD) | yes | yes | 0 |
| Date window (± days, 0–30) | yes | yes | 2 |

Matched pairs record `matchedBy` (`reference` / `amount-date`) and, for amount+date, `dayDiff`. The modal also shows the amount difference of each pair (statement − books).

### Modal pre-processing
- Rows with no amount **and** no reference (headings, "Total" lines) are skipped; the skipped count is shown.
- Warning `WARN_REFERENCE_EMPTY` when ≥ 90 % of statement lines have an empty reference and the method uses references.
- Without both an amount and a date mapping, only reference matching runs.

### Page pre-processing
- `Run` is enabled when: reference method → a reference column; amount-date → amount (or Debit/Credit) + date columns and loaded transactions; both → all of these.
- Reference lookups: every value in the reference column is sent to the server (`accounts/getReconcilationByTransactionNumber`); hits are merged (de-duplicated by id) with the date-range rows before matching.
- Same warning for an empty reference column.

## 7. Results UI

- Modal: three tiles (matched / not in books / outstanding with counts and totals), result tabs, per-row checkbox (all matched rows start ticked), "Apply" returns the ticked books ids. Setup folds into a one-line summary once a result exists.
- Page: summary counts + three tabs; unmatched tabs render the file's own columns.
- Applying in the form ticks only rows not already ticked, marks the form dirty, and toasts the number newly ticked (`APPLIED` / `APPLIED_ALREADY`).

## 8. Backend calls (verified in `InvoCloudBack`)

| Call | Used by |
|---|---|
| `accounts/getReconcilationsRecords` (`fromDate`, `toDate`, `accountId`, `sortDirection: 'ASC'`, `limit: 100000`) | page (date-range ledger); form |
| `accounts/getReconcilationByTransactionNumber` (`accountId`, `transactionNumbers[]`, batches of 1000) | page |

No new endpoint is needed; nothing is persisted by the feature itself.

## 9. Messages

| Key | When |
|---|---|
| `ERROR_EMPTY_FILE` | no columns in the file |
| `ERROR_PARSE_FAILED` | file unreadable |
| `ERROR_LOAD_TRANSACTIONS` | ledger fetch failed |
| `ERROR_MATCH_FAILED` | reference lookup / matching failed |
| `WARN_REFERENCE_EMPTY` | reference column almost empty |

All strings: `i18n/en.json` and `ar.json`, group `BANKING_OVERVIEW.FILE_RECONCILIATION`.

---

## 10. Proposed: MT940 support

> **Not implemented.** The current parser reads delimited text and Excel only; an `.sta` / MT940 file would be read as one broken text column. No sample MT940 file was found on this machine, so the mapping below follows the SWIFT MT940 standard and must be **verified against the real BBK file** before building.

### 10.1 Detection
- Extensions: `.sta .mt940 .940` and `.txt` whose first non-blank line starts with `:20:` (or `{1:` SWIFT block header).
- Route to a new `parseMt940(text): ParsedCsv` so the engine, mapping UI and results stay unchanged. The output is a normal `{headers, rows}`; the mapping step is pre-filled and hidden/locked for MT940.

### 10.2 Tags used

| Tag | Content | Use |
|---|---|---|
| `:20:` | transaction reference of the message | statement id (not a row field) |
| `:25:` | account identification (IBAN) | `Bank_Account`; warn if it differs from the selected account |
| `:28C:` | statement / sequence number | informational |
| `:60F:` / `:60M:` | opening balance (`C`/`D` + date + currency + amount) | opening balance check |
| `:61:` | statement line | one row per line (see 10.3) |
| `:86:` | information to account owner (free text, may span lines) | `Description`, plus extracted reference / IBAN |
| `:62F:` / `:62M:` | closing balance | closing balance check |

### 10.3 `:61:` line → row

Format: `YYMMDD[MMDD]` `D|C|RD|RC` `[funds code]` `amount` `N` `transaction type` `customer ref` `//bank ref` `[supplementary]`

| Source | Column | Rule |
|---|---|---|
| value date `YYMMDD` | `Value Date` | `20YY-MM-DD` |
| optional entry date `MMDD` | `Transaction Date` | year from the value date (roll to next/previous year if the month wraps); falls back to the value date |
| `C` / `RC` | `Credit` | money in; `RC` = reversal of a credit (money out) |
| `D` / `RD` | `Debit` | money out; `RD` = reversal of a debit (money in) |
| amount | `Debit` / `Credit` | **decimal comma** → `.`; 3 decimals for BHD; blank (not `0`) on the other side |
| `N` + 3-letter type (`NTRF`, `NCHK`, `NMSC`…) | `Payment_Method` (mapped) | `NTRF` → Transfer, `NCHK` → Cheque, … |
| customer reference | `Reference` | used first |
| `//` bank reference | `Reference` fallback | |
| following `:86:` | `Description` | lines joined with a single space, extra spaces collapsed |

BBK-specific (from the xlsx statement the user supplied): the reference code such as `601FIO263050064`, the channel (`Fawri` / `FawriPlus`) and the `FROM:` / `TO:` IBAN sit **inside the free text**. Extract with:
- reference: `\b601[A-Z0-9]{9,14}\b`
- IBAN: `\b(?:FROM|TO):\s*([A-Z]{2}\d{2}[A-Z0-9]{10,30})`
- channel: the word after `Ordinary Transfer -`

Values read from the real MT940 may place these in `:86:` sub-fields (`?20`, `?21` …) instead; confirm with a sample.

### 10.4 Resulting schema (same as the Invo import file)

`Transaction Date, Value Date, Description, Debit, Credit, Reference, Payment_Method, Counterparty_IBAN, Direction, Currency, Bank_Account`

- Dates `YYYY-MM-DD`; amounts `0.000`; `Direction` = `IN` for credits, `OUT` for debits; `Currency` from `:60F:` / `:61:` header (`BHD`).
- No total row.

### 10.5 Validations
1. Opening + Σ credits − Σ debits must equal the closing balance (`:62F:`). If not, show a warning (statement incomplete or a line mis-parsed); do not block.
2. `:25:` IBAN differs from the selected account's IBAN → warning.
3. Several statements in one file (repeated `:20:` blocks): concatenate in order; warn on a gap or overlap between a closing and the next opening balance.
4. Unknown `D/C` mark or unparsable amount → skip the line and report its number.

### 10.6 Matching impact
None to the engine. The recommended default for MT940 is method `both`, with the BBK reference as the first key and amount + date (± 2 days) as the fallback, because many lines carry the reference only in the free text.

### 10.7 Acceptance tests (to write with the feature)
- `:61:` with and without the entry date, with a year wrap (31 Dec / 1 Jan).
- `C`, `D`, `RC`, `RD` marks and the sign they produce.
- Decimal comma and 3-decimal BHD (`129,096`).
- Multi-line `:86:`.
- Opening/closing balance check passes and fails.
- Two statements in one file.
- End-to-end: the BBK sample (12 lines, credits 772.033, debits 100.000) produces the same 12 rows as the xlsx conversion.

## 11. Open points

1. Real MT940 sample from BBK (needed to confirm the `:86:` layout).
2. Page does not check direction (unsigned). Should it match the modal's signed behaviour?
3. Optional Description column and "skipped rows" count exist in the modal only.
4. Should "Apply" exist on the page (mark matched ledger rows reconciled), or stay read-only?
