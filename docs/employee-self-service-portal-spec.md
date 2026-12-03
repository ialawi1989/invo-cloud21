# Employee Self-Service Portal (ESS) — Master Specification

> Hand this whole file to the implementing agent. It describes the **existing** HR system (backend + frontend) and
> what **two brand-new, separate projects** must build on top of it:
> **(1) a new ESS frontend** and **(2) a new ESS backend**, both independent of `invo-portal2` and `InvoCloudBack`,
> but sharing the **same PostgreSQL database** and the **same login credentials** (the `Employees` identity row).
>
> Generated 2026-12-01 from the code at: backend `D:\Projects\InvoCloudBack` @ `feature/new-project`, frontend
> `invo-portal2` @ `feature/table-density-list-page-redesign`. Every claim was read from code (nothing was run
> against a live server). Anything not traced end to end is marked **UNVERIFIED** — treat those as questions.
> The older `InvoCloudBack/docs/hr-api-reference.md` (Aug 2026) is **partly stale**; this file supersedes it.

## How to read this document (important — architecture changed after the research was written)

The research parts (1-3) were written while describing the existing system, using phrases like "endpoint X exists
in InvoCloudBack" and "add endpoint Y to InvoCloudBack". **Under the final architecture there is no existing ESS
route.** Read them as follows:

| In Part 1-3 it says | In the new architecture it means |
|---|---|
| "`employee/getLeaveBalance/:id` exists" | the **behaviour and response shape to reproduce** in the ESS backend (the old route is a reference, not something the ESS frontend calls) |
| "GAP — recommended endpoint `myPayslips`…" | an endpoint the **ESS backend** must implement (own namespace, e.g. `/v1/ess/…`) |
| "Security defect D-xx in InvoCloudBack" | **do not copy it**; the ESS backend must implement the correct rule from day one |
| "Never read SQL directly; use the API" | **reversed for the ESS backend**: it reads/writes the shared tables itself, so it must re-implement tenancy, `isSelf`, default-deny privileges and audit (Part 0 §0.1, Part 2 §3-§4) |
| "No refresh-cookie collision fix possible" | solved by design: the ESS backend uses its **own cookie name/host and its own JWT secrets** |

## Parts

| Part | What it is | Read it when |
|---|---|---|
| **Part 0** (this section) | Architecture, product brief, ground rules, build order, decisions | first |
| **Part 1** | Behaviour contract of every self-service HR module (shapes, rules, who may do what), security defects to avoid, endpoint gaps = the ESS API to build | before designing the ESS API |
| **Part 2** | Platform: password hashing, JWT/refresh, company selection, privileges tree, feature flags, DB tables, tenancy, env vars | before writing auth or any SQL |
| **Part 3** | Frontend: exact design tokens, shell, shared UI kit, conventions, code to copy, the HR screens already built in invo-portal2 | before writing any UI |

---

## Part 0 — Architecture and product brief

### 0.1 Architecture (decided by the owner)

```
 ESS frontend (new Angular project)  ──HTTP──►  ESS backend (new Node project)  ──SQL──►  shared PostgreSQL
 invo-portal2 theme/shell/style                 own routes, own JWT secrets,              (owned by InvoCloudBack's
                                                own cookie, own deploy                    migrations; also used by POS
                                                                                          and invo-portal2)
```

**Shared with the existing system:** the database, and **credentials** — an employee signs in to the ESS with the
same email + password they already have (`Employees.email` / `Employees.password`). Everything else is separate.

**What the ESS backend must do itself** (because it no longer sits behind InvoCloudBack's controllers):
1. **Authenticate against `Employees`** with the *same password hash* the existing system uses
   (`HashingALgorithm.hashPassword` with env `HASHING_SALT`; match `LOWER(email)=LOWER($1) AND password=$2`;
   Part 2 §1.2). The hashing function and salt must be reused byte-for-byte or nobody can log in. **Decision D1
   below: copy that function (and receive `HASHING_SALT`) vs. extract a tiny shared package.** Never store or
   migrate passwords differently; never write a different hash into `Employees.password`.
2. **Issue its own tokens** (own `ESS_ACCESS_TOKEN_SECRET` / refresh secret, short access lifetime — minutes to
   hours, not the legacy 7–60 days — own cookie name, own session/revocation check). Do **not** accept
   InvoCloudBack tokens and do **not** share its secrets (Part 2 §1.3, §6).
3. **Resolve identity and company** exactly as the existing login does (home company vs. `CompanyEmployees`
   invited companies; must have a non-empty `branches` grant; Part 2 §1.2, §1.6) and take `companyId`/`employeeId`
   **only from the verified token**, never from request bodies.
4. **Re-implement authorisation:** HR privileges are *default-deny* (`hasExplicitPrivilege`) with *subject carve-outs*
   (`isSelf`); admin/superAdmin bypass; direct-manager relationships come from effective-dated employment records
   (`reportsTo`). The privilege tree lives in `EmployeePrivileges` (jsonb) + access grants. Part 1 §15 and Part 2
   §1.9 list the exact groups/actions and what each waives. For an ESS most checks reduce to **"is this row mine?"**
   and **"is this person my direct report?"**.
5. **Re-implement (or share) the business rules that feed numbers the user sees**, with *parity tests* against
   fixtures taken from the existing system: leave balance windows (`basis`), accrual, working-day `suggestedDays`
   (rest days + holiday calendars), status transition table, overlap refusal, payroll derivation, loan balance,
   review score derivation, disciplinary `isSpent`/`responseWindowOpen`. **Decision D2 below.**
6. **Write rows the other systems still read.** The POS and back-office read the same tables, so inserts/updates must
   keep their storage conventions — e.g. leave requests live in `EmployeeOffDays` using the legacy column names
   `type`, `from`, `to`, `description` (Part 1 §3, Part 2 §3). Also write the **audit rows** (`EmployeeAudit`) the way
   the existing modules do, so HR sees ESS actions in the same trail.
7. Keep HR's **refusal-as-data semantics out of the new API**: the ESS backend should use proper HTTP status codes
   (401/403/404/422) and a documented error body. (The legacy "HTTP 200 + `success:false`" is a quirk to *read*
   in Part 1, not to *reproduce*.) The ESS frontend and backend are both new, so choose once and document it.

**Schema ownership.** `InvoCloudBack/migrations/` owns every existing table. The ESS project must **not** alter
existing tables or edit applied migrations. If ESS needs a new column on an existing table, that migration is added
in InvoCloudBack by its owner (ask first). The ESS project may create **its own tables** (suggested prefix `Ess…`,
e.g. notifications inbox, correction requests, resignation requests, payslip-read receipts) via its **own migration
table name** (e.g. `pgmigrations_ess`) so the two runners never see each other's history. Never run DDL by hand.

**Database role.** Give the ESS backend a **dedicated Postgres role** with only the grants it needs (SELECT on
reference tables, SELECT/INSERT/UPDATE on the specific HR tables it writes, nothing on payroll runs of other
employees unless filtered in code). Prefer views for sensitive tables if you can; at minimum every query filters
`"companyId" = $token.companyId AND "employeeId" = $token.employeeId`.

### 0.2 Goal and personas

- **Employee:** see balances and apply for leave; see/cancel own requests; view payslips; see own attendance and
  schedule; acknowledge assigned assets (signature); self-assess and acknowledge performance reviews; view own
  warnings and write a statement/appeal; see trainings and benefits; manage own profile and password.
- **Manager (has direct reports):** approve/reject team leave; see who is off; conduct reviews they are reviewer of;
  see team schedule.
- **Out of scope:** HR administration (payroll runs, GOSI settings, privilege editing, EOS, leave-type setup) — stays
  in `invo-portal2`.

### 0.3 Home screen (from the owner's screenshot "GovEmployee App")

A mobile-first home: greeting card, a **2-column grid of tiles** (one per module), then a card with **leave-balance
rings**. Adopt the *structure*, not the skin.

| Tile | Reference label | ESS module | Data (see Part 1) |
|---|---|---|---|
| Payslip | كشف الراتب الشهري | My Payslips | **new** `myPayslips` (G-PAY1) |
| Attendance | الحضور والانصراف | My Attendance | **new** `myAttendance` (G-A2) |
| Leave | بيانات الإجازة (rings) | Leave: balance + request | balance / requests / catalog rules (Part 1 §3) |
| Reviews | الدرجات | Performance & trainings | Part 1 §4 |
| Schedule | — | My Schedule | **new** `mySchedule` (G-S1) |
| Assets | — | Assets & acknowledgements | Part 1 §8 (`ackStatus`) |
| Warnings | — | Disciplinary (own) | Part 1 §5 |
| Benefits | — | Benefits | **new** (G-B1) |
| Approvals (managers only) | — | Team approvals | **new** `pendingLeaveRequests` (G-L1) |

Skin rules (override the screenshot): use the **invo-portal2 theme and tokens** (Part 3 §A3), not its red. **No
coloured left/right/bottom edge stripe on cards** (status in a badge/icon/text). No emoji or typed glyphs; use the
project's `.ui-icon` SVG classes. Rings = SVG donuts from theme tokens showing `remainingDays` of `entitlementDays`
per leave type; only types with `deductsBalance: true` get a ring. The screenshot's "Vacancies" and "Grades & salary
scale" tiles are **not** features of the existing HR system — out of scope.

### 0.4 Non-negotiable ground rules

1. **Same visual identity as invo-portal2** — copy tokens, shell, shared components (Part 3). Mobile-first AND
   desktop. Arabic + English, RTL/LTR. **Never offer Hebrew or Yiddish** (`he`/`yi`) in any language list, picker or
   RTL set (the back-office switcher does not filter them — do not copy that).
2. **`numeric` columns arrive from `pg` as strings** (`"1250.000"`) — parse in the ESS backend and send real numbers
   (or documented decimal strings) to the frontend; never `typeof v === 'number'`-guard.
3. **Server-derived fields are computed once, on the server** (`status`, `daysRemaining`, `isOverdue`, `isSpent`,
   `effectiveScore`, `balance`, `suggestedDays`, `basis`…). The frontend never recomputes them. Always show a leave
   balance with its `basis` window; `usedDays` includes **Pending** requests — say so in the UI.
4. **Money** via a currency pipe that honours decimals (BHD/KWD/OMR… are 3-decimal; `roundMoney`/`currencyDecimals`
   in `employeePayrollTypes.ts`). No raw `| currency`. `netBeforeStatutory` is **not** take-home pay.
5. **Privileges are default-DENY**; the frontend only hides what the server would refuse. Company feature flags
   (`Companies.features`: `hr.leave`, `hr.payroll`, …) were UI-only in the old system — in the ESS **enforce them
   server-side too**.
6. **Never trust the client for identity:** `companyId`, `employeeId` come from the token. Every query is scoped by
   both. No endpoint takes another person's id unless the caller is provably their manager / holds the grant.
7. **Use the project conventions** in Part 3 §A11: custom dropdown instead of native `<select>`, `appTooltip` not
   `title=`, shared list/empty-state/modal/toast components, one component per folder (ts+html+scss), kebab-case
   routes, list state in the URL, unsaved-changes guard, save toast + navigate to parent.
8. **Migrations are immutable and file-based** (node-pg-migrate style). Never edit an applied one; never apply DDL by
   hand; a blocked runner is a finding to report, not something to route around.
9. **Sensitive data:** an IBAN is shown as `••••` + last 4 only unless the caller is the owner; never log passwords,
   tokens, signatures, IBANs, salary values. Signed URLs for files are used as issued and never stored (5-minute expiry).

### 0.5 Security: what the old system gets wrong (do NOT replicate) and what still touches you

Findings from the research. **Confirmed by me reading the code:** `setNewPassword` takes `employeeId` from the request
body with no ownership check (`employee.repo.ts:1668`), and `saveLeaveRequest` accepts `status:"Approved"` on *create*
(the "use decideRequest" guard sits only on the update path, `employeeLeave.repo.ts:469`). **Reported by the research
agents, not re-checked:** ungated `cancelEmployeeOffDays` / `saveEmployeeOffDay` / `adjustEmployeeAttendance`,
cross-tenant reads by id, `getEmployee/:id` open to any colleague, revoked staff can still sign in, `switchCompnay`
signs any company id, 2FA login likely broken, long-lived stateless tokens (Part 1 §13, Part 2 §6).

For the ESS backend this means:
- Implement the **correct** rule from the start: create leave only as `Draft`/`Pending`; approvals only via a decide
  action by an authorised approver, never one's own; password change requires the current password and uses the
  token's id; reject sign-in when system access is revoked / the employee is terminated (`terminationDate`,
  `hasSystemAccess` — verify the exact columns in Part 2 §3); cap login attempts for real.
- The legacy defects remain in the **old** backend and employees can still reach them with the same credentials.
  That is not an ESS launch blocker but should be reported to the InvoCloudBack owner (they are not this project's
  to fix unless asked).
- Sharing credentials means a password change in either system changes it in both. Decide the lockout/2FA story
  (D4) so ESS is not weaker than the old login.

### 0.6 Recommended build order

1. **ESS backend foundations:** project scaffold (Node/Express/TS/`pg`, same versions as InvoCloudBack — Part 2 §5),
   config/env, DB role, health check, error model, request-scoped `{companyId, employeeId}` context, test harness
   with a throwaway DB or transaction-rollback tests.
2. **Auth:** login against `Employees` with the shared hash, company selection, own JWT + refresh cookie, device
   session, logout/revoke, `GET me` (with `isManager`, branches, feature flags, privilege summary).
3. **Leave module end-to-end** (balance, catalog/suggested days, create/edit/cancel, history, manager inbox + decide)
   — it is the headline feature and exercises most shared rules; build parity tests against the old repo's behaviour.
4. **Read-only modules:** payslips, attendance, schedule, assets, benefits, trainings, reviews, warnings.
5. **Write-own modules:** asset acknowledgement (signature + PDF), self-assessment, review acknowledgement,
   disciplinary statement/appeal, profile edits, password change, file upload (profile files).
6. **Manager modules:** team calendar, reviews to conduct.
7. **Notifications** (in-app feed + email/push for leave submitted/decided, review stage, warning, ack pending,
   payslip published).
8. **ESS frontend** is built in parallel from step 2 against a documented OpenAPI contract the backend publishes
   (spec in the repo, generated types in the frontend), module by module.

### 0.7 Decisions needed from the owner (each has a recommendation; do not guess silently)

| # | Question | Recommendation |
|---|---|---|
| D1 | How does the ESS backend get the password hash function? | Copy the single function + test vectors (hash of known inputs taken from the old repo), receive `HASHING_SALT` via secret manager; never log it. |
| D2 | Business rules (leave balance/accrual/working days, payroll derivation, review scoring): copy, extract a shared package, or call InvoCloudBack internally? | Copy the **pure** rule modules (they are side-effect free, e.g. `employeeLeaveTypes.ts`, `employeeLeaveAccrual.ts`, `leaveAuthority.ts`, `payrollRun.calc.ts`) with their tests as parity fixtures; revisit a shared package later. Never re-derive from memory. |
| D3 | Hosting/domains and cookie scope | Separate API host/subdomain for the ESS backend; cookie `ess_refresh` (httpOnly, Secure, SameSite per final domains). |
| D4 | 2FA and lockout parity with the old login | At minimum a real attempt counter; support `apply2fa` if the old login does (Part 2 §1.2 says the old 2FA path looks broken — verify before copying). |
| D5 | Approver model: holder of `employeeLeaveSecurity.approve` (today) vs. direct manager (`reportsTo`) vs. both; single step vs. manager→HR | Direct manager **or** `approve` holder; single step now, schema-ready for two. Never self-approve. |
| D6 | May employees cancel *Approved* leave themselves, and until when? | Allowed until start date; after start only HR. |
| D7 | Payslip visibility | Only **Finalized** runs, own line only, PDF on demand. |
| D8 | Who owns changes to existing tables | InvoCloudBack owner; ESS owns only `Ess*` tables. |
| D9 | Stack for the ESS backend | Same as InvoCloudBack (Node/Express/TS/pg) for familiarity and code reuse unless you prefer otherwise. |
| D10 | Arabic copy | 88 HR i18n keys in the back-office are `TODO_AR` placeholders; HR staff must supply legal/HR Arabic — do not invent it. |

### 0.8 Decisions recorded by the owner (2026-12-01) — these override the recommendations above where they differ

| # | Decision |
|---|---|
| D1 | Copy the pbkdf2 hash function (`crypto.pbkdf2Sync(password, HASHING_SALT, 1000, 64, 'sha512')`, hex) with test vectors taken from the old repo first. |
| D2 | Copy the **pure** rule modules + their tests from InvoCloudBack (read-only access granted). Put source path and InvoCloudBack commit hash in a header comment of each copied file. No wholesale copying of controllers/repos. |
| D3 | **Domains are not decided and not important now.** Use the same wiring method as the current system: API base URL from environment config, dev proxy like invo-portal2's `proxy.conf`, access token in a header, refresh token in an httpOnly cookie. Keep a **distinct cookie name `ess_refresh`** (cookies are shared across ports on `localhost`, so even in dev the old `refreshToken` name would collide). Access token kept in memory only, refreshed on load. |
| D4 | Real login-attempt limiter now. Accounts with `Employees.apply2fa = true` are **refused** with a clear message ("Two-factor sign-in is not supported in this portal yet"); never bypass 2FA. 2FA support is phase 2. |
| D5 | Approver = direct manager (`reportsTo`, effective-dated) **or** holder of `employeeLeaveSecurity.approve` **or** a company admin / superAdmin (as the old `employeeLeaveAccess.ts` does; added 2026-12-03). Single step. Never self-approve (deny even if the approver holds the grant). |
| D6 | Employee may cancel their own **Approved** leave until its start date; after that, HR only. |
| D7 | Payslips: Finalized runs only, own line only, PDF on demand; strip employer-side figures (`gosiEmployer`, `inputs`) and anything not on the employee's own payslip. |
| D8 | Existing tables are owned by InvoCloudBack: any new column on them = ask the owner first. ESS creates only `Ess*` tables via its own migration table `pgmigrations_ess`. |
| D9 | Same stack as InvoCloudBack (Node/Express/TS/pg). |
| D10 | Arabic HR wording comes from HR staff; mark placeholders, never invent. |
| Access model | **Anyone who has an email, a password and at least one branch grant can sign in to the ESS** (same rule as the existing login). There is **no** per-employee or per-company opt-in table. Because of this, the checks below are mandatory and must be tested: reject when `terminationDate` is set and `<= today` for that company; refuse 2FA accounts (D4); real attempt limiter. Design login so an `Ess*` opt-in can be added later without a rewrite. |
| "Today" for eligibility | Termination and leave-start checks use the **company's** date (country UTC offset), not the UTC date; unknown country = UTC+14 so the check is never late. |
| Revoked staff | Do **not** reject on `"user" = false` or `hasSystemAccess`. `revokeSystemAccess` (`employee.repo.ts:1051`) sets `admin`/`user`/`superAdmin` false and `privilegeId` NULL and does not touch `hasSystemAccess`; `"user" = false` is normal for POS-only staff. Check how `CompanyEmployees` represents termination for invited companies before copying. |
| Sessions | ESS uses only its own `EssSessions` (+ own device table if needed); it does not write `EmployeeSessions`/`EmployeeDevices`. |
| Password change | Requires the current password, uses the token's `employeeId`, writes the same hash to `Employees.password`. New passwords must be 8–256 characters (applied on change only, never at sign-in). Which other apps use `password` vs `passCode`/`MSR` is **UNVERIFIED** — check before claiming effects on the POS. |
| Locations | Two new sibling projects (backend, frontend); the backend is **not** inside InvoCloudBack. Exact folders are chosen by the owner when creating them. |
| ESS portal stack (2026-12-03) | The ESS frontend is on **Angular 22.3 / TypeScript 6.0 / Node 24** (portal commit `906c438`), by the owner's choice. It no longer matches invo-portal2's versions; keep the theme, layout and conventions, and check API differences before copying code from invo-portal2. The ESS backend stays on its current Node. |
| Order | Backend first. Frontend may scaffold shell/tokens/i18n in parallel and starts feature modules once the backend publishes its OpenAPI contract (after auth + `me`). |
| Access-request grants (limitation) | ESS reads the role privileges and admin/superAdmin flags only; temporary "request access" approvals are **not** overlaid. Revisit if an ESS feature starts depending on them. |
| Expired subscription | Reported by the ESS backend agent from `AuthRepo.login` / `getEmployeeLoginData`: the old login does not refuse on `Branches.endSubscriptionDate`. ESS matches the old login. |
| Attendance & Schedule gating (recommended 2026-12-03, owner may overrule) | **No company feature flag.** `hr.attendance` / `hr.schedule` do not exist: the catalog in `invoAdminProtal` `core/models/company-features.ts` has no attendance or schedule key, so a company could never be switched on. `me.modules.attendance` and `.schedule` stay in the contract and are always true. Rows remain own-only. |

---


# PART 1

> **Architecture note:** this part describes the *existing* InvoCloudBack. Under the final architecture (Part 0 §0.1) the ESS is a separate backend + frontend; read "exists" as "behaviour to reproduce" and "recommended endpoint" as "ESS backend endpoint to build". Where it says "use the API, not SQL" (Part 2 §3.2), that is reversed: the ESS backend owns its SQL and must re-implement tenancy/isSelf/privileges.

# Employee Self-Service Portal — Backend Contract Spec (InvoCloudBack, verified against code)

Source of truth: `D:\Projects\InvoCloudBack`, branch `feature/new-project`, read 2026-12-01.
Every claim cites `path:line`. Where a claim comes only from a doc or could not be traced to code it is marked **UNVERIFIED**.
Nothing here was executed against a database; "verified" means *read in source*.

Audience: the team building a separate employee self-service portal (ESS) that shares the same DB and API.

---

## 0. TL;DR

* All HR endpoints live under **`/v1/app/employee/<name>`** and authenticate with the same employee JWT as the admin portal (header `api-auth`).
* The caller's own employee id is **`res.locals.user`** (from the token). There is **no request field that identifies the caller**; the ESS must know its own `employeeId` from the **login response** (`data.employee`), because no "whoami" endpoint returns it (§2.3).
* "Self" access (`isSelf(callerId, subjectId)`) waives the privilege for READS in Leave, Performance, Disciplinary, Payroll(pay+bank+loans), Assets, Files — but **not** for Benefits, End-of-Service, leave ledger/settings, payroll runs, attendance or schedules (which have *no* checks at all — see security notes).
* Refusals are **HTTP 200 `{success:false, msg, data:null}`**; only auth failures are 401.
* Biggest gaps for ESS: no "my team / approval inbox" endpoint, no reporting-line-scoped approval, no own-payslip endpoint (payroll-run lines are HR-only), no own-benefits read, no own-attendance read that works with only `employeeId`, no own-ledger read, no HR notifications except training expiry e-mails.
* Several **security defects** an ESS would expose (any employee can: create an already-`Approved` leave for themselves; cancel anyone's leave; adjust anyone's clock times across tenants; reset a colleague's password; read any colleague's non-sensitive profile). See §13.

---

## 1. Transport, mounting, envelope

### 1.1 URL prefix
| Layer | Code | Mount |
|---|---|---|
| Express app | `src/routes/index.ts:185` | `app.use('/v1', v1)` |
| v1 router | `src/routes/v1/index.ts:61` | `router.use('/app', app)` |
| app router | `src/routes/v1/app/index.ts:137` | `router.use('/employee', employee)` (after auth middleware at `:124-125`) |
| employee router | `src/routes/v1/app/employee.ts` | all HR routes |

=> **Full path = `/v1/app/employee/<route>`**, e.g. `GET /v1/app/employee/getLeaveBalance/<employeeId>`.
Exception: `GET /v1/app/employee/getEmployeeImage/:companyId/:employeeId` is mounted *before* auth (`src/routes/v1/app/index.ts:108`) — public.

Attendance/schedule/holiday routes are in the same employee router (`employee.ts:101-106, 216-227, 255-257`), so they share the prefix.
Commission/tips/payout routes are elsewhere: `/v1/app/accounts/getEmployeePayables/:employeeId` etc. (`src/routes/v1/app/accounts.ts:363-375`), reports at `/v1/app/reports/...` (`reports/reports.ts:179-182`) — not audited here (out of scope, access **UNVERIFIED**).

### 1.2 Authentication & what `res.locals` holds
`AuthController.authintcate` (`src/controller/app/auth.controller.ts:312-372`):
* Token: header **`api-auth`** (`:315`). Missing/invalid → **HTTP 401** `{success:false,msg:"Unauthorized",data:[]}` (`:319-320, 365`).
* Sets `res.locals.user = auth.data.employeeId` (`:355`) — **this is the caller id used by every HR check**.
* `res.locals.company` (object, `.id` used everywhere), `res.locals.companyId`, `res.locals.email`, `res.locals.branches` (array of branch ids the employee is assigned to) (`:356-359`).
* An employee with **zero branches gets 401** "Unauthorized User Has No Access On Any Branches" (`:361-362`). **ESS implication:** every portal user must have ≥1 branch in `Employees.branches` / `CompanyEmployees.branches`, even office staff.
* `AuthController.authinticateBranches` also runs (`index.ts:125`) — not read in detail (**UNVERIFIED** what it adds).

Router wrapper `createAsyncRouter` (`src/middlewear/asyncRouter.ts`) forwards async throws to the error handler.

### 1.3 Envelope and status-code convention
`ResponseData` = `{ success: boolean, msg: string, data: any }` (`src/models/ResponseData.ts:1-9`).

* Explicit refusals in HR controllers: `res.send(new ResponseData(false, "<message>", null))` → **HTTP 200**.
* Thrown `ValidationException` → `errorHandler` → `statusCode = err.statusCode ?? 200` → **HTTP 200** `{success:false, msg:<message>, data:[]}` (`src/middlewear/errorHandler.ts:21-32`). Note `data` is `[]` here, `null` for controller refusals.
* Other errors (DB etc.): repos rethrow `new Error(error.message)`; raw-DB-looking messages are replaced with **"An unexpected error occurred"** (`errorHandler.ts:24`, `src/utilts/safeSql.ts:223`), still HTTP 200.
* `err.code` present → body also carries `error: {code, message, ...details}` (`errorHandler.ts:28-30`) — not used by HR modules.
* Only 401s (auth) are non-200 in this surface. **The ESS must branch on `success`, never on HTTP status.**

### 1.4 Types on the wire
* `node-postgres` returns `numeric` as **string**. Values passed through `Number()` in a repo decorator become numbers. Per module below I say which. (The Aug-2026 doc `docs/hr-api-reference.md` §1.6 is **partly stale**: payroll `basicSalary`, gross, loan amounts and leave `days` are now converted to numbers in code — see §5/§3.)
* Dates are mostly `to_char(...,'YYYY-MM-DD')` strings; timestamps (`createdAt`, `decidedAt`, `acknowledgedAt`) come as ISO timestamps.
* Several "delete" endpoints are **GET** (`employee.ts:43, 95, 103, 120, 133, 136, 168, 181, 197`).

### 1.5 Privilege model
* Helper `loadPrivilegeContext(employeeId, companyId)` (`src/middlewear/privilege/privilegeContext.ts:29-68`): reads `CompanyEmployees.superAdmin/admin` + `EmployeePrivileges.privileges` (per-company role), falls back to `Employees` row. **Company admin / superAdmin bypass every HR check** (`:49-50, 66`). Active access-request grants are merged in (`AccessRequestRepo.applyGrants`, `:51, 67`).
* All HR modules use **`hasExplicitPrivilege`** = default-DENY: only `privileges[group].actions[action].access === true` grants (`privilegeContext.ts:99-102`).
* No route-level privilege middleware is applied to the employee router; all checks are inside controllers (`PermissionMiddleware` is used only in `accounts.ts`/`company.ts`).

---

## 2. Identity, profile, "my account"

### 2.1 Endpoints
| Method + path | Gate | Notes |
|---|---|---|
| `GET /v1/app/employee/getEmployee/:employeeId` | **none** (any authenticated employee of the company) | Sensitive groups stripped unless caller has `employeeProfileSecurity.viewSensitive` or is admin. **No isSelf** — the subject does NOT see their own restricted fields. `employee.controller.ts:157-170`, `employee.repo.ts:1301-1365`, `employeeSensitiveFields.ts:60-95` |
| `GET /v1/app/employee/fieldManifest` | none | Static schema `EMPLOYEE_FIELD_MANIFEST`; `employee.repo.ts:1377-1384`, `employeeFieldManifest.ts:163-268` |
| `GET /v1/app/employee/getEmploymentLookups` | none (**UNVERIFIED** body) | distinct departments/positions |
| `GET /v1/app/employee/getMyPrivileges` | none | `{privileges, admin, superAdmin}` for caller (`employee.controller.ts:364-373`). **Does not return the caller's employeeId.** |
| `POST /v1/app/employee/requestAccess` | none | body `{permissionPath(≤200), module(≤100), page(≤100), attemptedUrl(≤300)}`; one open request per (employee, permissionPath) (`accessRequest.repo.ts:23-48`). Useful for ESS "ask HR for access". |
| `POST /v1/app/employee/setNewPassword` | **none — SECURITY DEFECT** | body `{employeeId, password}`; updates *any* employee of the company (`employee.repo.ts:1668-1683`). Do NOT expose as "change my password" without a server fix. |
| `GET/POST /v1/app/employee/getEmployeeDashboard` / `setEmployeeDashboard` | caller (`res.locals.user`) | per-user dashboard prefs (`employee.controller.ts:387-412`) |
| `POST /v1/app/employee/saveEmployee` | **no caller authorization in controller/repo** (only sensitive-field merge) | `employee.controller.ts:191-217`; `updateEmployee` re-merges hidden sensitive groups for callers without `viewSensitive` (`employee.repo.ts` updateEmployee +68..+75). Whether a non-admin can escalate `admin`/`privilegeId` through it: **UNVERIFIED, likely** — do not expose to ESS. |

### 2.2 `getEmployee` response (`data`)
From `EMPLOYEE_BY_ID_SQL` (`src/modules/hr/repo/employee.sql.ts:33-90`), via `Employee.ParseJson`:
`id, name, email, admin, user, superAdmin, branches[{id,name}], mediaId, privilegeId, dashBoardOptions, type, isDriver, isSalesPerson, apply2fa, isInvitedUser, inventionStartAt, inventionEndAt, hasSystemAccess, isHrDataOwner, profile{...}, employment{...}, hireDate 'YYYY-MM-DD', terminationDate, branchId, defaultImage, mediaUrl(jsonb)` + `hasPermissionToChange2fa = (employeeId == caller)` (`employee.repo.ts:1311`).
* For the home company, `employment` is replaced by the effective-dated `EmployeeEmploymentRecords` row reshaped (`employee.repo.ts:1339-1348`).
* For an invited (CompanyEmployees) membership `profile` and `employment` are `NULL` (`employee.sql.ts` second UNION arm).
* Stripped when caller lacks `viewSensitive`: every manifest field with `access: "restricted"|"confidential"` (`employeeFieldManifest.ts:276-287`): `profile.personalEmail`, `profile.dependents`, `profile.education[].isVerified/verifiedBy/verifiedAt` (**note:** nested — `sensitiveFieldPaths` only walks top-level fields, so nested `education.*` restricted flags are NOT stripped; **UNVERIFIED** at runtime, read from `:279-283`), `employment.seniorityDate`, `employment.jobGrade`, `employment.costCenter`. Group left as `{}` if emptied (`employeeSensitiveFields.ts:79-95`).
* Manifest `access` levels: `self` (nameAr, mobile), `internal`, `restricted`, `confidential`.

### 2.3 Resolving "my employeeId" in the ESS
* Every HR read takes `:employeeId` in the URL and compares it with `res.locals.user`. The ESS therefore needs its own id client-side.
* Login (`POST /v1/app/login`, `index.ts:66`) returns `{apply2fa:false, refreshToken, accessToken, employee}` where `employee` comes from `getEmployeeLoginData` which selects `"Employees".id` (`src/repo/app/auth.repo.ts:~189`, `employee.repo.ts:2397-2453`). Exact `employee` object keys: **UNVERIFIED** (read partially). `refreshToken` path `POST /v1/app/refreshToken` (`index.ts:75`).
* **GAP G-ID**: no `GET /employee/me` returning `{employeeId, companyId, name, branches, reportsTo, isManager}`. `getMyPrivileges` is the closest; recommend extending it or adding `GET /employee/me`.

---

## 3. Leave

Store: **`"EmployeeOffDays"`** is the single leave table (HR requests and schedule-board off-days), columns aliased to API names (`employeeLeave.sql.ts:20-40`: `type→leaveType`, `from→startDate`, `to→endDate`, `description→reason`). The old `EmployeeLeaveRequests` table (created `migrations/1784000000000_employee_hr.js:964`) is not used by code; migration `:2046-2211` folded leave into `EmployeeOffDays`.

Privilege group **`employeeLeaveSecurity`**, actions `view | edit | approve` (`employeeLeaveAccess.ts:23-31`), default-deny, admin bypass (`:33-44`).

### 3.1 Endpoint table
| Method + path | Who | isSelf | Source |
|---|---|---|---|
| `GET leaveCatalog?startDate&endDate&halfDay&branchId&employeeId` | anyone | n/a (ungated) | `employeeLeave.controller.ts:417-464` |
| `GET getLeaveProfile/:employeeId` | self OR `view` | ✓ | `:46-61` |
| `POST saveLeaveProfile` | `edit` | ✗ | `:64-89` |
| `POST saveLeaveEntitlementTypes` / `GET resetLeaveEntitlementTypes` | `edit` | ✗ | `:95-135` |
| `GET getLeaveLedger/:employeeId` | `view` | **✗ (no self)** | `:138-149` |
| `POST adjustLeaveBalance` | `edit` | ✗ | `:156-177` |
| `GET leaveSettings` / `POST saveLeaveSettings` | `view` / `edit` | ✗ | `:180-213` |
| `GET rateMultipliers` / `POST saveRateMultipliers` | `view` / `edit` | ✗ | `:216-249` |
| `GET getLeaveRequests/:employeeId` | self OR `view` | ✓ | `:252-267` |
| `GET getLeaveBalance/:employeeId?yearStart&yearEnd` | self OR `view` | ✓ | `:277-303` |
| `POST saveLeaveRequest` | `edit` OR (create: self) OR (update: own & Draft/Pending) | ✓ | `:312-349` |
| `POST decideLeaveRequest` | `approve`, never own | ✗ | `:352-377`, repo `:544-595` |
| `GET deleteLeaveRequest/:requestId` | `edit` OR own & Draft/Pending | ✓ | `:380-409`, repo `:597-631` |
| `GET holidayCalendars` | anyone | n/a | `holidayCalendar.controller.ts:36-43` |
| `POST saveHolidayCalendar` / `GET deleteHolidayCalendar/:calendarId` | leave `edit` | ✗ | `:46-66, :98-...` |
| `POST getScheduleHolidays` `{branchId,from,to}` | anyone | n/a | `:79-95` |
| `POST cancelEmployeeOffDays` `{offDayIds[]|offDayId, reason}` | **anyone (no check)** | — | `employeeSchedule.controller.ts:166-186` |
| `POST saveEmployeeOffDay` | **anyone (no check)** | — | `employeeSchedule.controller.ts:122-142` (§10) |

(All paths prefixed `/v1/app/employee/`.)

### 3.2 `leaveCatalog`
Query: `startDate`, `endDate` (YYYY-MM-DD), `halfDay` (`none|first|last`), `branchId` (for holiday calendar), `employeeId` (defaults to caller; **any id accepted, no check** — `:438`, minor leak of another employee's working-day pattern).
Response `data` (`employeeLeaveTypes.ts:363-396`):
```
{ types: LeaveTypeDef[],          // company list = country defaults + edits (LeaveTypesRepo.forCompany)
  statuses: [{key,labelKey,consumesBalance,open}],
  yearStarts: [{key:'CompanyYear'|'HireAnniversary', labelKey}],
  suggestedDays: number|null,      // only when startDate&endDate given
  suggestionExcludesPublicHolidays: boolean,  // TRUE = holidays NOT accounted (branch has no calendar or no branchId)
  branchHasHolidayCalendar: boolean,
  suggestionUsesAssumedRestDays: boolean }    // TRUE = no schedule found; Fri+Sat assumed
```
`LeaveTypeDef` (`employeeLeaveTypes.ts:42-52`): `{key, labelKey, deductsBalance, paid, label?, enabled?, entitlement?}`; `entitlement` (`employeeLeaveDefaults.ts:19-44`): `{days|null, per:'year'|'event'|'lifetime', dayBasis:'calendar'|'working', maxPerRequest?, maxTimes?, pay:'full'|'half'|'unpaid'|'mixed', minServiceMonths?, audience?:'female'|'male'|'muslim'|'muslimFemale', accrualMethod?:'upfront'|'monthly', source?, verify?}`.
Default keys (`employeeLeaveTypes.ts:60-71`): `Annual leave`(deducts), `Sick leave`, `Training`, `Other absence reasons`, `Unpaid leave`(paid:false), `Compensatory leave`, `Maternity leave`, `Paternity leave`, `Bereavement leave`. **Keys are display-like strings and are the stored `type` value — send them verbatim.**
**Rest days** come from the employee's own rota schedule (`workingBasisFor`, `src/repo/admin/workingCalendar.ts:36-110`), not from `Companies.options.restDays`; the doc's `restDays`/`restDaysAreDefault` fields (`docs/hr-api-reference.md:981-1010`) are **STALE** — not in the response.

### 3.3 Leave profile — `getLeaveProfile`
`data` = `null` if none, else (`employeeLeave.sql.ts:120-145`, `employeeLeave.repo.ts:69-98`):
`id, employeeId, companyId, policyName, leaveYearStart('CompanyYear'|'HireAnniversary'), annualEntitlementDays*, accrualRateDays*, accrualOverrideReason, openingBalance*, openingBalanceLockedAt, carryOverDays*, carryOverExpiry 'YYYY-MM-DD', encashmentEligible, airTicket(jsonb), createdAt, updatedAt, hireDate 'YYYY-MM-DD', entitlementValuesCalculated:false` (* = numeric → **string**).
`saveLeaveProfile` (HR) validation messages: "Unknown leave year start", "`<key>` must be a positive number", "An accrual override must record why", "The opening balance was locked at the first leave-year close and cannot be changed" (`employeeLeave.repo.ts:123-146`).

### 3.4 Balance — `getLeaveBalance/:employeeId`
Year window derived from profile (`resolveLeaveYear`, `employeeLeaveTypes.ts:281-320`) unless `yearStart`/`yearEnd` query given. All figures are JS numbers. `data` (`employeeLeave.repo.ts:324-362`):
```
{ yearStart, yearEnd, basis:'CompanyYear'|'HireAnniversary'|'HireAnniversaryUnavailable'|'Explicit',
  entitlementDays, openingBalance, carryOverDays, usedDays, remainingDays,
  accrualMethod:'upfront'|'monthly', accruedToDate, availableNow, adjustments,
  accrualSkipped:[{month:'YYYY-MM', reason, unpaidDays}], unpaidThresholdDays,
  compensatory:{earned, used, remaining, nextExpiry|null, expiryDays},
  byEntitlement:[{leaveType, tier:'full'|'half'|'unpaid'|null, pay, allowance, yearAllowance?, accrualMethod?, used, remaining}],
  byType:[{leaveType, days, requests, deductsBalance}] }
```
* `usedDays` counts **Pending + Approved** (`employeeLeave.sql.ts:78-87`) — pending requests already reduce the balance.
* Only types with `deductsBalance` reduce `remainingDays`/`availableNow` (`repo:264-267`). Sick leave is split into pay tiers via `SICK_LEAVE_TIERS` (15 full / 20 half / … `employeeLeaveDefaults.ts:47-`).
* `availableNow` = what may be booked today under monthly accrual (`repo:337-339`). ESS should show `availableNow`, not `remainingDays`.
* No profile → entitlement 0, everything still computed.

### 3.5 Ledger — `getLeaveLedger/:employeeId` (HR only)
`data` rows (`employeeLeaveLedger.repo.ts:~74-76`): `{id, bucket:'annual'|'compensatory', delta:number, reason, comment, earnedOn, expiresOn, createdAt, createdBy, createdByName}`. `adjustLeaveBalance` body `{employeeId, bucket, delta, reason, comment, earnedOn?}`; reasons `CORRECTION|LEGAL_SETTLEMENT|OPENING_BALANCE_FIX|MANUAL_GRANT|COMPENSATORY_EARNED|OTHER` (`employeeLeaveDefaults.ts:132-143`); refusals "bucket must be one of …", "reason must be one of …", "The change must be a non-zero number of days", "An adjustment cannot exceed 366 days — check the figure", "A comment explaining the adjustment is required", "An adjustment must record who made it" (`employeeLeaveLedger.repo.ts:133-151`). Append-only.
**Self cannot read own ledger** (gap G-L4) — only the net `adjustments` total in the balance.

### 3.6 Requests — read
`getLeaveRequests/:employeeId` → `data: Request[]`, newest `startDate` first (`employeeLeave.sql.ts:52-56`). Request row (`employeeLeave.sql.ts:20-40` + decorate `employeeLeave.repo.ts:640-652`):
```
{ id, employeeId, companyId, branchId, leaveType, status, startDate 'YYYY-MM-DD', endDate,
  halfDay:'none'|'first'|'last', days:number|null, reason, handoverToEmployeeId,
  approvalChain:[{approverEmployeeId, decision, decidedAt ISO, comment}] | null,
  decidedBy, decidedAt, decisionComment, createdAt, updatedAt,
  files:[{id,fileName,contentType,sizeBytes,uploadedAt,uploadedBy}],   // sick-leave evidence (employeeFile.sql.ts:210-220)
  suggestedDays, suggestionUsesAssumedRestDays, consumesBalance, isPaid }
```
No single-request GET endpoint exists (`getRequestById` is internal) — gap G-L5.
Rows created by the schedule board also appear here (same table); they may have `days` computed as calendar span and no `branchId` semantics differences (`employeeSchedule.repo.ts:1051-1105`).

### 3.7 Requests — create / edit — `POST saveLeaveRequest`
Body:
| Field | Type | Req | Rule / refusal message |
|---|---|---|---|
| `employeeId` | uuid | ✓ | "employeeId is required" (controller `:319`). For a self-create must equal caller. |
| `id` | uuid | update only | must exist in company ("Request not found"), belong to `employeeId` ("Request does not belong to this employee") (`repo:457-461`) |
| `leaveType` | string key | ✓ | must be in company types: "Unknown leave type"; disabled type refused for NEW only: "`<label>` is not enabled for this company" (`repo:691-696`) |
| `status` | `Draft|Pending|Approved|Rejected|Cancelled` | no (default `Draft`, `repo:833`) | "Unknown request status"; on update transition must be allowed: "A request cannot go from X to Y"; update to Approved/Rejected: "Use decideRequest to approve or reject" (`repo:465-471`) |
| `startDate`,`endDate` | YYYY-MM-DD | ✓ | "The leave dates are required"; "Leave ends before it starts"; year 1990–2100: "The start/end date is outside the supported range (1990–2100) — check the year"; span ≤366: "A single leave request cannot span more than 366 days (this one is N)" (`repo:700-722`) |
| `halfDay` | `none|first|last` | no | "halfDay must be none, first or last" |
| `days` | number | no | defaults to `suggestedDays` from schedule basis; must be finite ≥0: "The number of days could not be determined" |
| `reason` | string | no | trimmed |
| `handoverToEmployeeId` | uuid | no | **not validated** (no company/existence check) |
| `branchId` | uuid | no | stored only |
Overlap: refused if any Draft/Pending/Approved request of the same employee overlaps: "This overlaps `<type>` from `<start>` to `<end>` (`<status>`)" (`repo:805-817`, SQL `employeeLeave.sql.ts:101-113`).
Response: `{success:true, msg:"<warnings joined>", data:{id, warnings:string[]}}` (`repo:530`). **Warnings never block** (`repo:734-795`): sick leave >1 day evidence; `maxPerRequest`; event/lifetime caps; `maxTimes`; `minServiceMonths`.
Editing an existing `Approved` request is allowed by the repo only for `edit` holders (repo `:462` allows open or Approved; controller gives self only Draft/Pending, `employeeLeaveAccess.ts:96-103`).

**Status machine** (`employeeLeaveTypes.ts:87-110`):
| From | Allowed to |
|---|---|
| Draft | Pending, Cancelled |
| Pending | Approved, Rejected, Cancelled, Draft |
| Approved | Cancelled |
| Rejected | — (terminal) |
| Cancelled | — (terminal) |
`consumesBalance`: Pending ✓, Approved ✓, others ✗.

ESS self flow that works today: create `{status:'Draft'}` → update `{id, status:'Pending'}` (submit) → withdraw `{id,status:'Draft'}` or `{id,status:'Cancelled'}` while Pending. Create directly with `status:'Pending'` is also accepted.

> **DEFECT D-L1 (self-approval on create):** the transition/“use decideRequest” guards run only on update (`repo:456-473`). A subject can `POST saveLeaveRequest {employeeId:<self>, leaveType, startDate, endDate, status:"Approved"}` and the row is inserted as Approved (validate only checks the status is a known key, `repo:697-699`; insert uses `record.status`, `repo:506-513`). The ESS must never send anything but `Draft`/`Pending`, and the backend should force `status ∈ {Draft,Pending}` on create for non-`edit` callers.

### 3.8 Decide — `POST decideLeaveRequest`
Body `{requestId (req), decision:'Approved'|'Rejected' (req), comment?}`. Gate: `employeeLeaveSecurity.approve` (or admin). Refusals: "requestId is required", "Not permitted to approve leave", "Request not found", "A decision must be Approved or Rejected", "Only a pending request can be decided; this one is X", **"You cannot approve your own leave request"** (`repo:553-563`). Appends to `approvalChain`, sets `decidedBy/decidedAt/decisionComment`. Response `data:{id, status}`.
**Who may approve whom:** anyone holding `approve` may decide **any** employee's pending request in the company — there is **no reporting-line (`employment.reportsTo`), department or branch scoping** and no multi-step chain (the chain array is a log, a single decision is final). Gap G-L1/G-L2.
`leaveAuthority.ts:40-70`: when company feature `hr.leave` is enabled, schedule-board-raised leave is created `Pending` (waits for HR); otherwise `Approved` (supervisor is authority). Applies to `saveEmployeeOffDay` only (`employeeSchedule.repo.ts:1079`), not to `saveLeaveRequest`.

### 3.9 Delete / cancel
* `GET deleteLeaveRequest/:requestId`: self only while Draft/Pending; HR any non-Approved. **Hard DELETE** (`repo:622-625`). Approved → "Cancel approved leave rather than deleting it".
* Cancelling an **Approved** request: self cannot via `saveLeaveRequest` (controller restricts self to Draft/Pending). The only path is `POST cancelEmployeeOffDays` (`leaveCancellation.ts:48-81`): body `{offDayIds:[uuid]}` or `{offDayId}`, `reason?`; sets `status='Cancelled'`, `decidedBy=caller`, `decisionComment=reason`; acts on Draft/Pending/Approved; returns `data:{cancelled:number, skipped:string[]}`; "No leave entries were selected" if empty.
  > **DEFECT D-L2:** `cancelEmployeeOffDays` has **no privilege or ownership check** (`employeeSchedule.controller.ts:166-186`) — any employee can cancel any colleague's leave (company-scoped). The ESS should not rely on it; recommend a gated `cancelLeaveRequest` (§14).

### 3.10 Attachments on leave
Entity `employeeLeave` (§9). Subject may upload/delete files on their **own Draft/Pending** request (the only self-write carve-out in files, `employeeFile.controller.ts:68-79, 202-216`, `employeeFileAccess.ts selfMayManageFilesOn`). Read via request `files[]` or `getFiles/employeeLeave/:requestId`. Evidence is advisory only (warning text "Sick leave longer than one day normally requires supporting evidence.", `repo:735-739`).

### 3.11 Holiday calendars
`GET holidayCalendars` → `data: [{id, companyId, name, country, createdAt, updatedDate, days:[{id,date 'YYYY-MM-DD',name,recurring}], branchIds:[uuid]}]` (`holidayCalendar.sql.ts CALENDARS_SQL`). `POST getScheduleHolidays {branchId, from, to}` → `{hasCalendar, holidays:[...]}` (missing params → `{hasCalendar:false, holidays:[]}`, `holidayCalendar.controller.ts:84-87`); holiday item shape **UNVERIFIED** (`forBranchInRange` not read).

### 3.12 Leave notifications
**None.** No code emits any event/email/push on leave create, submit, decide or cancel (searched `src` for leave events; only `employee.training.expiring` exists — §12). Gap G-N1.

---

## 4. Performance (reviews, trainings)

Group **`employeePerformanceSecurity`**: `view | edit | calibrate` (`employeePerformanceAccess.ts:27-33`).

| Method + path | Who | isSelf | Source |
|---|---|---|---|
| `GET performanceCatalog` | anyone | — | controller `:303-314` |
| `GET getReviews/:employeeId` | self OR `view` | ✓ (reviewer named on a row does **not** get the list) | `:36-53` |
| `GET getReview/:reviewId` | self OR **named reviewer** (`reviewerId == caller`) OR `view`; else "Review not found" | ✓ | `:56-82`, `isReviewer` `access:102-107` |
| `POST saveReview` | `edit` | ✗ (reviewer without `edit` cannot write) | `:85-110` |
| `POST saveSelfAssessment {reviewId, text}` | subject only, status `SelfAssessment` | self-only | `:119-142`, repo `:199-236` |
| `POST calibrateReview {reviewId, score, reason}` | `calibrate` | ✗ | `:145-170`, repo `:246-289` |
| `POST acknowledgeReview {reviewId, comment?}` | subject only, status `AwaitingAcknowledgement` | self-only | `:173-196`, repo `:299-331` |
| `GET deleteReview/:reviewId` | `edit`; not if Acknowledged | ✗ | `:199-223` |
| `GET getTrainings/:employeeId` | self OR `view` | ✓ | `:228-245` |
| `POST saveTraining` / `GET deleteTraining/:id` | `edit` | ✗ | `:248-300` |

Catalog `data`: `{cycles:[{key:'Annual'|'SemiAnnual'|'Quarterly'|'Probation'|'AdHoc', labelKey, months}], statuses:[{key, labelKey, employeeMayWrite, locked}], ratingScale:[{value:1..5,labelKey}]}` (`employeePerformanceTypes.ts`).

Statuses / transitions (HR-driven via `saveReview`, except Acknowledged):
| Status | employeeMayWrite | locked | → next |
|---|---|---|---|
| Draft | ✗ | ✗ | SelfAssessment, ManagerReview |
| SelfAssessment | **✓** | ✗ | ManagerReview, Draft |
| ManagerReview | ✗ | ✗ | Calibration, AwaitingAcknowledgement, SelfAssessment |
| Calibration | ✗ | ✗ | AwaitingAcknowledgement, ManagerReview |
| AwaitingAcknowledgement | ✗ | ✗ | Acknowledged (subject only), ManagerReview |
| Acknowledged | ✗ | **✓** | — |

Review row (`employeePerformance.sql.ts` REVIEW_COLUMNS + `decorateReview` repo `:505-517`):
```
{ id, employeeId, companyId, reviewCycle, status, periodStart, periodEnd, nextReviewDate,
  reviewerId, reviewerName,
  goals:[{title, metric, target, weight, achieved}],          // jsonb, weights must total 100 (repo:537)
  competencies:[{competency, rating 1..5, comment}],
  selfAssessment, managerFeedback,
  calibratedScore:number|null, calibrationReason, calibratedBy, calibratedAt,
  pip(jsonb), acknowledgedAt, acknowledgementComment, createdAt, updatedAt,
  files:[...],                                                 // PIP document (confidential)
  goalScore, competencyScore, finalScore, effectiveScore, isFinal }
```
Scores (`employeePerformanceTypes.ts`): `goalScore` = weighted achievement % (achieved/target clamped 0..2); `competencyScore` = mean of 1..5; `finalScore` = 0.7·goal + 0.3·((comp−1)/4·100); `effectiveScore = calibratedScore ?? finalScore`.

**Self-view filtering: none.** The subject receives every review including `Draft`/`ManagerReview` rows with `managerFeedback`, `calibrationReason` and `pip` populated (`getReviews` returns raw rows, repo `:57-63`). The ESS must hide pre-release content itself or the backend should filter for `isSelf && !view` (gap G-P2).

Refusals (self acts): "reviewId is required"; "Review not found" (also used for not-the-subject); "The self-assessment window for this review is not open"; "This review is not ready to be acknowledged". `saveSelfAssessment` stores `text` as-is (no length limit seen). Responses: `{id}` / `{id, status:'Acknowledged'}`.

Training row (`TRAINING_COLUMNS`): `id, employeeId, companyId, name, provider, completionDate, expiryDate, cost(numeric→string), reminderDays int[], notes, createdAt, updatedAt, files[]` (certificate, not confidential). Order: expiry asc nulls last. HR validation: "Training name is required", "Expiry cannot be before the completion date", "reminderDays must be whole days between 0 and 365"; default reminders `[90,30,7]` (repo `:396-414`).

Goals/competencies are **embedded jsonb on the review**; there is no separate goals or competency-library table/endpoint (gap G-P3). Employee cannot propose goals or edit `goals[].achieved`.

---

## 5. Disciplinary

Group **`employeeDisciplinarySecurity`**: `view | edit | decideAppeal` (`employeeDisciplinaryAccess.ts`).

| Method + path | Who | isSelf | Source |
|---|---|---|---|
| `GET disciplinaryCatalog` | anyone | — | controller `:279-293` → `{warningTypes, severities, reasons, appealOutcomes, payrollImpactTypes}` |
| `GET getDisciplinary/:employeeId` | self OR `view` (manager needs `view` too — relationship alone insufficient) | ✓ | `:45-87` |
| `GET getDisciplinaryEscalation/:employeeId` | `view` only — **subject explicitly excluded** | ✗ | `:90-104` |
| `POST saveDisciplinary` | `edit` | ✗ | `:108-140` |
| `POST saveDisciplinaryStatement {recordId, statement}` | subject only, window open | self-only | `:144-168`, repo `:226-270` |
| `POST acknowledgeDisciplinary {recordId, acknowledged | refusedToSign, witnessName}` | **`edit` (HR records it) — NOT the subject** | ✗ | `:170-196`, repo `:280-326` |
| `POST appealDisciplinary {recordId, grounds}` | subject only | self-only | `:198-222`, repo `:333-375` |
| `POST decideDisciplinaryAppeal {recordId, outcome}` | `decideAppeal`; issuer cannot decide | ✗ | `:224-250`, repo `:391-440` |
| `GET deleteDisciplinary/:recordId` | `edit` | ✗ | `:252-275` |

Record row (`employeeDisciplinary.sql.ts` + decorate repo `:490-494`): `id, employeeId, companyId, warningType, severity, reason, description, incidentDate, reportedDate, actionTaken, issuedBy, issuedByName, statementDeadline, expiryDate, employeeStatement, acknowledged, acknowledgedAt, refusedToSign, witnessName, appeal{submittedAt, grounds, outcome?, ...}, payrollImpact, notes, createdAt, updatedAt, files[]` + `isSpent`, `responseWindowOpen`.
* `responseWindowOpen` = `statementDeadline >= today` (UTC day); no deadline ⇒ **closed** (`employeeDisciplinaryTypes.ts:116-125`). Statement refusal: "The response window for this record has closed".
* Appeal: no time window enforced; refusals "Grounds for the appeal are required", "This appeal has already been decided"; re-submitting overwrites `grounds`/`submittedAt`.
* Subject sees `notes` (HR internal notes) — no self-filter (gap G-D2). Record-not-mine always reads as "Record not found".
* **Acknowledgement is not a self act** here (unlike performance/assets). An ESS "I acknowledge this warning" button has no endpoint (gap G-D1).

---

## 6. Payroll, payslips, bank, loans, GOSI

Group **`employeePayrollSecurity`**: `viewPay | editPay | viewBank | editBank` (`employeePayrollAccess.ts`). File entity `employeePayroll` uses viewPay/editPay.

| Method + path | Who | isSelf | Source |
|---|---|---|---|
| `GET payrollCatalog` | anyone (**UNVERIFIED** content) | — | controller `:326` |
| `GET getPayroll/:employeeId?asOf=YYYY-MM-DD` | self OR `viewPay` | ✓ | `:49-66` |
| `GET getPayrollHistory/:employeeId` | self OR `viewPay` | ✓ | `:134-150` |
| `GET gosiExemptions/:employeeId` | self OR `viewPay` | ✓ | `:69-84` |
| `POST savePayroll`, `GET deletePayroll/:payrollId`, `POST saveGosiExemption`, `POST deleteGosiExemption` | `editPay` | ✗ | `:87-209` |
| `GET getBankDetails/:employeeId` | self OR `viewBank` | ✓ (read-only) | `:212-228` |
| `POST saveBankDetails` | `editBank` — **never self** | ✗ | `:235-260` |
| `GET getLoans/:employeeId` | self OR `viewPay` | ✓ | `:263-279` |
| `GET getOutstandingLoans/:employeeId` | `viewPay` only | **✗** | `:281-296` |
| `POST saveLoan` | `editPay` | ✗ | `:298-323` |
| `GET payrollDefaults`, `GET payrollRuns`, `GET getPayrollRun/:id` | `viewPay` | **✗ (no subject path by design)** | `payrollRun.controller.ts:9-74` |
| `POST createPayrollRun`, `savePayrollRunLine`, `recalculatePayrollRun`, `finalizePayrollRun`, `GET deletePayrollRun/:id` | `editPay` | ✗ | `:76-111` |

### 6.1 `getPayroll` (current pay as of a day)
`data` = `null` if no row ≤ asOf, else (`employeePayroll.sql.ts PROFILE_COLUMNS`, repo `:61-79, 466-475`):
```
{ id, employeeId, companyId, effectiveFrom, basicSalary:number, currency, payFrequency,
  changeReason, changeNote, paymentMethod, socialInsuranceApplicable, gosiNumber,
  socialInsuranceRegisteredOn, components(jsonb), createdAt, createdBy,
  grossSalary:number, recurringDeductions:number, netBeforeStatutory:number, statutoryDeductionsIncluded:false,
  gosi:{applicable, tier, reason, employeeRatePercent, employerRatePercent, wageBasis, subjectWage, employee, employer},
  netAfterGosi:number }
```
`getPayrollHistory` → array of the same minus `gosi`/`netAfterGosi`, plus `isCurrent`, `isFuture` (repo `:81-99`).
**Doc stale:** `docs/hr-api-reference.md` §10.6 tax fields (`taxIdentifier`, `taxCountry`, `taxRatePercent`, `taxNotes`) were **dropped** by `migrations/1791936000000_hr_leave_payroll_gosi.js:1091-1103`; not in `PROFILE_COLUMNS`.

### 6.2 Bank details
`data` = `null` or `{id, employeeId, companyId, bankName, iban, swift, accountHolderName, splitAccounts(jsonb), updatedAt, updatedBy}` — **IBAN is returned unmasked** to self (`employeePayroll.sql.ts BANK_DETAILS_SQL`). ESS should mask client-side; consider a masked self-view server-side.

### 6.3 Loans
`getLoans` → `[{id, employeeId, companyId, amount:number, currency, instalment:number|null, startDate, repaidAmount:number, isSettled, notes, createdAt, updatedAt, balance:number}]`, unsettled first (repo `:303-310, 479-487`). No employee "request a loan/advance" endpoint (gap G-PAY3).

### 6.4 Payslips — **no self endpoint exists**
* A payslip in this system is a `PayrollRunLines` row (`migrations/1791936000000_hr_leave_payroll_gosi.js:259-315`): `{runId, employeeId, employeeName, currency, inputs, overrides, result, net numeric(14,3)}`; run `{periodStart, periodEnd, dayDivisor, status 'Draft'|'Finalized', finalizedAt}`.
* `result` = `PayrollLineResult` (`payrollRun.calc.ts:97-135`): `basicSalary, allowances, standingSalary, dailyRate, attendanceDays, workingDays, absentDays, unpaidLeaveDays, notEmployedDays, deductionDays, absenceDeduction, prorationDeduction, overtimeHours, overtimePay, bonus, recurringDeductions, loanDeduction, otherDeductions, gosiEmployee, gosiEmployeeCalculated, gosiEmployer, gosiSubjectWage, gosiTier, gosiReason, gross, totalDeductions, net, overridden[], flags[], retirement`.
* The only read is `getPayrollRun/:id` which returns **every employee's line** and requires `viewPay` (`payrollRun.repo.ts:340-354`). An employee **cannot see their own payslip** through any endpoint. Granting `viewPay` to employees would expose all salaries.
* Workaround that exists today: HR can upload a PDF as a file on entity `employeePayroll` with `parentId = employeeId` (`employeeFileTypes.ts:134-143`, `selfParent`, `ownerScope:"member"`); the subject may list/download it (`selfMayView: true`, `employeeFileAccess.ts`). No payslip PDF generator exists (**UNVERIFIED** — none found).
* Recommended: `GET /employee/myPayslips` → `[{runId, periodStart, periodEnd, finalizedAt, currency, net}]` (Finalized runs only, caller's lines only) and `GET /employee/myPayslip/:runId` → `{run:{periodStart,periodEnd,finalizedAt}, line:{employeeName,currency,result}}` (exclude `inputs`/`overrides`, exclude `gosiEmployer` optionally), plus `GET /employee/myPayslipPdf/:runId`.

---

## 7. Benefits

Group **`employeeBenefitSecurity`**: `view | edit`. **No self carve-out** (`employeeBenefit.controller.ts:24-25, 37-55`).
| Method + path | Who |
|---|---|
| `GET benefitCatalog` | anyone (`:92`) |
| `GET getBenefits/:employeeId` | `view` only |
| `POST saveBenefits`, `POST saveOtherBenefit`, `GET deleteOtherBenefit/:benefitId` | `edit` |
Shape (`employeeBenefit.repo.ts:262-301`): `{employeeId, healthInsurance:{provider, policyNumber, class, startDate, expiryDate, dependantsCovered[]}, retirementPlan:{scheme, employeeRate(string), employerRate(string), enrolledOn}, companyHousing:{isProvided, unit, startDate, endDate}, companyVehicle:{assetId, assetTag, description}, eligibilityStart, other:[{id,name,value,startDate,endDate}]}`. No file attachments (insurance card not wired).
**Gap G-B1:** employee cannot see own insurance policy/class. Recommend `isSelf` read (as in payroll) or `GET myBenefits`.

---

## 8. Assets and asset acknowledgement (signature)

Group **`employeeAssetSecurity`**: `view | edit | sign` (`employeeAssetAccess.ts`).
| Method + path | Who | isSelf | Source |
|---|---|---|---|
| `GET assetCatalog` | anyone | — | controller `:377-389` → `{categories, statuses, conditions, ...}` |
| `GET getAssets/:employeeId` | self OR `view` | ✓ | `:46-64` |
| `GET getOpenAssets/:employeeId` | self OR `view` | ✓ | `:102-120` |
| `GET getAsset/:assignmentId` | self OR `view`; else "Assignment not found" | ✓ | `:66-94` |
| `POST saveAsset`, `GET deleteAsset/:assignmentId` | `edit` | ✗ | `:122-190` |
| `GET getAssetAcknowledgement/:assignmentId?language=en|ar` | self OR `view` | ✓ | `:196-238` |
| `POST signAssetAcknowledgement` | self (role `self`) OR `sign` (role `hr`) | ✓ | `:248-296` |
| `GET downloadAssetAcknowledgement/:acknowledgementId` | self OR `view`; Signed only | ✓ | `:313-370` |

Assignment row: `id, employeeId, companyId, assetTag, category, description, serialNumber, value(numeric→string), assignedDate, expectedReturnDate, returnDate, conditionOut, conditionIn, status, notes, createdAt, updatedAt, ackStatus:'Pending'|'Signed'|'none', signedAt, <signer name>, files[]` + `isOverdue`, `daysUntilReturn` (`employeeAsset.sql.ts:20-40`, repo `:264-269`).

Acknowledgement flow:
1. `GET getAssetAcknowledgement/:assignmentId?language=ar` — **GET has a side effect**: creates a Pending ack (or re-renders a stale Pending one) (`:212-214`). Response `data` (`employeeAssetAck.repo.ts:256-274`): `{id, assignmentId, employeeId, status:'Pending'|'Signed', formVersion, language, renderedText, assetSnapshot, signedAt, signerEmployeeId, signerName, signedByRole:'self'|'hr'|null, signatureImage (data URL), canSign, createdAt}`. Unsupported language → "Unsupported language. Use 'en' or 'ar'".
2. `POST signAssetAcknowledgement {assignmentId, signature:'data:image/png;base64,...', language?:'en'|'ar', renderedText?}` — `renderedText` should echo what was shown; mismatch → "The acknowledgement changed since you opened it. Please review the updated form and sign again" (`employeeAssetAck.repo.ts:221-225`). Signature refusals (`employeeAssetAckSignature.ts:37-94`): "A signature is required", "The signature image is too large" (~200 KB), "The signature must be a PNG image", "The signature image is empty or invalid", "The signature image is not a valid PNG", "The signature is blank - please sign before submitting". Already signed → "This acknowledgement has already been signed". Response `{id, status:'Signed', signedAt, signedByRole}`. Records IP + user agent.
3. `GET downloadAssetAcknowledgement/:acknowledgementId` → **binary PDF** (`Content-Type: application/pdf`, `attachment; filename="asset-acknowledgement-<tag>.pdf"`, `:358-360`); refusals are JSON 200 ("Acknowledgement not found", "This acknowledgement has not been signed yet"). Download is audited.
Asset return/handback by employee: no endpoint (HR sets `returnDate` via `saveAsset`).

---

## 9. File attachments (all HR entities)

Routes (`employee.ts:193-197`, controller `employeeFile.controller.ts`):
| Method + path | Body / params | Rule |
|---|---|---|
| `GET fileCatalog` | — | `{entities:[{key,labelKey,confidential,slots|null,selfParent}], maxBytes, accepted:[pdf,jpeg,png,webp,heic,tiff], storageConfigured}` (`:234-257`) |
| `POST uploadFile` | multipart: `file`, `entityType`, `parentId`, `slot?` | `canManageFiles` (parent's **edit** grant) OR self carve-out for `employeeLeave` Draft/Pending own request (`:68-79`). Max 10 MB: "Files must be 10MB or smaller". Refusals: "Unknown attachment type", "parentId is required", "Not permitted to attach files here", "file is required (multipart/form-data)". → `{id, fileName, slot}` |
| `GET getFiles/:entityType/:parentId` | — | owner looked up company-scoped ("Record not found"), then `canDownloadFiles` (`:117-145`) → `[{id,fileName,contentType,sizeBytes,uploadedAt,uploadedBy,slot?}]` |
| `GET getFileUrl/:entityType/:fileId` | — | 5-minute signed URL `{url, fileName, expiresInSeconds:300}`; not permitted reads as "File not found"; issuance audited for confidential entities (`:154-188`, repo `:181-203`) |
| `GET deleteFile/:entityType/:fileId` | — | edit grant OR self on own Draft/Pending leave (`:191-231`) |

Self-view matrix (`employeeFileAccess.ts` BINDINGS):
| entityType | parentId | self may VIEW | self may UPLOAD/DELETE | HR grant |
|---|---|---|---|---|
| employeeLeave | leave request id | ✓ | ✓ own Draft/Pending | leave view/edit |
| employeePersonal (slots identity/visa/qualification/other) | employee id | ✓ | ✗ | profile `viewSensitive` (both) |
| employeeEmployment | employee id | ✓ | ✗ | profile `viewSensitive` |
| employeePayroll | employee id | ✓ | ✗ | payroll viewPay/editPay |
| employeeAsset | assignment id | ✓ | ✗ | asset view/edit |
| employeeDisciplinary | record id | ✓ | ✗ | disciplinary view/edit |
| employeePerformance (PIP) | review id | ✓ | ✗ | performance view/edit |
| employeeTraining (certificate) | training id | ✓ | ✗ | performance view/edit |
| employeeEos | EOS id | **✗** | ✗ | eos view/edit |
Gap G-F1: employee cannot upload their own ID/visa/qualification scans or training certificates (HR must). Gap G-F2: no document-expiry (visa/passport) reminders (the legacy `EmployeeDocumentReminders` table exists in `1784000000000_employee_hr.js:273` but the documents routes were retired, `employee.ts:38-41`).

---

## 10. Attendance, schedule, shifts, off-days

**None of these endpoints has any privilege or ownership check.** They predate the HR access layer.

### 10.1 Attendance
| Method + path | Body | Behaviour |
|---|---|---|
| `POST getAttendanceList` | `{page, limit, sortBy, searchTerm, filter:{branches[], employeeId, fromDate, toDate, notClosed}}` | company-scoped list (`attendance.repo.ts:89-180`). Response `{list:[{id, branchName, employeeName, clockedIn, clockedOut, adjClockedIn, adjClockedOut, clockedInMediaUrl, clockedOutMediaUrl, adjClockedInByEmployee, adjClockedOutByEmployee, count}], count, pageCount, startIndex, lastIndex}` |
| `GET getAttendance/:id` | — | one row (`Attendances.*` + names), company-scoped via branch (`:47-86`) |
| `POST adjustEmployeeAttendance` | `{id, type:'adjClockedIn'|'adjClockedOut', adjClockedIn|adjClockedOut}` | `:440-475` |

* Any employee can list **all** company attendance; `filter.branches` from the body replaces the caller's branches (not intersected) (`:91`).
* **DEFECT D-A1 (parameter numbering):** placeholders are hard-coded `$3..$6` but values are pushed only for present filters (`:118-147`), so e.g. `filter.employeeId` without `searchTerm/fromDate/toDate` produces "bind message supplies N parameters" → generic error. Filtering by `employeeId` alone (the obvious ESS "my attendance" call) **fails** unless all earlier filters are also supplied (verified by reading; not executed).
* **DEFECT D-A2:** `adjustClocked` updates `WHERE id = $4` with **no company scope and no privilege** (`:455-470`) — any authenticated user of any tenant can rewrite any clock time by id, including their own.
* Clock-in/out itself is written by the POS socket (`src/repo/socket/attendence.socket.ts`), not by an HTTP endpoint. Gap G-A1: no ESS clock-in API; gap G-A2: no own-attendance endpoint, no correction-request workflow.
* `EffectiveAttendance` (used by payroll runs, `payrollRun.repo.ts:113-115`) is not exposed.

### 10.2 Schedule / off-days
| Method + path | Body | Notes |
|---|---|---|
| `POST getEmployeesSchedule` | `{branchId, from, to?}` | Whole branch rota: `[{employeeId, avatar, employeeName, days:[{date, shift[], employeeScheduleId, dayOff, dayOffShift:[{type, offDayId, status}]}]}]` (`employeeSchedule.repo.ts:342-513`). `branchId` from body, **not checked against company or caller** (`getBranchEmployeesRegularSchedule`/`getEmployeesDaysOff` filter by branch only, `:234-288`). Off-days shown only Pending/Approved. |
| `POST saveEmployeeSchedule` | schedule | no gate |
| `POST saveEmployeeOffDay` | `{id?, branchId, employeeId, type, from, to, description, shift?}` | create: status by `leaveAuthorityFor` (Pending if company has `hr.leave`, else Approved), `days` = calendar span, `halfDay='none'` (`:1051-1105`); conflict → "An Off Day with the Given Period Already Exists". **No gate: any employee can create Approved leave for anyone when the company lacks `hr.leave`.** Edit (`id` set): `UPDATE ... WHERE id=$6` **no company scope** and no status check (can move dates of Approved leave) (`:1108-1131`). |
| `GET getEmployeeOffDay/:offDayId` | — | **no company scope** (`:1139-1155`) |
| `POST cancelEmployeeOffDays` | see §3.9 | no gate |
| `POST saveShiftExceptions`, `POST saveAdditionalShifts` | shift data | no gate |
Can an employee read **own** schedule? Only by calling `getEmployeesSchedule` for their branch and filtering client-side (works, but returns colleagues' rota and leave types too). Gap G-S1: recommend `GET /employee/mySchedule?from&to` → `[{date, branchId, shifts[], dayOff:{type,status,offDayId}|null, holiday:{name}|null}]`.

---

## 11. End of Service (EOS)

Group **`employeeEosSecurity`**: `view | edit | complete`. **No self carve-out at all** (`employeeEos.controller.ts:26-28, 38-56`); EOS files also not self-viewable. Routes `GET eosCatalog`, `GET getEos/:employeeId` (view), `POST saveEos` (edit), `POST completeEos {employeeId}` (complete; sets `terminationDate`, revokes access for this company; blockers returned in `data` on refusal) (`employee.ts:62-65`).
ESS: the subject cannot read their own EOS, settlement, or exit interview. If a resignation workflow is wanted, there is **no "submit resignation" endpoint** (gap G-E1).

---

## 12. Notifications related to HR

| Event | Trigger | Channel | Recipients | Source |
|---|---|---|---|---|
| `employee.training.expiring` | daily cron `0 15 2 * * *`, advisory-lock 784200001; when `expiryDate - today` equals one of `reminderDays` and not yet sent (`EmployeeTrainingReminders`) | **email only** via `NotificationService` (`channel:"email"`) | subject + company admins/superAdmins + holders of `employeePerformanceSecurity.view.access=true` (both `Employees` and `CompanyEmployees` arms); people without email dropped | `src/controller/app/jobs/trainingExpiryJob.ts:59-170`, `employeeTrainingReminders.ts:66-125`, SQL `employeePerformance.sql.ts TRAININGS_DUE_REMINDER_SQL` |
| file sweep | `employeeFileSweepJob.ts` | none (deletion housekeeping) | — | — |

**Nothing else.** No notification on: leave submitted/decided/cancelled, review moved to SelfAssessment/AwaitingAcknowledgement, disciplinary issued/appeal decided, asset assigned (ack pending), payroll finalized, document expiry, access-request resolved (**UNVERIFIED** for access requests — not read). No in-app notification feed for HR. (Searched all `eventType`/`_EVENT` constants in `src`; only the training one is HR.) Push/FCM infra exists (`docs/native-push-fcm.md`, `CloudwebPushRepo.addEmployeeDevice` at login) but is not used by HR.

---

## 13. Security defects an ESS would expose (fix before launch)

| # | Defect | Where | Impact |
|---|---|---|---|
| D-L1 | Self can create leave with `status:"Approved"` | `employeeLeave.repo.ts:456-513, 697-699, 833` | approval bypass |
| D-L2 | `cancelEmployeeOffDays` ungated | `employeeSchedule.controller.ts:166-186` | cancel anyone's leave |
| D-S1 | `saveEmployeeOffDay` ungated; edit path not company-scoped, ignores status | `employeeSchedule.controller.ts:122-142`, `employeeSchedule.repo.ts:1108-1131` | create/alter leave for anyone; cross-tenant edit by id |
| D-S2 | `getEmployeeOffDay` not company-scoped | `employeeSchedule.repo.ts:1139-1155` | cross-tenant read by id |
| D-S3 | `getEmployeesSchedule` trusts body `branchId` | `employeeSchedule.repo.ts:342, 234-288` | cross-tenant rota read by branch id (**UNVERIFIED** that regular-schedule SQL lacks company filter — read only partially) |
| D-A1 | attendance list param numbering | `attendance.repo.ts:118-147` | `employeeId`-only filter errors |
| D-A2 | `adjustEmployeeAttendance` ungated & unscoped | `attendance.repo.ts:440-470` | cross-tenant clock tampering |
| D-P1 | `setNewPassword` takes `employeeId` from body, no check | `employee.repo.ts:1668-1683` | account takeover within company |
| D-P2 | `getEmployee/:id` ungated (non-sensitive) | `employee.controller.ts:157-170` | any employee reads any colleague's profile/addresses/emergency contacts (`internal` fields) |
| D-P3 | `saveEmployee` no caller authorization | `employee.controller.ts:191-217` | **UNVERIFIED** escalation (admin/privilegeId) |
| D-L3 | `leaveCatalog?employeeId=` unchecked | `employeeLeave.controller.ts:438` | reveals another person's working-day basis (low) |
| D-PF | Performance/disciplinary self-reads unfiltered | `employeePerformance.repo.ts:57-63`, disciplinary `getRecords` | draft manager feedback, PIP, HR `notes` visible to subject |

---

## 14. GAPS for a self-service portal (with closest existing endpoint and recommended shape)

Naming follows the existing style (`/v1/app/employee/<camelCase>`, GET for reads, POST for writes, HTTP-200 refusals, caller from `res.locals.user`, company from `res.locals.company.id`).

### Identity & team
| ID | Need | Closest today | Recommendation |
|---|---|---|---|
| G-ID | "Who am I" without admin | login payload `employee`; `getMyPrivileges` (no id) | `GET me` → `{employeeId, companyId, name, mediaUrl, branches[{id,name}], employment:{department, position, reportsTo}, isManager:boolean, directReportCount, privileges}` |
| G-T1 | List my direct reports | none (`getEmployeeList2` has no reportsTo filter, `employee.repo.ts:1168`; reportsTo lives in effective-dated employment records, `employmentRecord.repo.ts:87`) | `GET myTeam` → `[{employeeId, name, position, department, mediaUrl, onLeaveToday:boolean}]` using `employmentAsOf(...).reportsTo = caller` |
| G-T2 | Manager scoping for any read | disciplinary has `isDirectManagerOf` but still requires `view` (`employeeDisciplinaryAccess.ts`) | introduce a `manager` relationship check helper reused by leave/perf/attendance |

### Leave
| ID | Need | Closest | Recommendation |
|---|---|---|---|
| G-L1 | Approver inbox: all pending requests I may decide | none; only per-employee `getLeaveRequests/:employeeId` (requires `view`) | `POST getPendingLeaveRequests {scope:'team'|'all', page, limit}` → `{list:[Request + employeeName, branchName, balanceAfter], count}`; `team` = reportsTo chain, `all` = `approve` holders |
| G-L2 | Line-manager approval without HR-wide `approve` grant; multi-level chain | `decideLeaveRequest` (company-wide `approve`, single step) | allow `isDirectManagerOf(caller, request.employeeId)` to decide (configurable), keep self-block; optional 2-step (manager→HR) using existing `approvalChain` |
| G-L3 | Self cancel of Approved leave (gated) | ungated `cancelEmployeeOffDays`; `saveLeaveRequest` refuses self on Approved | `POST cancelLeaveRequest {requestId, reason}` — self (own, Pending/Approved, start in future or policy) or `edit`; reuse `cancelLeaveEntries` |
| G-L4 | My ledger | `getLeaveLedger` HR-only | add `isSelf` to `getLeaveLedger` (read-only) |
| G-L5 | Get one request | none (internal `getRequestById`) | `GET getLeaveRequest/:requestId` (self/view/approver) |
| G-L6 | Team leave calendar ("who's off") | `getEmployeesSchedule` (branch, ungated, too wide) | `POST getTeamLeaveCalendar {from,to}` → `[{employeeId,name,leaveType,startDate,endDate,status}]` limited to team/department, no reasons |
| G-L7 | Handover colleague picker for non-admins | `getEmployeeList2` (ungated today, but returns more than needed) | `GET employeePicker?search=` → `[{id,name,position}]` |
| G-L8 | Submit as one call | `saveLeaveRequest {status:'Pending'}` works | document; enforce D-L1 fix |
| G-L9 | My leave settings visibility | balance carries `unpaidThresholdDays`, `compensatory.expiryDays`; `leaveSettings` HR-only | sufficient |

### Performance / disciplinary
| ID | Need | Closest | Recommendation |
|---|---|---|---|
| G-P1 | Reviews I must conduct (as reviewer) | `getReview/:id` allows named reviewer, but no list | `GET myReviewsToConduct` → reviews where `reviewerId = caller` and status ∈ {ManagerReview, Calibration?} |
| G-P2 | Subject-safe review view | raw rows | filter for self: hide `managerFeedback`, `calibrationReason`, scores and `pip` until `AwaitingAcknowledgement` (or `Draft` entirely) |
| G-P3 | Goals self-update / competency library | goals embedded jsonb, HR-only write | `POST saveGoalProgress {reviewId, goals:[{index, achieved, comment}]}` while `SelfAssessment` |
| G-P4 | Reviewer writes without `edit` | `saveReview` requires `edit` | allow named reviewer to write `competencies`/`managerFeedback` while `ManagerReview` |
| G-D1 | Employee acknowledges a warning | `acknowledgeDisciplinary` is HR-only (`edit`) | `POST acknowledgeOwnDisciplinary {recordId}` (self) |
| G-D2 | Hide HR `notes` from subject | none | strip `notes`/`payrollImpact` for self |

### Pay / benefits / assets / EOS
| ID | Need | Closest | Recommendation |
|---|---|---|---|
| G-PAY1 | My payslips (list + detail + PDF) | `getPayrollRun/:id` (`viewPay`, whole company) | `GET myPayslips`, `GET myPayslip/:runId`, `GET myPayslipPdf/:runId` (Finalized only, own line only) — see §6.4 |
| G-PAY2 | Outstanding loans for self | `getOutstandingLoans` (viewPay only); `getLoans` (self ✓) | add `isSelf` or compute client-side from `getLoans` (`isSettled=false`, `balance`) |
| G-PAY3 | Request loan / salary advance / bank-change request | none (bank change is `editBank` only by design) | `POST requestBankChange` creating a pending HR task (never direct write) |
| G-PAY4 | Salary certificate / letter request | none | `POST requestHrLetter {type}` |
| G-B1 | My benefits | `getBenefits` (view only) | add `isSelf` read |
| G-AS1 | List my pending asset acknowledgements | `getAssets/:self` (+`ackStatus`) works | sufficient; optional `GET myPendingAcknowledgements` |
| G-E1 | Resignation request | none; EOS is HR-only | `POST submitResignation {lastWorkingDay, reason}` feeding EOS draft |

### Attendance / schedule
| ID | Need | Closest | Recommendation |
|---|---|---|---|
| G-A1 | Clock in/out from ESS | POS socket only | `POST clockIn/clockOut {branchId, geo?, photo?}` (gated by company setting) |
| G-A2 | My attendance | `getAttendanceList` (ungated, D-A1 bug) | `POST myAttendance {from,to,page,limit}` → own rows incl. `EffectiveAttendance` |
| G-A3 | Attendance correction request | `adjustEmployeeAttendance` (direct write, D-A2) | `POST requestAttendanceCorrection {attendanceId, adjClockedIn?, adjClockedOut?, reason}` + approver decide |
| G-S1 | My schedule | `getEmployeesSchedule` (branch-wide) | `GET mySchedule?from&to` (§10.2) |

### Files / notifications / profile
| ID | Need | Closest | Recommendation |
|---|---|---|---|
| G-F1 | Self-upload ID/visa/qualification/certificates | `uploadFile` (edit grant) | allow self upload to `employeePersonal`/`employeeTraining` into a "pending verification" state |
| G-F2 | Document expiry reminders | none (documents retired) | add expiry fields on `employeePersonal` slots + job like training expiry |
| G-N1 | HR notifications (leave submitted→approver, decided→subject, review stage, warning issued, asset ack pending, payslip published) | only `employee.training.expiring` email | emit events through `NotificationService` with eventTypes `employee.leave.submitted|decided|cancelled`, `employee.review.stageChanged`, `employee.disciplinary.issued`, `employee.asset.ackPending`, `employee.payslip.published`; plus an in-app feed endpoint `POST getMyNotifications` (**UNVERIFIED** whether a generic in-app feed already exists under `/v1/notification`) |
| G-PR1 | Edit my own `self`-access profile fields (nameAr, mobile, emergency contacts) | `saveEmployee` (ungated, whole record) | `POST saveMyProfile {profile:{nameAr, mobile, emergencyContacts, address?}}` whitelisting manifest `access:'self'` (+ chosen `internal`) fields |
| G-PR2 | See my own restricted fields (personalEmail, dependents, jobGrade) | `getEmployee` strips them for self | add `isSelf` to `canReadSensitiveFields` path in `getEmployeeById` |
| G-PR3 | Change my password safely | `setNewPassword` (D-P1) | `POST changeMyPassword {currentPassword, newPassword}` using `res.locals.user` |

---

## 15. Privilege groups — actions and what `isSelf` waives

All default-DENY via `hasExplicitPrivilege`; company `admin`/`superAdmin` bypass everything.

| Group | Actions | Waived for the subject (isSelf) | Never waived | Source |
|---|---|---|---|---|
| `employeeLeaveSecurity` | view, edit, approve | view (profile, requests, balance); create own request; edit/delete own Draft/Pending; upload/delete files on own Draft/Pending | ledger read, settings/multipliers, profile/type/calendar writes, approve (self-approval refused even for holders) | `employeeLeaveAccess.ts:23-103`, controller |
| `employeePerformanceSecurity` | view, edit, calibrate | view (reviews, trainings, files); self-assessment & acknowledge are **subject-only** acts (no privilege can do them) | edit, calibrate. Named reviewer gets single-review read only | `employeePerformanceAccess.ts:27-107` |
| `employeeDisciplinarySecurity` | view, edit, decideAppeal | view records; statement & appeal are subject-only | escalation view, acknowledge (HR records), decide appeal (issuer barred) | `employeeDisciplinaryAccess.ts` |
| `employeePayrollSecurity` | viewPay, editPay, viewBank, editBank | viewPay for getPayroll/history/gosiExemptions/loans/payroll files; viewBank read | outstanding loans, payroll runs (no subject path), all writes, **editBank never** | `employeePayrollAccess.ts`, `payrollRun.controller.ts:13-16` |
| `employeeBenefitSecurity` | view, edit | **nothing** | all | `employeeBenefit.controller.ts:24-25` |
| `employeeAssetSecurity` | view, edit, sign | view (assets, open assets, single, ack, PDF); sign own ack (role `self`) | edit | `employeeAssetAccess.ts` |
| `employeeEosSecurity` | view, edit, complete | **nothing** (subject cannot read) | all | `employeeEos.controller.ts:26-28` |
| `employeeProfileSecurity` | viewSensitive | **nothing** (self sees own record stripped) | restricted/confidential fields; personal/employment file *edit* | `employeeSensitiveFields.ts:29-70`, `employeeProfileFileAccess.ts` |
| GOSI settings (`employeeGosiAccess.ts`) | **UNVERIFIED** names | n/a (company config) | — | `employee.ts:72-81` |
| (none) | — | Attendance, schedule, off-days, holiday reads, catalogs, `getEmployee`, `requestAccess`, `getMyPrivileges` are ungated | — | §10, §2 |

---

## 16. Data tables an ESS will touch (for direct-DB reporting only; prefer the API)

| Table | Holds | Tenancy column |
|---|---|---|
| `EmployeeOffDays` | leave requests + board off-days (`type,status,from,to,halfDay,days,description,handoverToEmployeeId,approvalChain,decidedBy,decidedAt,decisionComment,branchId`) | `companyId` (legacy rows may rely on branch) |
| `EmployeeLeaveProfiles` | per-employee entitlement | `companyId` |
| `LeaveBalanceTransactions` | ledger | `companyId` (**UNVERIFIED** column name) |
| `HolidayCalendars`, `HolidayCalendarDays`, `HolidayCalendarBranches` | holidays | `companyId` |
| `EmployeePerformanceReviews`, `EmployeeTrainings`, `EmployeeTrainingReminders` | performance | `companyId` |
| `EmployeeDisciplinaryRecords` | warnings | `companyId` |
| `EmployeePayrollProfiles`, `EmployeeBankDetails`, `EmployeeLoans` | pay | `companyId` |
| `PayrollRuns`, `PayrollRunLines` | payslips | `companyId` |
| `EmployeeAssetAssignments`, `EmployeeAssetAcknowledgements` | assets | `companyId` |
| `Employee*Files` (`EmployeePersonalFiles`, `EmployeePayrollFiles`, …) | attachments (S3 keys) | `companyId` |
| `Attendances` (+ view `EffectiveAttendance`) | clock records | via `branchId → Branches.companyId` |
| `EmployeeAudit` | audit trail for every HR write | — |

Migrations: `1784000000000_employee_hr.js` (core HR tables, EmployeeOffDays leave columns `:2046-2211`), `1791936000000_hr_leave_payroll_gosi.js` (payroll runs `:255-321`, tax-field drop `:1091-1103`, leave ledger/settings/GOSI — details **UNVERIFIED** beyond those ranges), `1792022400000_employee_profile_files.js`, `1792108800000_employee_asset_acknowledgements.js`, `1784100000000_employee_commissions.js`, `1784200000001_employee_tips.js` (commission/tips — not audited for self-access).

---

## 17. Doc staleness found (docs/hr-api-reference.md, Aug 2026)

1. §10.6 tax fields — **removed** by migration (`1791936000000…:1091-1103`).
2. §11b "Rest days — a company setting" and `leaveCatalog.restDays/restDaysAreDefault` — **replaced** by schedule-derived basis and `suggestionUsesAssumedRestDays` (`employeeLeaveTypes.ts:363-396`, `workingCalendar.ts`).
3. §1.6 numerics-as-strings list — payroll `basicSalary/grossSalary/recurringDeductions/netBeforeStatutory`, loan `amount/repaidAmount/instalment/balance`, leave request `days` and all balance figures, `calibratedScore` are now **numbers** (converted in decorators). Still strings: leave-profile numerics, asset `value`, training `cost`, benefit retirement rates, ledger is `::float` (number).
4. Payroll runs, GOSI settings/exemptions, leave ledger/settings/rate multipliers, holiday-calendar schedule layer, `cancelEmployeeOffDays`, asset acknowledgement, profile files are newer than or only partly covered by that reference — use this spec.
5. §1.5 table row "Documents" — module retired (`employee.ts:38-41`).

---

# PART 2

> **Architecture note:** this part describes the *existing* InvoCloudBack. Under the final architecture (Part 0 §0.1) the ESS is a separate backend + frontend; read "exists" as "behaviour to reproduce" and "recommended endpoint" as "ESS backend endpoint to build". Where it says "use the API, not SQL" (Part 2 §3.2), that is reversed: the ESS backend owns its SQL and must re-implement tenancy/isSelf/privileges.

# Employee Self-Service Portal — Backend & Platform Spec

**Scope.** What a *second* client (a new employee self-service portal) must know to run against the **same**
Postgres database and the **same** InvoCloudBack API as the back-office portal (invo-portal2).

**Sources read (2026-12-01).**
- Backend: `D:\Projects\InvoCloudBack` @ `feature/new-project` (Node/Express/TS, `pg`, `node-pg-migrate` 7.9).
- Back-office client: `D:\Users\Invo\Downloads\angular-customizer\invo-portal2` (Angular standalone/signals).
- Live catalog: a **read-only** `information_schema` / `pg_constraint` / `pg_indexes` dump of the dev database that
  `InvoCloudBack/.env.local` (`DataBaseUrl`) points at (session set `READ ONLY`; no writes). Column lists in §3
  come from that dump, cross-checked against the migrations named.
- `docs/hr-api-reference.md` was used only as a pointer; every claim below was re-read in code.

**Legend.** `path:line` = read in source. **[catalog]** = observed in the live dev DB catalog.
**UNVERIFIED** = inferred, not executed or not traced end-to-end.

---

## 0. TL;DR — the decisions this spec forces

1. **Use the existing API, not the database.** All HR authorisation (default-deny grants, `isSelf` carve-outs,
   sensitive-field stripping, audit rows, computed fields) lives in controllers/repos, not in the DB. A portal that
   reads tables directly re-implements and inevitably diverges from them. Shared DB ⇒ shared backend.
2. **Auth = the same `/v1/app/login` JWT.** Access token in header `api-auth` (no `Bearer`), refresh token in an
   httpOnly cookie named `refreshToken` on the **API host**. Login must send a `device` object or refresh will
   never work (§1.4).
3. **Every self-service employee needs: an email + password on `Employees`, and at least one branch grant**
   (non-empty `branches` jsonb) in the selected company — otherwise every `/v1/app/*` call is a 401
   "Unauthorized User Has No Access On Any Branches" (`src/controller/app/auth.controller.ts:361-363`).
4. **Always check `success`, never just the HTTP status.** Refusals and validation errors are HTTP 200 with
   `{success:false,msg}` (`src/middlewear/errorHandler.ts:21`).
5. **HR endpoints are default-DENY with `isSelf` carve-outs**; the back-office `PrivilegeService.check()` is
   default-ALLOW. Port `hasHrGrant` semantics, not `check()`.
6. **Feature flags (`hr.leave`, `hr.payroll`, …) are enforced only in the UI.** The API does not check them for
   HR reads/writes (only `hr.leave` changes leave *authority*). The portal must gate on them itself.
7. **Gaps that need NEW endpoints** for a real self-service portal (§1.13): own payslips (`PayrollRuns` lines are
   `viewPay`-only), own sensitive profile fields (stripped even for self), own attendance (list is branch-wide,
   not self-scoped), own benefits (no self carve-out), own schedule (UNVERIFIED gating).
8. **Never edit an applied migration; never apply DDL by hand** — add a new timestamped file (§3.0).

---

## 1. Authentication & identity

### 1.1 Endpoint inventory (all under `/v1/app/`, router `src/routes/v1/app/index.ts`)

| Method | Path | Auth | Handler | Purpose |
|---|---|---|---|---|
| POST | `login` | none | `AuthController.login` (`index.ts:66`) | email+password login |
| POST | `refreshToken` | cookie `refreshToken` | `AuthController.refreshToken` (`index.ts:75`) | new access token, rotates cookie |
| PUT | `logout` | header and/or cookie | `AuthController.logOut` (`index.ts:122`) | revokes the device session |
| POST | `acceptTermAndConditions` | header `pending-token` | `index.ts:123` | finish login when `TERMS_REQUIRED` |
| POST | `set2FA` | `api-auth` (temp or full token) | `index.ts:69` | enable/disable TOTP 2FA |
| POST | `validate2FaCode` | `api-auth` = temporaryAccessToken | `index.ts:70` | 2FA step of login |
| GET | `reset2fa` | temp/full token | `index.ts:71` | reset TOTP |
| POST | `validateOTP` | temp/full token | `index.ts:72` | email-OTP step |
| GET | `validateEmail/:email/:token` | token in URL | `index.ts:68` | confirm email (prereq for 2FA) |
| POST | `resetPassword` | none | `index.ts:57` | "forgot password": emails 6-digit OTP |
| POST | `checkOTP` | none | `index.ts:56` | verify OTP (sessionId+OTP) |
| POST | `setNewPassword` | none | `index.ts:58` → `AuthController.setNewPassword2` | set password with sessionId+OTP |
| GET | `checkLoggedInToken` | full | `index.ts:127` | compares token to a Redis key (legacy single-session check) |
| GET | `employee/getMyPrivileges` | full | `employee.ts:33` | caller's own privilege tree + admin flags |
| GET | `company/getCompanySetting` | full | `company.ts:24` | company prefs incl. `features[]` |
| GET | `company/getCompaniesList` | full | `company.ts:27` → `companyEmployeeRepo.getCompanyList` | companies the caller can switch to |
| GET | `employee/getCompanyList` | full | `employee.ts:243` | same repo call as above (duplicate) |
| GET | `company/switchCompnay/:companyId` | full | `company.ts:26` (typo is the real path) | re-issue tokens for another company |
| GET | `sessions/sessionList` | full | `sessions.ts:8` | caller's devices/sessions |
| PUT | `sessions/revokeSession/:deviceId` | full | `sessions.ts:7` | revoke one device |
| POST | `employee/setNewPassword` | full | `employee.ts:31` | **admin** sets a password for `employeeId` in own company (not self-service) |

Routes above `router.use(AuthController.authintcate)` (`index.ts:124`) are public; everything mounted after it
(`/employee`, `/company`, `/push`, `/sessions`, …, `index.ts:135-164`) requires a valid access token.

### 1.2 Login — `POST /v1/app/login`

Request (as the back-office sends it, `core/auth/auth.service.ts:106-117`):
```json
{ "email": "a@b.com", "password": "…", "rememberMe": false,
  "device": { "deviceId": "<stable uuid per browser>", "deviceName": "Chrome on Windows",
              "platform": "web", "appVersion": "…", "userAgent": "…" } }
```
Server (`src/repo/app/auth.repo.ts:32-228`):
- Email is trimmed, whitespace removed, matched `LOWER(email)=LOWER($1) AND password=$2` where `$2` is
  `HashingALgorithm.hashPassword(password)` (`auth.repo.ts:72-80`, `:811-822`; salt env `HASHING_SALT`). No
  unique index on `Employees.email` [catalog] — uniqueness is application-level only; login takes `rows[0]`.
- Lockout in Redis: keys `faildAttempt<email>` (60 s TTL) and `lock<email>` (30 s); 3rd attempt locks
  (`auth.repo.ts:45-63`, `:825-925`). Note the counter is only written on paths that are effectively unreachable
  (a wrong password returns at `:209-212` without incrementing) — **brute-force protection is weaker than it
  reads** (UNVERIFIED at runtime).
- Branching on `Employees.apply2fa` and terms-of-service:
  - Terms pending (only when 2FA off): `200 {success:true,data:{code:"TERMS_REQUIRED",pendingLoginToken,terms:{version,title,content_md,published_at}}}` (`:101-123`). Client then calls `acceptTermAndConditions` with header `pending-token`.
  - `apply2fa === true`: `200 {success:true,msg:"Enter 2FA code",data:{apply2fa:true,employeeId,temporaryAccessToken}}` (`:131-136`).
  - Otherwise: loads `EmployeeRepo.getEmployeeLoginData(employeeId)`, upserts `EmployeeDevices` when `device`
    given, signs tokens, inserts `EmployeeSessions` row, publishes `newLogIn` event; returns
    `200 {success:true,msg:"",data:{apply2fa:false,accessToken,employee}}` (`:145-189`).
- The controller moves `refreshToken` from the body into the cookie and deletes it from the body
  (`auth.controller.ts:42-65`). Failure ⇒ **HTTP 401** with the `ResponseData` body (`:58`).

`data.employee` shape (`src/repo/admin/employee.repo.ts:2402-2562`): `name, privileges (jsonb tree, with active
access-request grants overlaid), id, companyId, privilegeId, companyGroupId, dashBoardOptions, resetPasswordDate,
country, companyName, features (Companies.features), mediaId, mediaUrl, admin (bool), superAdmin (bool)`.
**`employee.id` is the caller's own `employeeId`** — the only identity a self-service client needs to pass to
`…/:employeeId` endpoints.

Which company is chosen at login: the home company (`Employees.companyId`) **if** the person has branches there
(or is superAdmin); otherwise the first `CompanyEmployees` row with branches — `UNION ALL … LIMIT 1`
(`employee.repo.ts:2402-2452`). The query requires `branches != '[]'` (`:2423`, `:2450`), so an employee without
any branch grant gets no token at all.

### 1.3 Tokens

| Token | Algorithm/secret | Lifetime (env) | Where it lives |
|---|---|---|---|
| access | HS256 `ACCESS_TOKEN_SECRET` | `ACCESS_TOKEN_MAXAGE` (`.env`: `7d`; `.env.local`: `60d`) | client storage; sent as header `api-auth` |
| refresh | `REFRESH_TOKEN_SECRET` | `REFRESH_TOKEN_MAXAGE` (default `3d`) / `REFRESH_TOKEN_MAXAGE_REMEMBERME` (default `7d`) | httpOnly cookie `refreshToken` |
| temporary (2FA) | `TEMPORARY_ACCESS_TOKEN_SECRET` | `TEMPORARY_ACCESS_TOKEN_MAXAGE` (`1H`) | returned in body |
| pending-login (T&C) | `Helper.signPendingLoginToken` (`.env.local` has `JWT_PENDING_SECRET`, `PENDING_TTL_SECONDS`) — UNVERIFIED which | header `pending-token` |

Signing: `CompanyRepo.getToken` (`src/repo/admin/company.repo.ts:954-970`). **Payload = the `data` object**
(`employee.repo.ts:2526-2537`) plus `deviceId`:
```json
{ "employeeId": "…", "companyId": "…", "deviceId": "<EmployeeDevices.id>",
  "company": { "id": "…", "country": "Bahrain", "afterDecimal": 3, "timeOffset": "+03:00",
               "name": "…", "features": ["hr.leave", "…"] },
  "iat": 0, "exp": 0 }
```
There are **no role/admin/branch claims in the JWT**; those are looked up per request. Access tokens are
**stateless**: `authintcate` only verifies the signature (session check commented out,
`auth.controller.ts:328-333`), so revoking a session or logging out does **not** invalidate an outstanding
access token until it expires (7–60 days). Plan the portal's threat model accordingly.

### 1.4 Refresh, device sessions, logout

- `POST refreshToken` reads **only the cookie** (`auth.controller.ts:550-570`); body is ignored. Server verifies
  it, then requires a live row: `EmployeeDevices d JOIN EmployeeSessions s … WHERE d.employee_id=$1 AND d.id=$2
  AND NOT s.is_revoked AND expires_at>now()` (`src/controller/app/user_session_repo.ts:118-140`). It re-reads
  login data **for the companyId inside the refresh token** (`auth.repo.ts:782`) — company selection survives
  refresh — and issues a new pair with the *same* refresh lifetime (sliding session, `auth.repo.ts:784-786`).
  Response: `{success:true,data:{accessToken}}`; failure **HTTP 403** (body is the string `"Unauthorized"` when
  the cookie is missing).
- **Login without `device` ⇒ no `EmployeeSessions` row ⇒ every refresh fails.** The back-office generates a
  stable per-browser UUID in `localStorage['invo_device_id']` (`features/login/utils/device-info.util.ts`).
- Cookie flags (`auth.controller.ts:123-136`): `httpOnly`, `secure` unless `NODE_ENV=local`, `sameSite`
  `strict` (prod) / `lax` (local), `maxAge` = refresh token remaining life. No `domain`/`path` set ⇒ host-only
  cookie on the **API host**.
- **Shared-cookie hazard (important for a second portal).** The cookie belongs to the API host, not to the
  front-end origin. If the self-service portal and the back-office run in the same browser against the same API
  host, the **last login/switch/refresh in either app overwrites the single `refreshToken` cookie**; the other app's
  next refresh then mints a token for the *other app's* device and *selected company*, and a logout in one app
  revokes the session the other app is using (logout decodes the cookie, `user_session_repo.ts:143-170`).
  Mitigations: serve the portal's API through a different host name (separate cookie jar), or accept and document
  it. UNVERIFIED in a browser.
- `PUT logout`: sends cookie + `api-auth`; marks `EmployeeSessions.is_revoked=true` for `(employeeId,deviceId)`
  decoded (not verified) from the token (`user_session_repo.ts:143-170`).
- Client-side, invo-portal2 refreshes proactively 30 s before expiry, serialises refresh across tabs with a Web
  Lock `invo_auth_refresh`, retries a 401 exactly once, never replays `FormData` bodies
  (`core/auth/auth.service.ts:27-449`, `core/interceptors/auth.interceptor.ts:54-151`). Reuse this logic.

### 1.5 What the auth middleware puts in `res.locals`

`AuthController.authintcate` (`auth.controller.ts:312-376`):

| `res.locals` key | Value | Source |
|---|---|---|
| `user` | caller's `employeeId` | JWT |
| `email` | caller's email | DB |
| `company` | `{id,country,afterDecimal,timeOffset,name,features}` | **JWT** (snapshot at sign time) |
| `companyId` | company id | JWT |
| `branches` | `string[]` branch ids the caller may use in that company | DB (`EmployeeRepo.getEmployeeEmail(employeeId, companyId)`, `employee.repo.ts:1926-2039`): all branches if `superAdmin`, else those listed in `Employees.branches` (home) or `CompanyEmployees.branches` (invited) |

Then `authinticateBranches` (`auth.controller.ts:645-676`) **silently rewrites** `req.body.branchId` to `null` and
`req.body.filter.branches` to the intersection when the client asks for branches it doesn't hold.

There is **no** `isAdmin`/`superAdmin`/`privileges` in `res.locals`; each HR helper loads them per request via
`loadPrivilegeContext` (§1.10). `res.locals.privileges` is only set by the blog middleware
(`src/middlewear/blog/requirePrivilege.ts:34`); `PermissionMiddleware.checkPermission`
(`src/middlewear/privilegeMiddleWear.ts`) reads it but is mounted on **zero** routes (grep).

Note `res.locals.company.features` comes from the token, so a feature switched on after sign-in is not visible to
server code reading `res.locals` until the next refresh/switch; `CompanyRepo.isFeatureEnabled` instead reads the
DB with a 30-min Redis cache `company_<id>_features` (`company.repo.ts:2624-2654`).

### 1.6 Multi-company: home company vs invited company

- **Identity is one row in `Employees`** (email, password, passCode, 2FA secret, `companyId` = *home* company).
  Additional companies are rows in **`CompanyEmployees`** (`employeeId`,`companyId` unique) carrying the
  per-company role (`privilegeId`), flags (`admin`,`superAdmin`,`user`), `branches`, `dashBoardOptions`,
  `inventionStartAt/EndAt` ("invitation" window) [catalog].
- **List switchable companies**: `GET company/getCompaniesList` (≡ `GET employee/getCompanyList`) →
  `companyEmployeeRepo.getCompanyList` (`src/repo/admin/companyEmployees.repo.ts:813-…`): home company +
  invited companies whose invitation window is open, whose `branches != '[]'`, and that have a branch with
  `endSubscriptionDate > now()`. For super admins also returns `hasGrant`. Response items `{id,name,mediaUrl}`.
- **Switch**: `GET company/switchCompnay/:companyId` (`src/controller/admin/company.controller.ts:286-349`):
  builds a new token payload for the target company, keeps the refresh lifetime, inserts a session row, sets the
  cookie; returns `{success:true,data:{company,accessToken,employee}}` where `employee` is an **array** of rows
  from `getSwitchEmployeeData` (`companyEmployees.repo.ts:290-344`) — the back-office normalises arrays
  (`auth.service.ts:174`). After switching, the client must re-fetch `company/getCompanySetting` and
  `employee/getMyPrivileges`.
  - **Finding:** `switchCompany` does **not** verify membership before signing (it returns `{}` when no row
    matches, `companyEmployees.repo.ts:341-345`). The effective guard is the next request's `authintcate`, which
    401s because the caller has no branches there. A token for a foreign company is still minted. UNVERIFIED
    whether any route mounted *before* `authintcate` would accept it.
- **Invite management** (back-office only): `POST employee/getEmployeeByEmail`, `POST employee/saveInvitedEmployee`
  (`companyEmployeeRepo.saveEmployeeCompany`, company from `res.locals`), `GET employee/getCompanyEmployee/:companyId/:employeeId`
  (**companyId taken from the URL**, no privilege check in the controller, `employee.controller.ts:462-479` —
  a self-service portal must not expose it).
- HR data has **no invited-company arm**: every HR row is keyed `(employeeId, companyId)` and belongs to the
  company that recorded it. `EMPLOYEE_BY_ID_SQL` returns `isHrDataOwner=true` only for the home-company arm
  (`src/modules/hr/repo/employee.sql.ts:26-99`), and `employment`/`profile` are only honoured for the home
  company (`employee.repo.ts:1330-1349`).

### 1.7 Password, OTP, 2FA, passcode

- **Forgot password (unauthenticated)** — `POST resetPassword {email}` → `EmployeeRepo.checkEmployeeEmail`
  (`employee.repo.ts:1845-1883`) stores the employee in Redis under `Employee<sessionId>` (TTL value passed is
  `2*24*60*60*1000` — UNVERIFIED whether the Redis wrapper treats it as seconds or ms), emails a 6-digit OTP via
  SES from `<companySlug>@invopos.co`, stores it 5 min under `Employee_OTP<sessionId>`
  (`:1716-1785`). Response `{success,data:Employee incl. sessionId}`. Then `POST checkOTP {sessionId,OTP}` and
  `POST setNewPassword {sessionId,OTP,password}` (`:1786-1814`, `:1888-1922`).
  - **Finding:** `setNewPassword2` runs `UPDATE "Employees" SET password=$2 WHERE email=$1` — **every row with
    that email** (no company filter) (`employee.repo.ts:1901-1904`). Consistent with "one identity", but if
    duplicate-email rows exist they all change.
- **Admin sets someone's password** — `POST employee/setNewPassword {employeeId,password}` (authenticated),
  scoped `WHERE id=$3 AND "companyId"=$4` and stamps `resetPasswordDate` (`employee.repo.ts:1668-1690`).
  No privilege check in the controller (`employee.controller.ts:340-351`) — do not surface it in self-service.
- **Change own password while signed in** — no dedicated endpoint found; `POST company/validatePassword`
  (`company.ts:31`) only checks the current password. A self-service "change password" needs either the OTP flow
  above or a **new endpoint**.
- **2FA (TOTP via speakeasy)** — `Employees.apply2fa` (null = never asked, false = off, true = on) and
  `Employees.employeeTOTP` jsonb (base32 secret). `set2FA {apply2fa, code}` requires a validated email
  (`isEmailValidated`), returns QR on enable (`auth.repo.ts:991-1148`). `validate2FaCode {code}` with header
  `api-auth: <temporaryAccessToken>` completes login and sets the cookie.
  - **Finding (likely defect, UNVERIFIED at runtime):** `AuthController.validate2FCode` calls
    `AuthRepo.validate2FCode(data.code, employeeId)` (`auth.controller.ts:143`) but the repo signature is
    `(req, employeeId)` and reads `req.body.code` (`auth.repo.ts:1312-1318`); passing a string makes
    `req.body` undefined. Test the 2FA login path before relying on it.
- **POS passcode** — `Employees.passCode` is POS-only (unique per company, `employee.repo.ts:140-170`); it is a
  property of the shared identity row and is **not** a web credential. Never expose or change it from the portal.

### 1.8 How a non-admin learns their own id and privileges

- Own `employeeId`: `data.employee.id` from login/switch (also `employeeId` in the JWT payload).
- Own privileges: `GET employee/getMyPrivileges` (`employee.controller.ts:364-373`) — **no admin gate** —
  returns `{success:true,data:{privileges:<tree|null>,admin:boolean,superAdmin:boolean}}`, built exactly like
  login (role tree from `EmployeePrivileges` via `CompanyEmployees.privilegeId`/`Employees.privilegeId`, plus
  active access-request grants overlaid by `AccessRequestRepo.applyGrants`). The back-office refreshes it at most
  once a minute and before denying a route (`auth.service.ts:119-160`, `core/guards/privilege.guard.ts:42-55`).
- Asking for more access: `POST employee/requestAccess {permissionPath,module,page,attemptedUrl}` →
  `AccessRequests` row (pending), resolved by an admin via `resolveAccessRequest` (time-boxed by `grantedUntil`).

### 1.9 The privilege document

Stored as jsonb in `EmployeePrivileges.privileges` (one row per role, per company; `systemKey` marks protected
`SUPER_ADMIN`/`OWNER` roles, `src/repo/admin/EmployeePrivilege.repo.ts:14-27`, unique `(companyId,systemKey)`
[catalog]). Shape (same as `src/Storge/employeePrivileges/Privileges.json`):
```json
{
  "employeeLeaveSecurity": {
    "name": "Employee Leave Security", "access": null, "securityType": "cloud", "securityGroup": "employee",
    "actions": {
      "view":    { "name": "View Leave and Balances",              "access": true,  "securityType": "cloud" },
      "edit":    { "name": "Edit Leave Entitlements and Requests", "access": false, "securityType": "cloud" },
      "approve": { "name": "Approve or Reject Leave",              "access": null,  "securityType": "cloud" }
    }
  },
  "invoiceSecurity": { "name": "Invoice Security", "actions": { "add": {"name":"…","access":false}, "…": {} } }
}
```
- `src/Storge/employeePrivileges/Privileges.json` holds only 12 legacy groups and is **not referenced by any
  code** (grep). The canonical catalogue of groups/actions is the front-end registry
  `invo-portal2/src/app/core/auth/privileges/definitions/registry.ts:160` (`SECURITY_DEFINITIONS`), built from
  `PrivilegeSetting` (`models/privilege-setting.model.ts`: `name, access: boolean|null, securityType
  'cloud'|'POS'|'common', securityGroup?, actions`). The role editor saves whatever tree the client posts
  (`POST employee/saveEmployeePrivilege`; validation only requires non-empty object + name,
  `EmployeePrivilege.repo.ts:36-44`).
- HR groups and actions — **pinned by contract tests on both sides**
  (`src/modules/hr/repo/hrPrivilegeContract.test.ts:37-44`; `definitions/hr-privilege-contract.spec.ts`):

| Group | Actions | Server helper |
|---|---|---|
| `employeeProfileSecurity` | `viewSensitive` | `modules/hr/repo/employeeSensitiveFields.ts:60-70` |
| `employeeAssetSecurity` | `view`,`edit`,`sign` | `employeeAssetAccess.ts:30` |
| `employeeBenefitSecurity` | `view`,`edit` | `employeeBenefitAccess.ts:36` |
| `employeeEosSecurity` | `view`,`edit`,`complete` | `employeeEosAccess.ts:52` |
| `employeeDisciplinarySecurity` | `view`,`edit`,`decideAppeal` | `employeeDisciplinaryAccess.ts:25` |
| `employeePerformanceSecurity` | `view`,`edit`,`calibrate` | `employeePerformanceAccess.ts:27` |
| `employeeLeaveSecurity` | `view`,`edit`,`approve` | `employeeLeaveAccess.ts:23-31` |
| `employeePayrollSecurity` | `viewPay`,`editPay`,`viewBank`,`editBank` | `employeePayrollAccess.ts:47` |
| `employeeGosiSecurity` | `view`,`edit` (not in the contract test) | `employeeGosiAccess.ts:31-35` |

Non-HR employee groups that exist in the registry: `employeeSecurity` (`add`,`view`), `employeeScheduleSecurity`,
`employeeAttendenceSecurity`, `employeeInvitationSecurity`, `employeePayoutSecurity` — these use the default-ALLOW
semantics and are mostly enforced client-side only.

### 1.10 Server-side enforcement

`src/middlewear/privilege/privilegeContext.ts`:
- `loadPrivilegeContext(employeeId, companyId)` (`:29-66`): prefers `CompanyEmployees` for that company
  (`superAdmin||admin` ⇒ `isAdmin`), else falls back to the `Employees` row **by id only** (not filtered by
  company). Grants from approved `AccessRequests` are overlaid.
  - **Finding:** if an invited `CompanyEmployees` row exists but has `privilegeId` NULL and no admin flag, the
    fallback reads the person's *home* `Employees` row — a home-company admin then counts as admin in the
    invited company. UNVERIFIED whether data like that exists.
- `hasPrivilege(tree, group, action)` (`:83-90`) — **default-ALLOW**: no tree, missing group or missing action ⇒
  true; only `access:false` denies. Used by non-HR features (blog etc.).
- `hasExplicitPrivilege(tree, group, action)` (`:99-102`) — **default-DENY**: only `access === true` grants.
  Every HR helper uses it, and admins/super admins short-circuit to true (e.g. `employeeLeaveAccess.ts:33-44`).
- Pattern in HR controllers: `allowed = isSelf(callerId, subjectEmployeeId) || await canViewX(callerId, companyId)`;
  denial = `res.send(new ResponseData(false,"Not permitted to …",null))` (HTTP 200).

### 1.11 Front-end consumption (invo-portal2)

- `PrivilegeService` (`core/auth/privileges/privilege.service.ts`): `setPrivileges` from `employee.privileges`;
  `check("group.actions.x")` / `check("group.access")` is **default-ALLOW** (`:84-117`); super admin bypass.
  `loadPrivileges()` calls `employee/getPrivilegesFile`, which **does not exist** on the backend (dead code).
- `privilegeGuard` (`core/guards/privilege.guard.ts`): route `data.permissionPath`, refreshes stale trees via
  `getMyPrivileges` before denying, redirects to `/403`.
- HR uses a separate explicit-grant check `hasHrGrant(privileges, group, action)` =
  `privileges?.[group]?.actions?.[action]?.access === true` with admin/superAdmin bypass
  (`features/employees/hr-privilege.ts`). **The self-service portal should use only this semantics** for HR.

### 1.12 Feature flags (company plan features)

- Storage: `Companies.features` jsonb **array of strings**; matched case-insensitively
  (`CompanyRepo.isFeatureEnabled`, `company.repo.ts:2624-2654`; client `core/auth/feature.service.ts:9-12`).
- Written only by the separate admin portal (`invoAdminProtal`, per `employee-feature-flags.ts` header); no
  endpoint in `/v1/app` changes them.
- Exposed to the client three ways: `data.employee.features` at login; `company.features` inside the JWT;
  and — authoritative — `GET company/getCompanySetting` → `data.features` (Redis-cached per company,
  `company.controller.ts:173-193`), which `CompanyService.loadSettings()` pushes into `FeatureService`
  (`core/auth/company.service.ts:72-123`).
- HR keys (`invo-portal2/src/app/features/employees/employee-feature-flags.ts`): `hr.profile`, `hr.assets`,
  `hr.leave`, `hr.performance`, `hr.disciplinary`, `hr.payroll`, `hr.benefits`, `hr.eos`. A bare `hr` key is
  deliberately **meaningless**. Dev-only override `localStorage['ff.<key>']='1'` (ignored in production).
- **Server enforcement:** only `hr.leave` is read server-side, by `leaveAuthorityFor` (`modules/hr/repo/leaveAuthority.ts:29-56`):
  with `hr.leave` on, leave raised from the schedule board is created `Pending` (HR approves); without it the
  board's entry is `Approved`. No HR controller rejects a call because a feature is off (grep:
  `isFeatureEnabled` appears in no HR controller). The portal must hide disabled modules itself.

### 1.13 What an ordinary employee can do *today* through the API (self-service matrix)

| Module | Read own | Write own | Evidence | Self-service gap |
|---|---|---|---|---|
| Profile (`GET employee/getEmployee/:id`) | yes — **any** authenticated user can read **any** colleague in the company; sensitive groups stripped unless `viewSensitive` (also for self) | via `saveEmployee` only (admin form) | `employee.controller.ts:157-170`, `employee.repo.ts:1351-1360` | **own sensitive fields hidden from self**; no self-edit endpoint; colleague records readable |
| Leave requests/balance/profile | yes | create/edit own while `Draft`/`Pending`; cancel; cannot approve own | `employeeLeave.controller.ts:52,258,283,312-349`; `employeeLeaveAccess.ts:96-104` | ledger (`getLeaveLedger`) and `leaveSettings` need `view` |
| Leave catalog, holiday calendars | yes (ungated) | – | `employeeLeave.controller.ts:417+`, `holidayCalendar.controller.ts:36,87` | – |
| Assets + acknowledgement | yes | sign own acknowledgement | `employeeAsset.controller.ts:53,80,109,208,322` | – |
| Performance reviews/trainings | yes | `saveSelfAssessment`, `acknowledgeReview` | `employeePerformance.controller.ts:43,69,235` | – |
| Disciplinary | yes | own statement, acknowledge, appeal | `employeeDisciplinary.controller.ts:49` | – |
| Payroll profile/history/loans | yes | no | `employeePayroll.controller.ts:55,75,140,269` | – |
| Bank details | yes | **never** (`editBank` only) | `employeePayroll.controller.ts:218` | change request flow would be new |
| Payslips (`PayrollRuns`/`PayrollRunLines`) | **no** — `viewPay` only, no `isSelf` | no | `payrollRun.controller.ts:19-35` | **NEW endpoint needed** (e.g. own lines of finalized runs) |
| Benefits | **no** self carve-out | no | `employeeBenefit.controller.ts:25,44` | NEW endpoint or policy change |
| End of Service | **no** (deliberate) | no | `employeeEos` access header | by design |
| Files | view own on every entity except EOS; upload/delete own only on `employeeLeave` | | `employeeFileAccess.ts:48-106,126-185` | – |
| Attendance | `POST employee/getAttendanceList` — **no privilege gate, branch-scoped, all employees in caller's branches** | clock-in is a POS/terminal function | `attendance.controller.ts:38-49` | **NEW self-scoped endpoint needed** (privacy) |
| Schedule / off days | `POST employee/getEmployeesSchedule` | `saveEmployeeOffDay` | `employee.ts:216-223` | gating UNVERIFIED (not traced) |
| Sessions/devices | yes | revoke own | `sessions.ts:7-8` | – |

---

## 2. Transport, envelope, files, realtime

### 2.1 Base URL & environments

- API root: `https://<host>/v1/app/` (mount chain `routes/index.ts:184` → `routes/v1/index.ts:61` →
  `routes/v1/app/index.ts`). Health: `GET /_status`. Backend listens on `PORT` (default **3001**,
  `src/app.ts:118`, `:204`).
- invo-portal2 resolves URLs **at runtime** from `window.location.hostname` (`src/environments/environment.ts`):
  tiers `local` (localhost/RFC1918), `dev` (`*.dev.invopos.*`), `test`, `production`. Defaults
  `https://devback.invopos.co/v1/app/` (both tiers; prod is currently the dev backend, verify before go-live),
  socket root without `/v1/app`. Overrides come from `.env`/`.env.local` keys `DEV_BACKEND_URL`,
  `DEV_SOCKET_URL`, `PROD_*` (also `*_DASHBOARD_URL`, `*_WEBSITE_URL`) compiled by `scripts/apply-env.mjs` into the
  gitignored `environment.generated.ts` on every `npm start|build|test|install`.
- **No dev proxy.** There is no `proxy.conf*` and no `proxyConfig` in `angular.json`; the dev server
  (`ng serve --host 0.0.0.0 --port 4700`, `package.json:8`) calls the backend cross-origin directly
  (e.g. `DEV_BACKEND_URL=http://10.2.2.89:3001/v1/app/`, `example.env.local`). Wire the new portal the same way
  (different port, e.g. 4800).

### 2.2 CORS, cookies, body limits

- CORS (`src/app.ts:256-263`, `:278`): **reflects any origin**, `credentials:true`,
  `exposedHeaders:['Content-Disposition']`. No allow-list to update for a new portal.
- Client must send `withCredentials: true` on every request (the back-office interceptor does,
  `auth.interceptor.ts:66`) so the refresh cookie flows. With `sameSite=strict` in prod, the portal's origin
  must be **same-site** with the API host (e.g. `*.invopos.co`) or the cookie is never sent — UNVERIFIED for
  the final domain plan.
- `trust proxy = 1`; `express.json`/`urlencoded` limit `MAX_UPLOAD_SIZE_MB` (default 200 MB);
  `express-fileupload` global with the same cap (`app.ts:290-303`).

### 2.3 Headers the client sends

| Header | When |
|---|---|
| `api-auth: <accessToken>` | every authenticated call (no `Bearer` prefix) |
| `pending-token: <pendingLoginToken>` | `acceptTermAndConditions` only |
| `api-auth: <temporaryAccessToken>` | 2FA / OTP steps |
| cookie `refreshToken` | automatically, with `withCredentials` |
| `Content-Type: application/json` | default; multipart for uploads |

No tenant header exists — **the company is whatever the token says**.

### 2.4 Envelope & status codes

`ResponseData` (`src/models/ResponseData.ts`): `{ success: boolean, msg: string, data: any }`.
- Business refusals, permission denials and `ValidationException`s ⇒ **HTTP 200, `success:false`**
  (`errorHandler.ts:21`: `statusCode = err.statusCode ?? 200`). Errors with a `code` add
  `error:{code,message,...details}`. Raw Postgres messages are replaced by a generic message
  (`errorHandler.ts:24`).
- Real non-200s: 401 from `authintcate`/login failure, 403 from refresh failure / `AppError(…,403|404)`, 404 for
  unknown routes, 400 from a few handlers (e.g. push subscribe).
- `numeric` columns arrive as **strings** (`"1250.000"`), dates via `to_char` as `YYYY-MM-DD`, timestamps raw
  (pg default behaviour; see `docs/hr-api-reference.md` §1.6-1.7 for the field list).
- Many deletes are **GET** (`deleteAsset`, `deleteLeaveRequest`, `deleteReview`, `deleteTraining`,
  `deleteDisciplinary`, `deletePayroll`, `deleteFile`, `deleteOtherBenefit`, `deletePayrollRun`,
  `deleteHolidayCalendar` — `employee.ts:50-197`).
- invo-portal2's `ApiService.call()` unwraps `data` and throws `ApiErrorException(msg)` when
  `success===false` (`core/http/api.service.ts:195-250`); `request()` returns the raw envelope.

### 2.5 File upload (multipart) & downloads

- Upload: `POST employee/uploadFile`, `multipart/form-data` with field `file` + form fields `entityType`,
  `parentId`, optional `slot` (`employeePersonal`: `identity|visa|qualification|other`); 10 MB cap per file
  (`modules/hr/controller/employeeFile.controller.ts:39-103`). Entity types → tables
  (`modules/hr/repo/employeeFileTypes.ts:23-135`): `employeeAsset`, `employeeDisciplinary`,
  `employeePerformance`, `employeeTraining`, `employeeEos`, `employeeLeave`, `employeePersonal`,
  `employeeEmployment`, `employeePayroll`.
- List: `GET employee/getFiles/:entityType/:parentId`. Download: `GET employee/getFileUrl/:entityType/:fileId`
  returns a **5-minute pre-signed S3 URL** (issuance audited for confidential entities; "not permitted" answered
  as "File not found") (`employeeFile.controller.ts:148-189`). Files live in the private bucket
  `AWS_HR_DOCUMENTS_BUCKET`; deletions are queued in `EmployeeFileDeletions` and purged after 30 days by
  `EmployeeFileSweepJob`.
- Binary responses: `GET employee/downloadAssetAcknowledgement/:acknowledgementId` streams the PDF itself
  (`employee.ts:51-55`); use `responseType:'blob'` (invo-portal2 `ApiService.getBlob`) and read the filename from
  the exposed `Content-Disposition`. Employee avatar: `GET /v1/app/employee/getEmployeeImage/:companyId/:employeeId`
  is **public** (above the auth line, `index.ts:106`).
- Do not replay a `FormData` body after a 401 (the stream is consumed) — refresh, then let the user retry
  (`auth.interceptor.ts:102-114`).

### 2.6 Websockets

`src/socket.ts`: namespaces `/api` (terminals, `Terminal_TOKEN_SECRET`, `:334-352`), `/driver` (`:507`),
`/tracking` (employee access token in `handshake.auth.token` / header `token` / `api-auth`, joins a per-company
room, `:568-592`). **There is no employee self-service socket channel**; HR events are not pushed over sockets.
UNVERIFIED: no HR socket emits were found (only POS employee sync, `SocketEmployee.sendRemovedEmployee`).

### 2.7 Push & notifications relevant to employees

- Web push (VAPID-style subscription): `PUT /v1/app/push/company-toggle`
  `{enabled, device:{deviceId,…}, subscription:{endpoint,keys:{p256dh,auth}}}` subscribes the caller's device to
  the **current company** (`routes/v1/app/push.ts:8`, `controller/app/webpush/webPush.controller.ts:12-80`);
  `GET push/company-status`; `POST push/testNotifications`. Storage: `EmployeeDevices` →
  `DevicePushTokens` → `DeviceCompanySubscriptions` [catalog]. Push is **per device × company**, not per
  employee event type.
- Notification settings: `/v1/app/notification-settings/*` (company-level channels/templates,
  `routes/v1/notification/notification.controller.ts`). HR events go through the system-events queue
  (e.g. `employee.training.expiring` from `TrainingExpiryJob`, `newLogIn` from login). A per-employee inbox
  (e.g. "your leave was approved") does **not** exist — UNVERIFIED beyond grep; would be new work.

---

## 3. Database

### 3.0 Migrations — rules the new portal must follow

- Tool: `node-pg-migrate` (`package.json:6,182`), files in `migrations/`, tracked **by filename** in table
  `pgmigrations`. Runner `src/utilts/runMigrations.ts` spawns `node-pg-migrate up --no-check-order` using
  `DATABASE_URL`/`DataBaseUrl`; it runs at **app boot** only when `START_WITH_MIGRATION=true`
  (`src/app.ts:324`), skipped with `SKIP_MIGRATIONS=true`. The comment says `--no-check-order` is
  "local only", but the code adds it **unconditionally** (`runMigrations.ts:29-33`).
- With `--no-check-order`, a file runs iff its name is absent from `pgmigrations` (`node-pg-migrate/dist/runner.js:157-163,237`).
  Consequences: **editing an applied file never re-runs it** (silent no-op); an out-of-order timestamp still runs;
  orphan rows are tolerated (the dev DB has `1791937600000_drop_employee_payroll_tax` in `pgmigrations` with no
  file in `migrations/` [catalog]).
- The HR schema is one **merged** file, `migrations/1784000000000_employee_hr.js` (3040 lines, 20 former
  migrations executed in order, `:1-27`), plus `1791936000000_hr_leave_payroll_gosi.js`,
  `1792022400000_employee_profile_files.js`, `1792108800000_employee_asset_acknowledgements.js`,
  `1791504000000_access_requests.js`, `1791849600000_employee_privileges_system_key.js`,
  `1781000000000_attendance_reports_foundation.js`, `1781100000000_schedule_tables_indexes.js`,
  `1783700000000_employee_phone_number.js`. All applied on dev [catalog].
- Destructive migrations are parked in `migrations-held/` and need `CONFIRM_DESTRUCTIVE_MIGRATIONS=…`
  (`migrations-held/README.md`): `1792195200000_drop_employee_documents.js` (drops the retired
  `EmployeeDocuments*` tables — still present on dev) and `1792281600000_drop_dead_columns.js`
  (`EmployeeLeaveProfiles.delegateEmployeeId`, `EmployeePayrollProfiles.wpsEnabled`, `EmployeeEos.exitInterview*`,
  `accessRevokedAt`, `EmployeeTrainings.reviewId`) — **do not build on those columns**.
- Base tables (`Employees`, `CompanyEmployees`, `EmployeePrivileges`, `Attendances`, `EmployeeSchedules`,
  `EmployeeOffDays`, `EmployeeShifts`, …) predate the migrations folder (first file
  `1775394120000_Subscription-Billing-System.js`); their definitions exist only in the DB.
- **New-portal rules:** the portal ships **no** migrations of its own against this DB unless they are added to
  `InvoCloudBack/migrations/` on `feature/new-project` as new, later-timestamped, idempotent files
  (`ifNotExists`, `t = name => ({schema:"public",name})` convention). Never edit an applied file, never hand-run
  DDL, never insert `pgmigrations` rows.

### 3.1 Tenancy rule

Every HR table carries `companyId` (except child rows reached through a parent FK) and every repo query is
`WHERE … "companyId" = $res.locals.company.id` plus the subject `employeeId`. `companyId` is **never** taken
from the request body or URL for HR (cross-tenant tests: `modules/hr/repo/*.crossTenant.test.ts`). Base tables
`EmployeeSchedules`, `EmployeeShifts`, `EmployeeAdditionalShifts`, `EmployeeExceptionShifts`, `Attendances`
have **no** `companyId` — they are scoped through `branchId`/`employeeId`.

### 3.2 Direct-read vs API-only

| Class | Tables | Portal may… |
|---|---|---|
| Identity & credentials | `Employees` (password, passCode, employeeTOTP), `CompanyEmployees`, `EmployeeSessions`, `EmployeeDevices`, `EmployeePrivileges`, `AccessRequests`, `terms_versions`, `user_terms_acceptances` | **API only.** Never read/write directly. |
| Confidential HR | payroll, bank, loans, disciplinary, EOS*, performance, benefits, GOSI exemptions, all `*Files`, `EmployeeAudit`, `EmployeeAccessAudit` | **API only** (default-deny + audit + stripping happen in code). |
| Leave & schedule | `EmployeeOffDays`, `EmployeeLeaveProfiles`, `LeaveBalanceTransactions`, `LeaveEntitlementTypes`, schedules/shifts, `Attendances` | **API only for writes** (balance, status gates, board authority, audit). |
| Reference data | `HolidayCalendars`, `HolidayCalendarDays`, `HolidayCalendarBranches`, `GosiCountryRules`, `CompanyLeaveSettings`, `CompanyRateMultipliers` | Read-only *could* be direct (ungated even via API), but the API already serves them — prefer API. |

Recommendation: **no direct DB access from the portal.** If a self-service need is uncovered (§1.13), add an
endpoint in InvoCloudBack that reuses the existing access helpers.

### 3.3 Table reference [catalog]

Conventions: `id uuid PK default uuid_generate_v4()` unless stated; `numeric` → string in JSON;
FK `employeeId → Employees(id) ON DELETE CASCADE` unless stated. "IDX" lists non-PK indexes.

#### Identity & access

**Employees** — shared identity row (home company = `companyId`). FKs: `branchId→Branches`,
`companyGroupId→CompanyGroups`, `companyId→Companies`, `mediaId→Media`, `privilegeId→EmployeePrivileges`.

| column | type | notes |
|---|---|---|
| name, email | varchar | email not unique in DB |
| password | varchar | salted hash (`HASHING_SALT`) — never expose |
| passCode, MSR | varchar | POS credentials (passCode unique per company in code) |
| admin, user, superAdmin | bool | home-company flags; admin/superAdmin bypass privileges |
| companyId, companyGroupId, branchId | uuid | home company |
| branches | jsonb `[{id}]` | branch grants in home company; GIN index |
| workInBranches | jsonb | POS scheduling |
| privilegeId | uuid | home-company role |
| privileges, dashBoardOptions, options | jsonb | legacy / UI prefs |
| type, isDriver, isSalesPerson | varchar/bool | |
| inventionStartAt/EndAt | timestamp | invitation window (home arm) |
| employeeTOTP, apply2fa, isEmailValidated | jsonb/bool | 2FA |
| accepted_terms_version, accepted_terms_at | text/tstz | T&C |
| resetPasswordDate, createdAt, updatedDate | timestamp | |
| hourlyRate | numeric NOT NULL 0 | |
| status | text NOT NULL 'active' | IDX |
| hireDate, terminationDate | timestamp | `completeEos` sets terminationDate |
| phoneNumber | varchar | |
| hasSystemAccess | bool NOT NULL true | **stored, not checked at login** |
| profile, employment | jsonb | HR groups; IDX on `employment->>'department'`, `->>'position'`; employment superseded by `EmployeeEmploymentRecords` |
| defaultImage, mediaId | | avatar |

IDX: `(companyId) WHERE isDriver`, `(status)`, GIN `(branches)`.

**CompanyEmployees** — membership in an *invited* company. UNIQUE `(employeeId, companyId)`.
`employeeId uuid NN →Employees`, `companyId uuid NN →Companies`, `type varchar NN`, `user/superAdmin/admin bool NN`,
`privilegeId →EmployeePrivileges`, `inventionStartAt/EndAt timestamp`, `mediaId`, `MSR`, `dashBoardOptions jsonb`,
`branches jsonb`, `default bool`, `isDriver bool`, `options jsonb`, `createdAt NN`, `updatedDate`.

**EmployeePrivileges** (roles) — `name varchar NN`, `privileges jsonb` (§1.9), `companyId →Companies`,
`dashBoardOptions jsonb`, `systemKey varchar` (`SUPER_ADMIN`/`OWNER`; UNIQUE `(companyId,systemKey)` where not null),
`createdAt`, `updatedDate`. Migration `1791849600000_employee_privileges_system_key.js`.

**AccessRequests** (`1791504000000_access_requests.js`) — `companyId, employeeId uuid NN`, `permissionPath,
module, page, attemptedUrl varchar`, `status varchar NN 'pending'`, `grantedUntil tstz`, `resolvedBy uuid`,
`resolvedAt`, `archivedAt tstz`, `archivedBy`, `createdAt`. IDX `(companyId,status,createdAt)`; UNIQUE pending
`(companyId,employeeId,permissionPath) WHERE status='pending'`.

**EmployeeDevices** — `id gen_random_uuid`, `employee_id NN →Employees CASCADE`, `device_id text NN` (client UUID),
`device_name, platform, app_version, user_agent, ip_last text`, `is_revoked bool`, `last_seen_at`, `updated_at`.
UNIQUE `(employee_id, device_id)`. The JWT `deviceId` is this table's **`id`**, not `device_id`.

**EmployeeSessions** — `employee_id NN`, `device_id uuid NN` (= `EmployeeDevices.id`), `refresh_token_hash text NN`,
`expires_at tstz NN`, `is_revoked bool`, `created_at`, `updated_at`. UNIQUE `(employee_id, device_id)` — one live
refresh per device.

**DevicePushTokens** (`device_pk →EmployeeDevices`, `provider`, `endpoint` UNIQUE with provider, `p256dh`, `auth`,
`is_active`, `revoked_at`, …) and **DeviceCompanySubscriptions** (`company_id`, `device_push_token_pk`, `is_active`;
UNIQUE pair). **terms_versions** (`version` UNIQUE, `title`, `content_md`, `published_at`, `is_active` unique-true)
and **user_terms_acceptances** (`user_id →Employees`, `terms_version`, `accepted_at`, `ip inet`, `user_agent`).

**EmployeeAccessAudit** — `employeeId, companyId NN`, `actorEmployeeId`, `action varchar NN`
(`revoke`/restore), `previousState jsonb`, `createdAt`. IDX `(employeeId, createdAt)`.

**EmployeeAudit** — field-level audit for HR: `employeeId, companyId NN`, `actorEmployeeId`, `entity varchar NN`,
`entityId`, `action varchar NN`, `fieldKey`, `oldValue/newValue jsonb`, `reason`, `createdAt`. IDX
`(employeeId,createdAt)`, `(entity,entityId)`. Written by `modules/hr/repo/employeeAudit.ts:64,95`.

#### Leave (the leave store is `EmployeeOffDays`)

`EmployeeLeaveRequests` was **dropped**; requests now live in `EmployeeOffDays`
(`1784000000000_employee_hr.js:2046-2131`, `:2300-2306`; `employeeLeave.sql.ts` references `EmployeeOffDays` 29×).

**EmployeeOffDays** — no PK default change; FKs `branchId→Branches`, `employeeId→Employees` (no cascade).

| column | type | notes |
|---|---|---|
| branchId, employeeId, companyId | uuid | companyId added by HR migration |
| type | text | leave type key (`LeaveEntitlementTypes.key`) |
| from, to | date | CHECK `to >= from` (NOT VALID) |
| shift | jsonb | board shift info |
| description | text | |
| status | varchar | `Draft`/`Pending`/`Approved`/`Rejected`/`Cancelled` (code-level) |
| halfDay | varchar NN 'none' | |
| days | numeric | computed/suggested by server |
| handoverToEmployeeId | uuid | (spec name `handoverTo` is silently dropped) |
| approvalChain | jsonb | |
| decidedBy, decidedAt, decisionComment | | approver can't be the subject |
| createdAt, updatedAt NN; createdBy; updatedDate | | |

IDX `(branchId,employeeId,from,to)`, `(companyId,employeeId,type) WHERE status IN (Pending,Approved)`,
`(companyId,from) WHERE status='Pending'`.

**EmployeeLeaveProfiles** — UNIQUE `(employeeId,companyId)`. `policyName`, `leaveYearStart varchar NN
'CompanyYear'` (`CompanyYear`/`HireAnniversary`), `annualEntitlementDays, accrualRateDays, openingBalance,
carryOverDays numeric`, `accrualOverrideReason`, `openingBalanceLockedAt`, `carryOverExpiry date`,
`encashmentEligible bool`, `airTicket jsonb`, `delegateEmployeeId` (dead, held drop), `createdAt/updatedAt`, `createdBy`.

**LeaveEntitlementTypes** (`1791936000000_hr_leave_payroll_gosi.js:56`) — per-company catalogue. UNIQUE
`(companyId,key)`. `key, label varchar`, `deductsBalance, paid, enabled, isCustom bool`, `sortOrder int`,
`entitlement jsonb`, `updatedBy`, timestamps.

**LeaveBalanceTransactions** (`…gosi.js:159`) — append-only ledger. `companyId, employeeId NN`, `bucket varchar NN`,
`delta numeric NN ≠0`, `reason varchar NN`, `comment text NN non-blank`, `earnedOn, expiresOn date`,
`createdBy NN`, `createdAt`. IDX `(companyId,employeeId,bucket)`.

**CompanyLeaveSettings** (`companyId` PK, `settings jsonb NN {}` — rest days etc.) and **CompanyRateMultipliers**
(`companyId` PK, `multipliers jsonb NN {}` — overtime multipliers); both with `updatedAt`, `updatedBy`.

**HolidayCalendars** — `companyId NN`, `name NN`, `country`, timestamps, `createdBy`; IDX `(companyId)`.
**HolidayCalendarDays** — `calendarId →HolidayCalendars CASCADE`, `companyId NN`, `date NN`, `name NN`,
`recurring bool`; UNIQUE `(calendarId,date)`. **HolidayCalendarBranches** — `calendarId CASCADE`, `companyId`,
`branchId`; UNIQUE `(branchId,companyId)` (one calendar per branch).

#### Schedule & attendance (base tables, no `companyId`)

**EmployeeSchedules** — `employeeId NN →Employees`, `branchId`, `regularSchedule jsonb`, `from/to date`,
`createdAt`; IDX `(employeeId,branchId,from,to)`.
**EmployeeShifts** — `employeeId NN`, `startShift timestamp NN`, `endShift`, `breaks jsonb`, `location jsonb`; IDX
open shifts `(employeeId,startShift DESC) WHERE endShift IS NULL`.
**EmployeeAdditionalShifts** / **EmployeeExceptionShifts** — `employeeId`, `branchId`, `date`,
`additionalShifts`/`exceptions jsonb`, `createdAt`, `updatedDate`; IDX `(employeeId,branchId,date)`.
**Attendances** (the table is plural; `Attendance`/`EmployeeAttendance` do not exist) — `branchId →Branches`,
`employeeId →Employees`, `clockedIn/clockedOut`, `adjClockedIn/adjClockedOut`, `adjClockedInBy/adjClockedOutBy
→Employees`, `clockedInMediaUrl/clockedOutMediaUrl` (selfie, bucket `AWS_COMPANIES_ATTENDANCE`),
`clockOutReason`, `updatedAt`. IDX `(employeeId,clockedIn DESC)`, `(branchId,clockedIn DESC)`, `(clockedIn)`,
open-shift partial, adjusted partial.

#### Employment & payroll

**EmployeeEmploymentRecords** — effective-dated employment, UNIQUE `(employeeId,companyId,effectiveFrom)`.
`effectiveFrom date NN`, `seniorityDate`, `employmentType, status, department, position, jobGrade, costCenter,
changeReason varchar`, `isDepartmentHead bool`, `reportsTo uuid`, `probationMonths, noticePeriodDays int`,
`contractStartDate/EndDate`, `weeklyHours numeric`, `changeNote`, `createdAt`, `createdBy`.

**EmployeePayrollProfiles** — effective-dated pay ("a pay change is a new row"), UNIQUE
`(employeeId,companyId,effectiveFrom)`. `basicSalary numeric NN`, `currency NN`, `payFrequency NN 'Monthly'`,
`changeReason NN`, `changeNote`, `paymentMethod NN 'BankTransfer'`, `socialInsuranceApplicable bool`,
`socialInsuranceRegisteredOn date`, `wpsEnabled bool` (dead, held drop), `gosiNumber`, **`components jsonb`**
(allowances/deductions live here — there is no `EmployeePayrollComponents` table), `createdAt`, `createdBy`.
Derived on read: `grossSalary`, `recurringDeductions`, `netBeforeStatutory`, `isCurrent`, `isFuture`.

**EmployeeBankDetails** — UNIQUE `(employeeId,companyId)`. `bankName, iban, swift, accountHolderName`,
`splitAccounts jsonb` (`percentage` numeric), timestamps, `updatedBy`.

**EmployeeLoans** — `amount numeric NN`, `currency NN`, `instalment`, `startDate NN`, `repaidAmount NN 0`,
`isSettled bool`, `notes`, timestamps, `createdBy`. IDX outstanding `WHERE NOT isSettled`. `balance` derived.

**PayrollRuns** (`…gosi.js:259`) — `companyId NN`, `periodStart/periodEnd date NN` (CHECK order), `dayDivisor int
NN 30`, `status NN 'Draft'` (CHECK `Draft|Finalized`), `notes`, `createdAt/By`, `updatedAt`, `finalizedAt/By`.
UNIQUE `(companyId,periodStart,periodEnd)`.
**PayrollRunLines** (payslip lines) — `runId →PayrollRuns CASCADE`, `companyId, employeeId NN`, `employeeName`,
`currency`, `inputs jsonb NN`, `overrides jsonb NN {}`, `result jsonb NN`, `net numeric NN 0`, `updatedAt/By`.
UNIQUE `(runId,employeeId)`. **No self read endpoint** (§1.13).

**EmployeeCommissions / EmployeeCommissionEntries / EmployeeTips / EmployeePayouts / EmployeePayoutLines** —
POS-earnings ledgers (`companyId, branchId, employeeId`, amounts numeric, statuses); exposed in the back-office
"employee earnings" pages. Out of HR scope; read via existing endpoints only.

#### GOSI / statutory

**GosiSettings** — company effective-dated rates, UNIQUE `(companyId,effectiveFrom)`; tier1/2/3 employee/employer
rate %, annual increments, escalation end years, `wageBasis`, floors/ceilings, `reduceForAbsence`,
`reviewIntervalMonths`, `source`, `notes`. **GosiCountryRules** — INVO-maintained country rules (no companyId),
`status NN 'awaiting_signoff'`, `bands jsonb`, `bandMode`, registration-date windows; UNIQUE composite.
**EmployeeGosiExemptions** — `companyId, employeeId NN`, `fromDate NN`, `toDate` (CHECK ≥), `scope NN 'both'`
(CHECK `both|employee|employer`), `reason NN`. **GosiTier3GratuityPolicy** — `companyId, effectiveFrom` UNIQUE,
`stateContributionReplacesGratuity bool`. **CompanyRetirementAges** — `companyId` PK, `nationalAge/expatriateAge
smallint` (CHECK 40-80), `source` required when set.

#### Performance, training, disciplinary, assets, benefits, EOS

**EmployeePerformanceReviews** — `reviewCycle NN`, `status NN 'Draft'`, `periodStart/End NN`, `nextReviewDate`,
`reviewerId/Name`, `goals, competencies, pip jsonb`, `selfAssessment text` (written only via
`saveSelfAssessment`), `managerFeedback`, `calibratedScore numeric`, `calibrationReason`, `calibratedBy/At`,
`acknowledgedAt`, `acknowledgementComment`, timestamps. Scores (`goalScore`, `competencyScore`, `finalScore`,
`effectiveScore`) are computed on read.
**EmployeeTrainings** — `reviewId →Reviews SET NULL` (dead), `name NN`, `provider`, `completionDate`,
`expiryDate`, `cost numeric`, `reminderDays int[] {90,30,7}`, `notes`. **EmployeeTrainingReminders** —
sent-reminder log, UNIQUE `(trainingId,thresholdDays,expiryDate)`.
**EmployeeDisciplinaryRecords** — `warningType, severity, reason NN`, `incidentDate, reportedDate NN`,
`description`, `actionTaken NN`, `issuedBy/Name`, `employeeStatement`, `statementDeadline`, `acknowledged bool`,
`acknowledgedAt`, `refusedToSign`, `witnessName`, `expiryDate`, `appeal jsonb`, `payrollImpact jsonb`, `notes`.
Derived: `isSpent`, `responseWindowOpen`, `escalationLevel`.
**EmployeeAssetAssignments** — UNIQUE `(companyId,assetTag)`; `category, description NN`, `serialNumber`,
`value numeric`, `assignedDate NN`, `conditionOut NN`, `expectedReturnDate`, `returnDate`, `conditionIn`,
`status NN 'Assigned'`, `notes`. Derived `isOverdue`, `daysUntilReturn`.
**EmployeeAssetAcknowledgements** (`1792108800000_…`) — `assignmentId →Assignments CASCADE`, `employeeId,
companyId NN`, `formVersion int`, `language 'en'`, `renderedText NN`, `assetSnapshot jsonb NN`, `status NN
'Pending'` (CHECK `Pending|Signed|Superseded`; Signed requires signature+signedAt+signer+role), `signerEmployeeId`,
`signedByRole`, `signatureImage bytea` (~200 KB cap in code), `signedAt`, `ip`, `userAgent`. UNIQUE one
non-superseded per assignment. PDF generated on demand.
**EmployeeBenefits** — UNIQUE `(employeeId,companyId)`; health insurance (provider, policy no., class, dates,
`dependantsCovered jsonb`), retirement scheme + rates, company housing, company vehicle (asset id/tag),
`eligibilityStart`. **EmployeeOtherBenefits** — `name NN`, `value`, `startDate/endDate`, `sortOrder`.
**EmployeeEos** — UNIQUE `(employeeId,companyId)`; `type`, `noticeGivenDate`, `lastWorkingDay`, `reason`,
`rehireEligible`, `rehireReason`, exit-interview fields (dead), `visaCancellationDate`, `accessRevokedAt` (dead),
`completedAt/By`. **EmployeeEosClearance** (`eosId CASCADE`, `department NN`, `owner`, `status NN 'Pending'`,
`blockingReason`, `clearedAt`) and **EmployeeEosSettlement** (`lineKey NN`, `amount numeric`, `currency`,
`calculationNote`, `isOverridden`, `overrideReason`, `sortOrder`).

#### File tables (identical shape)

`storageKey text NN UNIQUE` (S3 key in `AWS_HR_DOCUMENTS_BUCKET`), `fileName NN`, `contentType NN`,
`sizeBytes int NN`, `uploadedAt NN`, `uploadedBy`, `companyId NN`, `employeeId NN`, plus the parent FK:
`EmployeeAssetFiles(assignmentId)`, `EmployeeDisciplinaryFiles(recordId)`, `EmployeePerformanceFiles(reviewId)`,
`EmployeeTrainingFiles(trainingId)`, `EmployeeEosFiles(eosId)`, `EmployeeLeaveFiles(requestId →EmployeeOffDays)`,
`EmployeePersonalFiles(+slot)`, `EmployeeEmploymentFiles`, `EmployeePayrollFiles` (the last three parented by
`employeeId`; `1792022400000_employee_profile_files.js`). **EmployeeFileDeletions** — `storageKey`, `companyId`,
`sourceTable`, `deletedAt`, `purgeAfter` (+30 d), `purgedAt`.

Retired but still present on dev: `EmployeeDocuments`, `EmployeeDocumentFiles`, `EmployeeDocumentReminders`
(routes 404; drop migration held). Tables that do **not** exist despite plausible names: `EmployeeLeaveRequests`,
`EmployeePayrollComponents`, `EmployeeFiles`, `EmployeeProfileFiles`, `Attendance`, `EmployeeAttendance`,
`EmployeeShiftExceptions`, `GosiTier3Policy`, `EmployeeHealthInsurance`, `UserSessions` [catalog].

---

## 4. Multi-tenancy & security invariants a second client must respect

1. **Company comes from the token only.** Server code reads `res.locals.company.id`; HR never trusts body/URL
   `companyId`. The portal must not send a company id to "choose" a tenant — it must `switchCompnay` and use the
   new token. Treat the handful of legacy routes that read `companyId` from the URL
   (`employee/getCompanyEmployee/:companyId/:employeeId`, `employee/getEmployee/:employeeId/:companyId`,
   `employee/getEmployeeImage/:companyId/:employeeId`) as back-office-only.
2. **`isSelf` = `res.locals.user === subject employeeId`.** The portal passes its own `employee.id`; the server
   decides. Never infer permission client-side from "it's me" — e.g. bank details and benefits deny self.
3. **Default-deny for HR** (`hasExplicitPrivilege`): an unset key is no grant. Admin/superAdmin bypass both sides —
   test with a **non-admin** account holding known grants, or broken gates stay invisible.
4. **Shared identity row.** `Employees.password`, `passCode`, `employeeTOTP`, `apply2fa`, `email` are global to
   the person across every company they belong to. A password reset changes it everywhere
   (`employee.repo.ts:1901-1904`); revoking access in one company deliberately leaves credentials alone
   (`1784000000000_employee_hr.js:52-56`).
5. **Revocation does not stop sign-in.** `revokeSystemAccess` clears `admin/user/superAdmin/privilegeId` in one
   company (`employee.repo.ts:1051-1105`) but login checks neither `hasSystemAccess` nor `user` (no reference in
   auth code); with branches left intact the person can still sign in and use `isSelf` endpoints. Decide
   whether ex-employees should reach the self-service portal and enforce it (UNVERIFIED end-to-end).
6. **Home vs invited company.** HR records are per `(employeeId, companyId)`; `profile`/`employment` are honoured
   only for the home company (`isHrDataOwner`). An invited employee's self-service view in company B must not
   show company A's data — the API already enforces this; a direct-SQL portal would not.
7. **Branch scoping is silent.** `authinticateBranches` nulls/intersects branch filters instead of failing;
   empty lists are a permission signal, not "no data".
8. **Computed fields are server-owned** (`days`, balances and `basis`, scores, `isOverdue`, `isSpent`, gross/net):
   display them, never recompute.
9. **Long-lived stateless access tokens** (7–60 d) — store them as the back-office does (obfuscated
   `localStorage['authintication']`) only if acceptable; prefer memory + refresh for a portal used on shared
   devices. Logout cannot revoke an access token server-side.
10. **One refresh cookie per API host** — see §1.4 shared-cookie hazard.

---

## 5. Deployment & runtime

### 5.1 Backend env vars the portal depends on (names only)

| Var | Why it matters to the portal |
|---|---|
| `PORT` (default 3001) | API port |
| `NODE_ENV` (`local`/`development`/`testing`/`production`) | cookie `secure`/`sameSite`; log silencing |
| `ACCESS_TOKEN_SECRET`, `ACCESS_TOKEN_MAXAGE` | access JWT |
| `REFRESH_TOKEN_SECRET`, `REFRESH_TOKEN_MAXAGE`, `REFRESH_TOKEN_MAXAGE_REMEMBERME` | refresh JWT/cookie |
| `TEMPORARY_ACCESS_TOKEN_SECRET`, `TEMPORARY_ACCESS_TOKEN_MAXAGE` | 2FA step |
| `JWT_PENDING_SECRET`, `PENDING_TTL_SECONDS` | T&C pending token (UNVERIFIED mapping) |
| `HASHING_SALT` | password hashing |
| `DataBaseUrl` / `DATABASE_URL` | Postgres; migration runner |
| `START_WITH_MIGRATION`, `SKIP_MIGRATIONS` | migrate-on-boot |
| `REDIS_CLIENT_URL`, `QUEUE_REDIS_CLIENT_URL` | login lockout, OTP, feature cache, queues |
| `AWS_HR_DOCUMENTS_BUCKET`, `HR_DOCUMENTS_EXPECTED` | HR files; boot refuses to start if expected and unset (`app.ts:150-155`, `:164`) |
| `AWS_COMPANIES_BUCKET`, `AWS_COMPANIES_ATTENDANCE`, `AWS_REGION`, `AWS_ACCESS_KEY`/`AWS_SECRET_ACCESS_KEY`, `AWS_ROLE` | media, attendance selfies, S3 presign |
| `AWS_SES_*` | password-reset OTP email |
| `APP_BASE_URL` / `appBaseUrl` | links in emails (email validation) |
| `MAX_UPLOAD_SIZE_MB` | body/upload cap |
| `SOCKET_URL`, `SOCKET_API_URL` | socket server |
| `EVENTS_QUEUE*`, `SQS_PUBLISH_ENABLED` | notification/event delivery |

### 5.2 Wiring the new portal like invo-portal2

- Copy the env mechanism: `.env`/`.env.local` → `scripts/apply-env.mjs` → `environment.generated.ts`, keys
  `DEV_BACKEND_URL=http://<lan-ip>:3001/v1/app/`, `DEV_SOCKET_URL=http://<lan-ip>:3001`.
- Runtime tier detection by hostname (`environment.ts`), `withCredentials:true`, `api-auth` header interceptor,
  cross-tab refresh lock, `success===false` handling, blob downloads with `Content-Disposition`.
- No proxy needed (CORS reflects origin). For production, host the portal on a sub-domain of the same site as the
  API so the `sameSite=strict` refresh cookie is sent; decide whether to give the portal its own API host name to
  avoid the shared-cookie hazard.
- Backend needs no CORS change, no new env var, and no migration for a read-mostly portal built on existing
  endpoints. New self-service endpoints (§1.13) go into `src/routes/v1/app/employee.ts` (after `authintcate`)
  reusing `modules/hr/repo/*Access.ts`.

---

## 6. Findings worth raising (ranked)

1. Payslips, own attendance, own benefits and own sensitive profile fields have **no self-service path**; profile
   reads of **colleagues** are open to any authenticated user (`employee.controller.ts:157-170`).
2. `POST employee/getAttendanceList` has no privilege gate and returns every employee in the caller's branches.
3. Revoked/terminated employees can still sign in (credentials kept; `hasSystemAccess`/`user` unchecked).
4. `switchCompnay` signs a token for any company id (blocked downstream only by the branch check).
5. Single host-only `refreshToken` cookie shared by every front end on the same API host.
6. Access tokens are stateless and long-lived (`.env.local` 60 d); logout/revoke don't end them.
7. `validate2FaCode` controller passes a string where the repo expects `req` (likely broken 2FA login).
8. Login failure counter appears never to increment on a wrong password (weak lockout).
9. `loadPrivilegeContext` falls back to the home `Employees` row by id for invited members without a role.
10. Front-end dead code: `PrivilegeService.loadPrivileges()` → nonexistent `employee/getPrivilegesFile`;
    `Privileges.json` unreferenced; `PermissionMiddleware` unmounted.
11. `runMigrations` always passes `--no-check-order` despite its "local only" comment; dev `pgmigrations` has an
    orphan row `1791937600000_drop_employee_payroll_tax`.

## 7. UNVERIFIED list

- Runtime behaviour of the 2FA login path, lockout counting and the T&C pending-token secret.
- Browser behaviour of the shared refresh cookie across two front-end origins.
- Gating of `getEmployeesSchedule` / `saveEmployeeOffDay` / `getEmployeeOffDay` for non-admins (not traced).
- Redis TTL units for `Employee<sessionId>` (ms vs s).
- Absence of HR socket events / a per-employee notification inbox (grep-only).
- Production backend URL (both tiers default to `devback.invopos.co`) and the final portal domain vs
  `sameSite=strict`.
- Catalog facts are from the **dev** DB; production may lag (`feature/new-project` is not deployed, per
  `docs/hr-api-reference.md` banner).

---

# PART 3

# invo-portal2 Frontend Spec — for building a separate Employee Self-Service (ESS) portal with the same look

Source repo: `D:\Users\Invo\Downloads\angular-customizer\invo-portal2` (all paths below are relative to it unless absolute).
Researched read-only on 2026-12-01 from branch `feature/table-density-list-page-redesign` (working tree had uncommitted changes in unrelated features).
Anything not confirmed by reading source is marked **UNVERIFIED**.

---

# PART A — Design system, shell and platform

## A1. Stack and exact versions (`package.json`)

| Package | Version range | Notes |
|---|---|---|
| `@angular/core`, `common`, `forms`, `router`, `compiler`, `platform-browser` | `^21.2.0` | standalone components, signals, new control flow (`@if/@for/@switch/@defer`) |
| `@angular/animations` | `^21.2.6` | |
| `@angular/cdk` | `^21.2.3` | Overlay (modals/drawers/tooltips), drag-drop, LiveAnnouncer |
| `@angular/build` / `@angular/cli` / `compiler-cli` | `^21.2.3` / `^21.2.3` / `^21.2.0` | builder `@angular/build:application` |
| `rxjs` | `~7.8.0` | mostly used only inside ApiService; components use signals + `async/await` |
| `zone.js` | `^0.16.1` | zone-based change detection (`provideZoneChangeDetection({eventCoalescing:true})`), most components `OnPush` |
| `typescript` | `~5.9.2` | `strict`, `strictTemplates`, `noPropertyAccessFromIndexSignature` |
| `@ngx-translate/core` + `http-loader` | `^17.0.0` | custom `JsonTranslateLoader` (see A7) |
| `tailwindcss` + `@tailwindcss/postcss` | `^4.2.2` | v4 `@theme` block in `src/styles.scss`; utilities used inline in templates |
| `apexcharts` + `ng-apexcharts` | `^5.10.6` / `^2.4.0` | charts lib |
| `@ng-select/ng-select` | `^23.0.0` | present, but the house rule is `<app-search-dropdown>` |
| `decimal.js` | `^10.6.0` | used by `mycurrency` pipe |
| others | `driver.js ^1.8.0` (guided tours), `jspdf ^4.2.1`, `jspdf-autotable ^5.0.8`, `pdfmake ^0.2.21`, `xlsx ^0.18.5`, `file-saver`, `qrcode`, `jsbarcode`, `leaflet ^1.9.4`, `marked`, `socket.io-client ^4.8.3`, `three`, `@google/model-viewer` | |
| test | `vitest ^4.1.8`, `jsdom ^29.1.1`, `playwright ^1.65.1` | `ng test` with `runner: "vitest"` |

Scripts (`package.json`): `start` = `ng serve --host 0.0.0.0 --port 4700`; every start/build/test is preceded by `node scripts/apply-env.mjs` (writes `src/environments/environment.generated.ts` from `.env`/`.env.local`). `npm run verify` = `test && i18n:check && lint:colors`. `check:layout` = Playwright page-frame check (manual).

Path aliases (`tsconfig.json`): `@core/*` → `src/app/core/*`, `@shared/*` → `src/app/shared/*`, `@features/*` → `src/app/features/*`, `@environments/*`, `@store/*`.

Schematics (`angular.json`): component style `scss`, `skipTests: true` for all generators, prefix `app`. Budgets: initial 500kB warn / 1MB error; `anyComponentStyle` 10kb warn / 30kb error (keep component SCSS small — shared look lives in global partials). `optimization.fonts: false` (Google Fonts are linked, not inlined).

Environment: `src/environments/environment.ts` resolves dev/prod **at runtime by host name**, defaults overridable by `.env` (`DEV_BACKEND_URL=...`). Services read `environment.backendUrl` (a URL ending in `/`, endpoints are appended without a leading slash, e.g. `${backendUrl}employee/getLeaveBalance/123`).

## A2. Global SCSS architecture

`angular.json` → `styles: ["src/styles.scss", "src/styles/_rtl.scss"]`.

`src/styles.scss` (772 lines) `@use`s, in order:
1. `tailwindcss`
2. `styles/content-library-design-system` (714 lines; media/content-library UI)
3. `styles/product-detail-badges` — `.app-product-badge` chip + variants (single source for product chips)
4. `styles/print`
5. `styles/dark` — **all `--ui-*` colour tokens, light + dark** (1778 lines)
6. `styles/mdi-icons`
7. `styles/list-page` — `.lp-btn`, `.lp-icon-btn`, `.lp-btn--primary/--danger`, `.lp-row-btn`, density-dependent list chrome
8. `styles/form-card` — `.form-card` / `.form-stack` form section spec
9. `styles/guided-tour` (driver.js popovers)
10. `@import 'leaflet/dist/leaflet.css'` and `@angular/cdk/overlay-prebuilt.css`

Then styles.scss itself defines: Tailwind `@theme` brand palette, global checkbox look, html/body base, scrollbar, modal/drawer overlay classes + animations, `.invo-tooltip`, button utilities `.btn*`, `.ui-chevron`, `.ui-icon*` SVG mask icons, disabled/readonly input affordance, collapsible-card chevron, `.cdk-visually-hidden`.

Theme-drift guard: `scripts/check-theme-colors.mjs` (`npm run lint:colors`) FAILS when any component style (`*.scss`, inline `styles:[]`, inline `style=`) gains a hard-coded colour literal vs `scripts/theme-colors.baseline.json`. Use `--ui-*` tokens; opt out per line with a `theme-ok` comment.

## A3. Design tokens (actual values)

### A3.1 Brand palette (Tailwind v4 `@theme`, `src/styles.scss`)
```scss
@theme {
  --color-brand-50:  #effbfd;  --color-brand-100: #d6f4f8;  --color-brand-200: #afe7ef;
  --color-brand-300: #7ad3df;  --color-brand-400: #43b9c9;  --color-brand-500: #32acc1;  // the brand (#32acc1)
  --color-brand-600: var(--ui-brand-text);   // #2691a4 light / #4fc3d6 dark
  --color-brand-700: var(--ui-brand-text);
  --color-brand-800: #1d5d6b;  --color-brand-900: #1a4e5a;  --color-brand-950: #0c343d;
}
```
Utilities `bg-brand-500`, `text-brand-700`, `ring-brand-*`, etc. are available everywhere.

### A3.2 Semantic `--ui-*` colour tokens (`src/styles/_dark.scss`)
Light values are on `:root`; dark values on `html.app-dark`. (There are also ~200 `--ui-x-<hex>` legacy one-off tokens and `--ui-t-<hex>` text tokens, each mapping a former literal to a light/dark pair — copy the file wholesale if you need exact parity.)

| Token | Light | Dark |
|---|---|---|
| `--ui-surface` (cards) | `#ffffff` | `#1a1c1f` |
| `--ui-surface-rgb` | `255 255 255` | `26 28 31` |
| `--ui-surface-1` (body bg) | `#f8fafc` | `#16181a` |
| `--ui-surface-2` (subtle fill / disabled) | `#f1f5f9` | `#25282c` |
| `--ui-page` (main canvas behind pages) | `#f8f8fb` | `#131416` |
| `--ui-line` (1px borders) | `#e2e8f0` | `#26292d` |
| `--ui-line-strong` | `#cbd5e1` | `#343a40` |
| `--ui-ink` / `-2` / `-3` (tooltip bg etc.) | `#0f172a` / `#1e293b` / `#334155` | `#2a2e33` / `#31363b` / `#3a4046` |
| `--ui-text` / `-2` / `-3` / `-4` | `#0f172a` / `#1e293b` / `#334155` / `#475569` | `#e1e3e6` / `#e1e3e6` / `#c9ccd0` / `#aeb3b9` |
| `--ui-muted` | `#64748b` | `#9096a0` |
| `--ui-faint` | `#94a3b8` | `#8a9097` |
| `--ui-placeholder` | `#94a3b8` | `#858b92` |
| `--ui-disabled` | `#94a3b8` | `#5f656c` |
| `--ui-brand-text` / `--ui-brand-t600` | `#2691a4` | `#4fc3d6` |
| `--ui-brand-t700` (primary button fill, focus ring) | `#207484` | `#62cbdc` |
| `--ui-brand-t800` / `-t900` | `#1d5d6b` / `#1a4e5a` | `#7bd4e2` / `#96dde8` |
| `--ui-on-accent` (text on t700) | `#ffffff` | `#0b1f24` |
| `--ui-brand-soft` / `-soft-2` | `#ecfeff` / `#a5f3fc` | `#12363d` / `#1d4a54` |
| `--ui-red-soft` / `-soft-2` / `--ui-red-text` | `#fef2f2` / `#fecaca` / `#b91c1c` | `#2a1c1c` / `#4a2a2a` / `#f48771` |
| `--ui-amber-soft` / `-soft-2` / `--ui-amber-text` | `#fffbeb` / `#fde68a` / `#b45309` | `#2a2418` / `#4a3f22` / `#e2c26b` |
| `--ui-green-soft` / `--ui-green-text` | `#ecfdf5` / `#15803d` | `#1b2a1f` / `#89d185` |
| `--ui-sky-soft` / `-soft-2` | `#e0f2fe` / `#bae6fd` | `#1a2630` / `#2a3d4d` |
| `--ui-orange-text` | `#c2410c` | `#e9a56b` |
| `--ui-elevated` / `--ui-elevated-border` (popovers) | `#ffffff` / `#e2e8f0` | `#202327` / `#3a3f45` |
| `--ui-field` / `--ui-field-border` / `-hover` | `#ffffff` / `#cbd5e1` / `#94a3b8` | `#1d1f23` / `#30353a` / `#3b4046` |
| `--ui-hover` / `--ui-selected` | `#f1f5f9` / `#ecfeff` | `#2a2e33` / `#12363d` |
| `--ui-sidebar` | `#2a3042` | `#0e0f10` |
| `--ui-topbar` | `#ffffff` | `#0e0f10` |
| `--ui-footer-bg` | `#ffffff` | `#0e0f10` |
| `--ui-bare-bg` | `Field` | `transparent` |

Rules stated in `_dark.scss`: surfaces separated by 1px borders + small lightness steps; overlays and sticky bars opaque; no `backdrop-filter` on panels; documents/paper/PDF/print always use light tokens (`html.app-dark .keep-light`, `app-designer-paper` re-apply `@mixin light-tokens`).

### A3.3 Spacing, radii, misc (`src/styles.scss :root`)
```scss
--space-1: 4px; --space-1-5: 6px; --space-2: 8px; --space-3: 12px;
--space-4: 16px; --space-5: 20px; --space-6: 24px; --radius-icon: 10px;
```
Radii in practice: buttons/inputs 8px; cards 12px (`.form-card`, `.pending` card); modal panel 16px (`.invo-modal-panel`); chips 4px (`.app-product-badge`) or 999px (status pills); checkbox 5px; tooltip 6px.
Shadows: very sparse — cards rely on 1px `--ui-line` border, not shadows (no shadow tokens defined). Modal backdrop `rgba(0,0,0,.45)` + `blur(2px)`.

### A3.4 Typography
- Fonts loaded in `src/index.html` from Google Fonts: **Inter 400/500/600/700** (UI), **Cairo 400/500/600/700** and **Tajawal 400/500/700** (Arabic UI), **Amiri** (document paper only).
- `html { font-size: 16px }` (Tailwind rem scale intact); `body { font-size: 14px; line-height: 1.5; font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; -webkit-font-smoothing: antialiased }`.
- RTL: `[dir='rtl'] { font-family: 'Cairo', 'Tajawal', 'Segoe UI', system-ui, sans-serif; letter-spacing: 0 }` (`src/styles/_rtl.scss`).
- Scale in use: page title (page-header h1) — see component; card title 16px/24px 600; field label/hints 12–13px; buttons 13–14px 500–600; table 14px; chips 12px.

### A3.5 Z-index
| Layer | z-index |
|---|---|
| sidebar (`aside.sidebar`, fixed) | 1000 |
| topbar (`.topbar`, fixed) | 1100 |
| CDK drag preview | 1200 |
| CDK overlay container (modals, drawers, dropdown panels) | 1300 (`_dark.scss`) |
| tooltip `.invo-tooltip`, upload toast pane | 99999 |

### A3.6 Breakpoints (as used, no token file)
`max-width: 639/640px` phone (modals become full-screen, form actions become a fixed bottom bar), `767px` (page gutter 24→16px, settings rail hides), `991px` (sidebar becomes overlay drawer, main content margin 0), `1199px` (settings rail narrows).

### A3.7 Density (table density setting)
- `<html data-density="comfortable|compact">`, set by an inline script in `index.html` from `localStorage['invo.density']` before first paint, then by `UserPreferencesService` from the account's saved prefs (My Account > Preferences).
- `<app-list-page>` host tokens (`shared/components/list-page/components/list-page.component.ts`):

| Token | Comfortable | Compact |
|---|---|---|
| `--lp-control-h` | 36px | 32px |
| `--lp-row-py` | 14px | 6px |
| `--lp-pad-x` | 16px | 12px |
| `--lp-gap` | 8px | 6px |
| `--lp-page-px` | 24px | 12px |
| `--lp-foot-py` | 10px | 8px |
| `--lp-head-pt` / `--lp-head-pb` | 14px / 12px | 10px / 10px |
| `--lp-th-h` | 44px | 36px |
| `--lp-toolbar-py` | 12px | 8px |
| `--lp-row-ctl` / `--lp-row-btn` | 36px / 32px | 28px / 28px |
| `--lp-accent` / `--lp-on-accent` / `--lp-accent-soft` / `--lp-focus` | `--ui-brand-t700` / `--ui-on-accent` / `--ui-brand-soft` / `--ui-brand-t700` | same |

Compact is applied via `:host-context([data-density="compact"])`. Touch screens keep 44px minimum hit areas.

## A4. Theming mechanism
- Dark mode = class `app-dark` on `<html>`. `index.html` inline script reads `localStorage['invo.theme']` (`'light'|'dark'|'system'`; system → `matchMedia('(prefers-color-scheme: dark)')`) before Angular boots to avoid a flash.
- `core/preferences/user-preferences.service.ts`: `load()`/`save(prefs)` against `employee/getEmployeeOptions` / `employee/setEmployeeOptions` (via `EmployeeOptionsService`); toggles `document.documentElement.classList.toggle('app-dark', dark)`, sets `data-density`, mirrors to `localStorage` (`invo.theme`, `invo.density`); `previewTheme()`/`previewDensity()` for live preview before save; also provides `dateFormat()`/`timezone()` consumed by `DATE_PIPE_DEFAULT_OPTIONS` in `app.config.ts`, so a bare `| date` uses the employee's format + timezone. `DATE_FORMATS = ['dd/MM/yyyy','MM/dd/yyyy','yyyy-MM-dd','dd MMM yyyy','MMM d, yyyy']`.
- `EmployeePreferences` (`core/layout/services/employee-options.service.ts`):
```ts
export interface EmployeePreferences {
  timezone?: string;            // IANA; unset = browser's
  dateFormat?: string;          // Angular pattern
  timeFormat?: '12h' | '24h';
  language?: string;
  firstDayOfWeek?: number;      // 0=Sun … 6=Sat
  theme?: 'light' | 'dark' | 'system';
  density?: 'comfortable' | 'compact';
}
```
- Shell routes are guarded by `preferencesLoadedGuard` (prefs are loaded before first shell render).

## A5. RTL / LTR and language rules
- `core/i18n/language.service.ts`: `RTL_LANGS = new Set(['ar','fa','ur','ps','sd','ug','dv','ku'])`; on `use(lang)`/boot it sets `<html lang>`, `<html dir>` and `<body dir>` to `rtl|ltr`; `isRtl` is a computed signal. Saved language in `localStorage['app_lang']` (default `'en'`).
- Shipped bundles only for `FALLBACK_LANGS = ['en','ar']` (`public/i18n/en.json`, `ar.json` + per-feature `i18n/en.json`, `ar.json`). Other languages render English fallback + per-tenant DB UI-string overrides.
- `setUiLanguages(codes)` expands the switcher to the site's `supported` languages (from `company/getThemeByType {type:'BlogSettings'}` → `data.list[0].template.languages.supported`, in `core/i18n/ui-translations.service.ts`), plus overrides from `translations/getUiTranslations`.
- **Hebrew/Yiddish rule:** standing requirement — never offer `he` or `yi` in any language list. Enforced explicitly in `features/employees/models/employee-catalogs.ts` (`LANGUAGE_CODES`, comment says they "must stay absent") and `features/cheque-builder/models/cheque-template.model.ts`. **Gap found:** `LanguageService.setUiLanguages()` does NOT filter `he`/`yi`; if a tenant's site `supported` list contained them they would appear in the switcher. The ESS portal should hard-filter `he`/`yi` wherever it builds a language list.
- RTL CSS (`src/styles/_rtl.scss`): flips sidebar to the right (`right:0`), main content `margin-right: 240px` (56px collapsed), mobile sidebar slides from the right, `.text-left/.text-right`, `.ml-auto/.mr-auto`, border utilities flipped; `.ui-icon-chevron-left/right/arrow-left` mirrored with `scaleX(-1)`. Newer code prefers logical properties (`padding-inline-end`, `inset-inline-end`, `border-inline-end`, `margin-block-end`); drawers slide from the left in RTL (`.invo-drawer-panel--rtl`), from the bottom on phones.

## A6. App shell and layout
Files: `core/layout/main-layout.component.ts` (234 lines), `core/layout/components/topbar/topbar.component.ts` (819), `core/layout/components/sidebar/sidebar.component.ts` (1139), `core/layout/services/layout.service.ts`.

Structure:
```html
<app-topbar [collapsed] (menuToggle) (collapsedChange)/>         <!-- fixed, top:0, height 56px, z 1100, bg --ui-surface, border-bottom 1px -->
<app-sidebar [collapsed] [mobileOpen] .../>                       <!-- fixed, top:56px, width 240px / 56px collapsed, bg #2a3042 (--ui-sidebar), z 1000 -->
<main class="main-content" [class.collapsed] [class.no-padding]>  <!-- margin-top 56px; margin-left 240px|56px; bg var(--ui-page) -->
  <div class="app-body">
    <div class="page-frame" [attr.data-width]="pageWidth()">     <!-- padding var(--page-gutter)=24px (16px <768px) -->
      <div class="page-frame__content"><router-outlet/></div>
    </div>
  </div>
</main>
<app-ai-assistant/>  <app-scroll-top-button/>
```
- **Page width via route data** (`data: { pageWidth }`, deepest route wins, default `'fluid'`):
  - `fluid` — no cap (lists, tables, dashboards)
  - `form` — capped at `--page-form-max: 1200px` (forms, settings)
  - `narrow` — capped at `--page-narrow-max: 840px`
  - `bleed` — no gutters (calendars, doc views with own rail)
  - Rule (comment in main-layout): pages must NOT set outer padding/margin/max-width/centering/background on their host or outer wrapper; the frame owns it. Content is left-aligned, never auto-centred. Exactly one `<h1>` per page (the page header's).
- `LayoutService.setNoPadding(true)` → height-bound page (`height: calc(100dvh - 56px)`, `overflow: clip`, flex column) for full-bleed lists with pinned pagination; `setCollapseSidebar(true)` asks the sidebar to collapse for wide pages.
- Mobile: <992px the sidebar is an overlay (`transform: translateX(-100%)`, `.mobile-open` slides in, `.overlay` backdrop closes it), main has no left margin; hamburger in topbar (52×56). <640px modals full-screen (`100dvh`, safe-area padding) and `<app-form-actions>` becomes a fixed bottom bar publishing `--mobile-action-bar-h`; `html { scroll-padding-top: 72px; scroll-padding-bottom: var(--mobile-action-bar-h) }`.
- Sidebar local tokens: `--bg:#2a3042; --bg-hover: rgba(255,255,255,.055); --bg-active: rgba(50,172,193,.10); --border: rgba(255,255,255,.08); --text:#c3cbe4; --text-muted:#74788d; --text-on:#f0f2f8; --accent:#32acc1; --w:240px; --w-col:56px`. Has quick-actions pill, favourites/recents, collapsible groups with section sub-headings, company switcher.
- Topbar: hamburger, quick actions, global search, branches, notifications panel, recent updates, language switcher, company switcher, AI assistant button, avatar menu (links to `/employees/my-account`). **UNVERIFIED** exact order of right-side items.

### Sidebar config and privilege gating
The live menu is `SIDE_MENU: SideMenuItem[]` in `core/layout/components/sidebar/sidebar.component.ts` (labels are i18n keys `MENU.*`). (`core/layout/models/menu.model.ts` `MENU_ITEMS` is an older list with camelCase legacy links — not the live menu.)
```ts
export interface SideMenuItem {
  id: number; label: string; icon?: string; link?: string;
  matchLinks?: string[];          // extra prefixes that mark the item active
  isTitle?: boolean;
  badge?: { variant: 'primary'|'success'|'danger'|'warning'; text: string };
  subItems?: SideMenuItem[]; expanded?: boolean;
  requiredPermission?: string;    // PrivilegeService.check (default-ALLOW)
  feature?: string;
  requiredFeature?: string | string[];          // plan feature, any-of
  requiredHrGrant?: { group: string; action: string };  // hrGrantFor (default-DENY)
  requiredHrFeature?: string;                   // e.g. 'hr.payroll'
  requiredEarningsFeature?: EmployeeEarningsFeature | EmployeeEarningsFeature[];
  section?: string;               // i18n sub-heading above this sub-item
}
```
Employees group as shipped:
```ts
{ id: 4, label: 'MENU.EMPLOYEES', icon: 'employee', requiredPermission: '', subItems: [
  { id: 41, section: 'MENU.SECTION.PEOPLE', label: 'MENU.SUB.EMPLOYEE_LIST', link: '/employees', matchLinks: ['/employees/invitation','/employees/my-account'], requiredPermission: 'employeeSecurity.actions.view.access' },
  { id: 42, label: 'MENU.SUB.PRIVILEGES', link: '/employees/privileges', requiredPermission: 'privilegeSecurity.actions.view.access' },
  { id: 45, label: 'MENU.SUB.ACCESS_REQUESTS', link: '/employees/access-requests', requiredPermission: 'privilegeSecurity.actions.view.access' },
  { id: 43, section: 'MENU.SECTION.TIME', label: 'MENU.SUB.SCHEDULE', link: '/employees/schedule', requiredPermission: 'employeeScheduleSecurity.actions.view.access' },
  { id: 44, label: 'MENU.SUB.ATTENDANCE', link: '/employees/attendance', requiredPermission: 'employeeAttendenceSecurity.actions.view.access' },
  { id: 46, section: 'MENU.SECTION.PAY', label: 'MENU.SUB.PAYROLL', link: '/employees/payroll-run', requiredHrFeature: 'hr.payroll', requiredHrGrant: { group: 'employeePayrollSecurity', action: 'viewPay' } },
  { id: 47, label: 'MENU.SUB.EMPLOYEE_PAYOUTS', link: '/employees/payouts', requiredPermission: 'employeePayoutSecurity.actions.view.access', requiredEarningsFeature: ['commission','tips'] },
  { id: 48, label: 'MENU.SUB.TIPS', link: '/employees/tips', requiredPermission: 'tipsSecurity.actions.view.access', requiredEarningsFeature: 'tips' },
]}
```
Gate logic (`sideMenuGateOk`, shared with global search): HR feature on → plan feature on → earnings feature on (+ privilege) → HR explicit grant. Top-level items additionally `privilegeService.check(requiredPermission)`; sub-items are only HR-gated; a group whose every sub-item is hidden is itself hidden.

## A7. i18n loading
- `app.config.ts`: `TranslateModule.forRoot({ defaultLanguage: 'en', loader: JsonTranslateLoader })` fetching `i18n/${lang}.json` (missing file → `{}`). `provideAppInitializer` constructs `UiTranslationsService` and preloads feature `'products'`.
- Per-feature files: `src/app/features/<feature>/i18n/{en,ar}.json`, copied by `angular.json` assets glob to `i18n/features/<feature>/i18n/<lang>.json`. Loaded with `LanguageService.loadFeature('<feature>')` (merges into ngx-translate; English always loaded as fallback; waits for base bundle). Helpers: `withTranslations('settings')` in a constructor (`core/i18n/with-translations.ts`), or a route `canActivate` that awaits `loadFeature` (pattern in `employees.routes.ts`, `translationsLoaded`).
- `registerBundledFeature(feature, loaders)` lets a feature ship JSON inside the bundle instead of HTTP.
- Base namespaces (`public/i18n/en.json`): `ASSISTANT COMMON AUTH MENU SIDEBAR QUICK_ACTIONS COMPANY_SWITCHER GLOBAL_SEARCH TOPBAR NOTIFICATIONS_PANEL DASHBOARD SETTINGS ERRORS LANGUAGE COLOR_PICKER DOCUMENT_PAPER IMAGE_EDITOR`. Common keys used everywhere: `COMMON.SAVE`, `COMMON.SAVED_OK`, `COMMON.SAVE_FAILED`, `COMMON.LOAD_FAILED`, `COMMON.EDIT`, `COMMON.DELETE`, `COMMON.CLOSE`, `COMMON.UNSAVED_TITLE`, `COMMON.UNSAVED_HINT`, `COMMON.LEAVE`.
- Employees feature namespaces (`features/employees/i18n/en.json`): `EMPLOYEES` (incl. `EMPLOYEES.LEAVE.*`, `EMPLOYEES.SCHEDULE.*`, `EMPLOYEES.MY_ACCOUNT.*`, `EMPLOYEES.HR.ERR.*`, `EMPLOYEES.ASSETS.ACK.*`, `EMPLOYEES.TABS.*`, `EMPLOYEES.PERFORMANCE.*` …), `EMPLOYEE_PAYOUT`, `TIPS`, `COMMISSION_SETTINGS`, `EMPLOYEE_EARNINGS_STATUS`, `TIPS_SETTINGS`. There is also `features/employees/i18n/arabic-hr-terms.md` (Arabic HR glossary).
- Server catalogue label keys like `leave.type.annualLeave` are mapped to portal keys by `portalKey()` (`features/employees/hr-labels.ts`): camelCase→SNAKE, upper-cased (`LEAVE.TYPE.ANNUAL_LEAVE`).
- `npm run i18n:check` (`scripts/check-i18n.mjs`): en/ar key sets must match; new Arabic strings land as `TODO_AR: <english>` and fail the gate until translated.

## A8. HTTP layer (`core/http`)
- `ApiService` (`core/http/api.service.ts`): Observable builders `get(endpoint, params?)`, `getBlob`, `post(endpoint, body)`, `put`, `patch`, `delete` → `Observable<ApiResponse<T>>` at `${environment.backendUrl}${endpoint}`; Promise converters:
  - `request<T>(obs, {signal?})` → raw envelope (`AbortSignal` cancels the XHR);
  - `call<T>(obs)` → unwraps `.data`, throws `ApiErrorException` when `success === false` (message from `msg` → `message` → `data` string → `data.error` → `data.errors[]`);
  - `raw<T>(obs)`.
```ts
export interface ApiResponse<T = any> { success?: boolean; msg?: string; message?: string; data: T; }
export type ApiError = { type: 'validation'|'business'|'server'|'auth'|'general'; field?: string; message: string };
export class ApiErrorException extends Error { constructor(message: string, public errors: ApiError[] = []) { … } }
```
- `ErrorService` (`core/http/error.service.ts`): `showError(title, errors[])` opens `ErrorModalComponent` (size `sm`) listing grouped structured errors; `handleError(unknown)` normalises any thrown value. Typical: `catch (e) { await this.errorService.handleError(e); }`.
- Interceptors (`app.config.ts` → `withInterceptors([authInterceptor, featureInterceptor])`):
  - `authInterceptor` — header **`api-auth: <token>`** (not `Authorization`), `withCredentials` for the refresh-cookie flow; waits for a usable token before dispatch; on 401 retries AT MOST once after a single shared refresh (cross-tab Web Lock `invo_auth_refresh` / localStorage lease fallback); refresh failure → session-expired modal/logout. Public endpoints and `/refreshToken` pass through.
  - `featureInterceptor` — blocks requests to URLs mapped to disabled tenant features with a synthetic 403.
- **HTTP-200 refusals (HR API):** HR controllers deny with `res.send(new ResponseData(false, "Not permitted to …", null))` → HTTP 200 + `success:false`; validation errors also come back as 200. HR services therefore check `res?.success === false` and `throw new Error(res.msg)`. `features/employees/hr-error.ts` `describeError(error): HrError` maps: 404 → `EMPLOYEES.HR.ERR.NOT_DEPLOYED` (+hint), 413 → `TOO_LARGE`, 401/403 → `NOT_PERMITTED` (+hint), status 0 → `UNREACHABLE`, message starting "not permitted" → `NOT_PERMITTED`, "storage is not configured"/"bucket" → `NO_STORAGE`, "file is required" → `UPLOAD_REJECTED`, any other server message → `FAILED` with the server text shown verbatim (untranslated, as `detail`).
```ts
export interface HrError { titleKey: string; detail: string | null; hintKey: string | null; }
```
- Multipart uploads bypass ApiService (it sets JSON content-type): `HttpClient.post(`${backendUrl}employee/uploadFile`, FormData{file, entityType, parentId, slot?})` (`features/employees/services/employee-file.service.ts`).
- Numeric columns arrive as strings (`"5.00"`, node-postgres `numeric`) — every HR mapper uses a `num()` helper (string|number → finite number|null).

## A9. Auth, privileges, guards
- `core/auth/auth.service.ts`: `authenticate(email,password,rememberMe)` → `POST login {email,password,rememberMe,device}`; `storeSession()` stores token under storage key `'authintication'` (sic) and the employee JSON under `'employee'` (via `getItemSync/setItemSync`, encrypted flag `true`), hydrates `PermissionService`, `PrivilegeService` (`employee.privileges`, `superAdmin`), sets current company and calls `companyService.loadSettings()` (features + settings). `currentEmployee` getter, `employee$`, `token$`, `patchEmployee(patch)`, `refreshPrivileges()` → `GET employee/getMyPrivileges` (also learns `admin`/`superAdmin`), `privilegesStale(60_000)`, `ensureValidSession()`, `logout()`, `getSessionList()`, `revokeSession(deviceId)`, `set2FA(token, on, pincode?)`, OTP/reset-password flows, T&C acceptance (`TERMS_REQUIRED`).
- `Employee` model (`core/auth/auth.models.ts`): `{ id; name?; employeeName?; fullName?; firstName?; lastName?; email; role?; avatar?; companyId?; branchId?; permissions?; [k]: any }` + helpers `resolveEmployeeName`, `resolveAvatarUrl` (mediaUrl.defaultUrl `?width=96&height=96`), `resolveInitials`.
- `PrivilegeService.check(path)` (`core/auth/privileges/privilege.service.ts`) — **default-ALLOW**: only `access === false` denies; super admin bypasses; formats `group.access`, `group.actions.<a>`, `group.actions.<a>.access`.
- Privilege registry: `core/auth/privileges/definitions/*.ts` (one `PrivilegeSetting` per group; `registry.ts`), e.g. `employeeLeaveSecurity` actions `view`, `edit`, `approve`; HR groups: `employeeAssetSecurity`, `employeeLeaveSecurity`, `employeePerformanceSecurity`, `employeeDisciplinarySecurity`, `employeePayrollSecurity`, `employeeEosSecurity`, `employeeGosiSecurity`, `employeeProfileSecurity`, `employeeBenefitSecurity` (UNVERIFIED file name; referenced in hr-tab-sections). Action strings are a contract pinned by `hr-privilege-contract.spec.ts` (and server `hrPrivilegeContract.test.ts`).
- Guards (`core/guards`):
  - `authGuard` — `ensureValidSession()` else `/login?returnUrl=`.
  - `guestGuard` — login page only for signed-out.
  - `privilegeGuard` — route `data.permissionPath` (string or `{new, edit}` picked by `?mode=`), `redirectTo` (default `/dashboard`), `silentRedirect`; refreshes stale privileges once before denying; non-silent denial → `/403` with state.
  - `featureGuard`, `permissionGuard` (role-level), `preferencesLoadedGuard`.
  - `unsavedChangesGuard` (CanDeactivate) — component implements `CanLeaveComponent { hasUnsavedChanges(): boolean; unsavedMessageKey?: string }`; shows the shared `ConfirmModalComponent` (danger, `manageHistory:false`), dedupes concurrent prompts.
- **HR is default-DENY** — `features/employees/hr-privilege.ts`:
  - `hasHrGrant(privileges, group, action)` → `privileges?.[group]?.actions?.[action]?.access === true`.
  - `hrGrantFor(privilegeService, auth, group, action)` → true for `superAdmin` / `admin` employees and for a missing privileges payload; else `hasHrGrant`.
  - `hrGrant(group, action)` (injection-context version), `isOwnRecord(route, auth)`, `anyGrant(entries, ctx)`.
  - `hrPrivilegeGuard` — route data either `hrGroup` + `hrAction` (+ optional `hrSelfAllowed`) or `hrAny: HrAnyEntry[]` (`{group, action, self?}`); on denial navigates back to `/employees/:id` (or `/employees`), not `/403`.
  - Rule written in the file: never "tidy" this into `check()` and never make `check()` default-deny.
- Shared directives for UI gating: `[hasPrivilege]="'group.actions.x'"` (`shared/directives/has-privilege.directive.ts`), `[canAccess]` (`can-access.directive.ts`).

## A10. Shared UI kit (selectors + main inputs/outputs)
All standalone. `src/app/shared/...`

**Lists**
- `app-list-page` (`components/list-page/components/list-page.component.ts`) — config-driven data table. Inputs: `pageTitle, pageSubtitle, breadcrumbs, columns: TableColumn[], dataSource: (p: ListQueryParams) => Promise<{list,count,pageCount}>, pagination {enabled,pageLimits,default}, search {enabled,placeholder,debounceMs}, sorting {enabled}, filters, headerActions, bulkActions: BulkActionConfig[], rowActions, syncToUrl (URL state), entityType, loadCustomFieldsFn, permissions, selectable, showGridView, mobileCardConfig, stickyColumns, fullBleed, flexFirstColumn, fitContent, extraViewModes, mobileExtraViews, galleryView, emptyState {title,message,icon}, expandedRowIds, childrenKey…`; outputs `rowClicked, viewModeChange…`; method `refresh()`. Templates: `<ng-template listCellTemplate="colKey" let-row>`, `[listRowActions]`. Sub-components: `app-list-filter-bar`, `app-filter-modal`, `app-customize-columns-modal`.
- `TableColumn` keys: `key, label, headerLabel, primary, locked, visible, order, width, sortable, searchable, customTemplate, interactive, cellClass, align, pipe ('currency'|'date'|'number'|'percent'|'custom'), noApi, clickable {enabled, route, queryParams}` …; `ListQueryParams { page; limit; searchTerm?; sortBy?: {sortValue; sortDirection:'asc'|'desc'}; filter?; columns?; signal? }`.
- `app-list-shell` (header chrome only: `title, subtitle, breadcrumbs, wide, search, searchPlaceholder, searchLive, page, pageCount, total, rangeLabel, loading, hasRows, customLoading, hideToolbar, cardFlush, hideCard`; outputs `searchChange, searchClear, prevPage, nextPage`).
- `app-list-search` (`value, placeholder, fullWidth, live, searchLabel, clearLabel`; `search, clear`).
- `app-pagination` (`page*, pageSize, count, pageCount, hasNext, hasPrev, pageSizeOptions, showPageSize, showInfo, showJumpToPage, showFirstLast, …`; `pageChange, pageSizeChange, countRequest`).
- URL state: `QueryParamsService` (`shared/services/query-params.service.ts`) with codecs `StringCodec, NumberCodec, intCodec(d), IntCodec, BoolCodec, enumCodec(values), StringArrayCodec`, `ParamDef<T>`. Caveat: the URL codec splits commas into arrays — encode ranges comma-free.

**Inputs / pickers** (NEVER native `<select>`; employees feature has 0 `<select>`)
- `app-search-dropdown` (`components/dropdown/search-dropdown.component.ts`) — `items, loadFn: DropdownLoadFn<T> (async paged {page,pageSize,search} → {items,hasMore}), displayWith, compareWith, toValue, value (model), multiple, placeholder, searchPlaceholder, searchable, disabled, clearable, pageSize, noResultsText, panelMaxHeight, panelWidth, triggerClass, panelClass, attachToBody (default true), preferPosition, loading, groupBy`; outputs `searchChange, opened, closed`; works with `formControlName`.
- `app-segmented-toggle` — `options: SegmentedToggleOption<T>[] {value,label,translate?,disabled?,icon?}`, `value, locked, vertical, size 'sm'|'md'`; `valueChange`. Used for tabs and pill filters.
- `app-date-picker` (`components/datepicker/date-picker.component.ts`) — `value (model), mode, min, max, disabledDate, displayFormat, placeholder, monthOnly, inline, firstDayOfWeek, selectWeek, showTime, timeStep, presets, singlePresets, clearable, attachToBody, …`; `opened, closed, asOfChange`.
- `app-date-field` — compact date input (`value` model, `min, max, disabled, triggerClass`; `changed`), CVA (`formControlName`).
- `app-time-picker` (`step, disabledInput, invalid, placeholder`), `app-phone-input` (`countryCode`, `number` models), `app-qty-input`, `app-discount-field`, `app-range-slider`, `app-toggle` (`size, label, hint, ariaLabel`; `checkedChange`; CVA), `app-exact-toggle`, `app-color-picker`, `app-colors-panel`, `app-gradient-picker`, `app-signature-pad` (`height, ariaLabel`; `changed, isEmptyChange`), `app-customer-picker`, `app-entity-selector`.
- Global native checkbox look (brand-filled) applies automatically; opt out with `.no-custom`.

**Page chrome / forms**
- `app-page-header` — `title (required), description, count, trail (BreadcrumbItem[]), stickyActions, bare`; content slots `[pageLead]`, `[pageCount]`, `[pageDescriptionExtra]`, `[pageActions]`.
- `app-form-actions` + marker directives `formActionPrimary` (the ONE filled Save, last), `formActionSecondary` (Cancel/Back), `formActionExtra`, `formActionOverflow` (inside "…"), `formActionSplit` (+ `app-form-split` `items, disabled, disabledReason, actionLabel, moreLabel`; `action`). <640px becomes fixed bottom bar.
- `app-breadcrumbs` (`items, current, separator, maxItems, mobileBack, trailIsParents`; `itemClick`), `BreadcrumbItem {label, routerLink?|href?, icon?, iconOnly?…}`.
- `.form-card` / `.form-card__head` / `__icon(--blue|--amber|--green)` / `__title` / `__desc` / `__actions` / `__row` / `__field` / `__subhead`, `.form-stack` (gap between cards) — spec in `src/styles/_form-card.scss`: card padding 20px (16px phone), radius 12px, 1px `--ui-line`, header→content 16px, label→input 6px, field→field 16px.
- `app-collapsible-card` (`title, subtitle, count, required, open` model) and `[appCollapsibleCards]` directive.
- `app-form-stepper` (`steps, current, furthest`; `stepSelected`), `app-wizard-steps` (`steps, current, center`).
- `app-form-error-summary` (`count, form, container, variant, show`; `jumping`).
- `app-info-note` (`heading`), `app-alert` (`variant`).

**Feedback**
- `ToastService` (`components/toast/toast.service.ts`): `success(msg, detail?, timeout?)`, `error`, `info(…, action?)`, `warning`; message may be an i18n key; defaults success 3000ms, info 3500, warning 5000, error 6000; `<app-toast>` mounted once at root, bottom-end stack.
- `app-empty-state` — `icon: 'document'|'box'|'star'|'book'|'shield'|'calendar'|'wallet'|'list'|'search'|'users'|'receipt'|'tag'|'cart'|'truck'|'package'|'error'`, `title (required)`, `body`, `tone`; projected action buttons. Rule: illustrated empty/error states only, never plain grey text.
- Skeletons: `app-skeleton` (`variant, width, height, count, rounded`), `app-list-skeleton` (`rows, lines, avatar, trailing, bordered`), `app-form-skeleton` (`cards, fields, columns`), `app-stats-skeleton` (`cards, chart, chartHeight`).
- `app-spinner` (`size, label`), `app-loading-overlay` (`show, message, fullScreen, transparent, spinnerSize, dismissOnClick`; `dismiss`).
- `app-status-badge` (`status, label`) — colour from `shared/utils/status-tone.ts` (`statusClass(name)`): one palette for the app (draft/pending → dark slate; approved/paid/active → lime; partially → amber; open → cyan; void → sky; rejected/cancelled/expired/overdue → red; write-off/inactive → gray; completed → orange; pending payment → yellow).
- `.app-product-badge` chips (`src/styles/_product-detail-badges.scss`): `padding 2px 8px; radius 4px; 12px/500; bg --ui-surface-2; color --ui-text-4` + variants. Product chips only.

**Modals / drawers** (`shared/modal`)
- `ModalService.open<C, D, R>(Component, ModalConfig<D>) → ModalRef<R>`; `ModalConfig { data?; size?: 'sm'(400px)|'md'(560px)|'lg'(720px)|'xl'(1100px)|'fullscreen'; closeable?; closeOnBackdrop?; panelClass?; drawer?; drawerWidth? ('340px'); drawerResizable*; drawerMinWidth?; drawerMaxWidth?; providers?: StaticProvider[]; manageHistory? }`. `ModalRef.close(result)`, `dismiss()`, `afterClosed(): Promise<R|undefined>`. Inside the modal inject `MODAL_DATA` and `MODAL_REF`. Browser Back closes open modals (history sentinel). Phones: full-screen. **Modals use the ROOT injector** — don't inject route-scoped tokens; pass via `config.providers`.
- Chrome: `<app-modal-header [title] [subtitle] [icon]>`, `<app-modal-footer>`, `app-modal-container`, `app-drawer-container` (RTL aware, resizable).
- `ConfirmModalComponent` (`shared/modal/demo/confirm-modal.component.ts`): `ConfirmModalData { title; message; note?; confirm?; cancel?; danger? }` → resolves `boolean`.
- `ErrorModalComponent` (via `ErrorService`), `app-translation-modal` (`TranslationModalComponent`) — the ONE multi-language modal for translatable fields (renders per site language; never bespoke en/ar modals; preserve all languages on save/load), `app-translate-link` (`clicked`).
- `app-logs-drawer`, `app-pick-list-modal`, `app-reorder-modal`, `app-image-editor(-modal)`, `app-import-wizard`, `app-mapped-import-wizard`, `app-upload-toast-panel`.

**Directives / pipes / misc**
- `[appTooltip]="text"` (`shared/directives/tooltip.directive.ts`) — body-appended `.invo-tooltip` (max-width 260px, `--ui-ink` bg, 12px/500). Never use native `title=`.
- `[appVisible]` (`visible` output, intersection), `[hasPrivilege]`, `[canAccess]`, `[appCollapsibleCards]`.
- Pipes (`core/pipes`): `mycurrency` (impure, decimal.js, company currency/decimals; args `{symbol?, afterDecimal?}`) — **never `| currency`**; `mynumber` (`decimals?`); `localizedName` (row translation field); `safeHtml`. Plain `| date` honours the employee's date-format/timezone prefs.
- `app-dropdown-menu-btn` — split/kebab menus: `items: DropdownMenuBtnItem[] {label, click, disabled?, danger?, separator?, header?, tag?{label,variant}, iconPath?, iconViewBox?, …}`, `align, triggerClass, chevron, ariaLabel, disabled, appendToBody`; projected trigger. Don't hand-roll trigger+menu.
- `app-emoji-icon` (`value`), `app-entity-thumb` (`src, alt, size`), `app-drag-icon`, `app-scroll-top-button`, `app-desktop-only-notice`.
- Icons: `.ui-icon .ui-icon-{x,check,chevron-right,chevron-left,arrow-left,arrow-right,arrow-up,arrow-down,arrow-down-right,external,more,star,star-fill,warning,gear,send,edit,lock,unlock,sparkle,refresh,shrink,expand,list,heading,corner-down,columns-1..4,layout-*}` (CSS mask SVGs sized by font-size, coloured by `currentColor`) and `.ui-chevron` (`.is-open` flips). Otherwise inline 24×24 stroke SVGs (`stroke-width 2`, `stroke-linecap round`).
- Buttons: global `.btn` (8px 16px, radius 8, 13px/600) + `.btn-primary` (brand-600 fill), `.btn-default`, `.btn-ghost`, `.btn-danger-soft`, `.btn-sm`; list chrome `.lp-btn`, `.lp-btn--primary` (`--ui-brand-t700` fill, "the only primary button on a page"), `.lp-icon-btn`, `.lp-btn--danger`, `.lp-row-btn`. Focus ring `outline: 2px solid --ui-brand-t700; offset 2px`. Some HR templates also use `.btn-link`, `.btn-secondary`, `.form-control` defined locally (feature SCSS).
- Disabled/readonly inputs globally: bg `--ui-surface-2`, color `--ui-muted`, `cursor: not-allowed`.

## A11. Standing conventions (memory + CLAUDE.md)
1. No native `<select>` — use `<app-search-dropdown>` (grouped via `groupBy`, async via `loadFn`).
2. No `| currency` — use `| mycurrency`.
3. No glyphs/emoji in templates (no ✕ ✓ › → ★) — `.ui-icon*` / `.ui-chevron` / `<app-emoji-icon>`. (Note: some HR templates still print an em dash `—` as an empty placeholder.)
4. No coloured accent stripe on a card edge (`border-left`, `::before`, `border-inline-start`). Status via badge/icon/text; cards keep a plain 1px neutral border (`invo-portal2/CLAUDE.md`).
5. List pages persist page/limit/search/sort/tab/filters in the URL (`QueryParamsService`, `app-list-page [syncToUrl]`); tabs too (`?tab=`, `?view=` with `replaceUrl: true`).
6. Kebab-case route URLs (`/employees/my-account`, `/products/option-group`), privilege/i18n keys unchanged.
7. Each component in its own folder with `.ts + .html + .scss`.
8. Forms: `canDeactivate: [unsavedChangesGuard]` + `hasUnsavedChanges()`; on save `toast.success('COMMON.SAVED_OK')` then navigate to the parent (settings forms). Exception: self-service My Account stays on the page and toasts.
9. Use `<app-list-page>` for data tables; `app-list-shell` is header chrome only.
10. Empty/error states via illustrated `<app-empty-state>`.
11. `[appTooltip]`, never `title=` on native elements.
12. Shared `<app-dropdown-menu-btn>` for split/kebab buttons; editor panels reuse shared controls.
13. Extract reusable UI into standalone components rather than duplicating.
14. Verify API contracts against backend source; never invent routes. Don't run `ng build` to verify; use `npx ngc -p tsconfig.app.json --noEmit` (~25s) for template type-checks.
15. Theme colours only via `--ui-*` tokens (`lint:colors`).
16. Never add Hebrew/Yiddish.

## A12. Testing
`ng test` → `@angular/build:unit-test` with `runner: "vitest"`, `tsconfig.spec.json` (`types: ["vitest/globals","node"]`, includes `src/**/*.spec.ts`), DOM via jsdom. Specs import explicitly: `import { describe, expect, it } from 'vitest';`. Pattern: pure rule functions (`leave-permissions.ts`, `review-rules.ts`, …) are exported and unit-tested directly; components have `*.smoke.spec.ts`; standing rule "prove every green with an executable mutant" (a test must fail for the right reason).

## A13. Code excerpts to copy

### A13.1 Routes file (from `features/employees/employees.routes.ts`, trimmed)
```ts
const translationsLoaded: CanActivateFn = async () => {
  const lang = inject(LanguageService);
  await lang.loadFeature('employees');
  return true;
};

export const EMPLOYEES_ROUTES: Routes = [
  {
    path: '',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { permissionPath: 'employeeSecurity.actions.view' },
    loadComponent: () => import('./pages/employees-list/employees-list.component').then(m => m.EmployeesListComponent),
  },
  {
    path: 'leave-types',
    canActivate: [translationsLoaded, hrPrivilegeGuard],
    data: { pageWidth: 'form', hrGroup: 'employeeLeaveSecurity', hrAction: 'edit' },
    loadComponent: () => import('./pages/leave-types/leave-types.component').then(m => m.LeaveTypesComponent),
  },
  { data: { pageWidth: 'form' },
    path: 'my-account',
    canActivate: [translationsLoaded],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./pages/my-account/my-account.component').then(m => m.MyAccountComponent),
  },
  {
    path: ':id',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { pageWidth: 'form', permissionPath: 'employeeSecurity.actions.add.access' },
    loadComponent: () => import('./pages/employee-record/employee-record.component').then(m => m.EmployeeRecordComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'edit' },
      { path: 'time-pay', canActivate: [hrPrivilegeGuard],
        data: { hrAny: hrAnyEntries(tabByKey('time-pay')) },
        loadComponent: () => import('./pages/employee-time-pay/employee-time-pay.component').then(m => m.EmployeeTimePayComponent) },
      { path: 'leave', pathMatch: 'full', redirectTo: redirectTo('time-pay', { view: 'leave' }) },
    ],
  },
];
```
Mounted in `app.routes.ts` under the shell: `{ path: '', canActivate: [authGuard, preferencesLoadedGuard], loadComponent: MainLayoutComponent, children: [ …, { path: 'employees', loadChildren: () => import('./features/employees/employees.routes').then(m => m.EMPLOYEES_ROUTES) } ] }`.

### A13.2 List page (`features/employees/pages/attendance-list/attendance-list.component.ts`, trimmed)
```ts
@Component({
  selector: 'app-attendance-list', standalone: true,
  imports: [TooltipDirective, CommonModule, TranslateModule, ListPageComponent, ListCellTemplateDirective, ListRowActionsDirective],
  templateUrl: './attendance-list.component.html', styleUrl: './attendance-list.component.scss',
})
export class AttendanceListComponent implements OnInit {
  private service = inject(EmployeeAttendanceService);
  private router  = inject(Router);
  private lang    = inject(LanguageService);
  private toast   = inject(ToastService);
  private listPage = viewChild(ListPageComponent);

  columns: TableColumn[] = [];
  paginationConfig = { enabled: true, pageLimits: [20, 50, 100], default: 20 };
  searchConfig     = { enabled: true, placeholder: '', debounceMs: 400 };
  sortingConfig    = { enabled: true };
  emptyState       = { title: '', message: '' };

  async ngOnInit() {
    await this.lang.loadFeature('employees');
    const t = (k: string) => this.lang.instant(k);
    this.columns = [
      { key: 'employeeName', label: t('EMPLOYEES.ATTENDANCE.EMPLOYEE_NAME'), sortable: true, primary: true, interactive: true, customTemplate: true, visible: true, order: 0 },
      { key: 'clockedIn', label: t('EMPLOYEES.ATTENDANCE.CLOCKED_IN'), noApi: true, customTemplate: true, visible: true, order: 1 },
      { key: 'branchName', label: t('EMPLOYEES.ATTENDANCE.BRANCH_NAME'), visible: true, order: 3 },
    ];
    this.searchConfig.placeholder = t('EMPLOYEES.ATTENDANCE.SEARCH_PLACEHOLDER');
    this.emptyState = { title: t('EMPLOYEES.ATTENDANCE.EMPTY'), message: '' };
  }

  loadAttendance = async (params: ListQueryParams) => {
    const res = await this.service.getList({
      page: params.page, limit: params.limit, searchTerm: params.searchTerm || '',
      sortBy: params.sortBy ? { sortValue: params.sortBy.sortValue, sortDirection: params.sortBy.sortDirection } : {},
    });
    return { list: res.list, count: res.count, pageCount: res.pageCount };
  };
  onRowClick(e: any) { if (e?.row) this.router.navigate(['/employees/attendance', e.row.id]); }
}
```
```html
<app-list-page [pageTitle]="'EMPLOYEES.ATTENDANCE.TITLE' | translate" [pageSubtitle]="'EMPLOYEES.ATTENDANCE.SUBTITLE' | translate"
  [columns]="columns" [dataSource]="loadAttendance" [pagination]="paginationConfig" [search]="searchConfig"
  [sorting]="sortingConfig" [filters]="[]" [headerActions]="[]" [bulkActions]="bulkActions" [selectable]="true"
  [fitContent]="true" [emptyState]="emptyState" [entityType]="'attendance'" (rowClicked)="onRowClick($event)">
  <ng-template listCellTemplate="employeeName" let-row>
    <span class="font-medium break-words list-interactive-cell">{{ row.employeeName }}</span>
  </ng-template>
</app-list-page>
```
For reactive i18n labels (re-render on language change) the settings pages use an `i18nTick` signal bumped on `translate.onLangChange`/`onTranslationChange` and `computed()` columns (see `features/settings/pages/tax-settings/tax-settings.component.ts`).

### A13.3 Form page (`features/settings/pages/tax-details/tax-details.component.ts`, trimmed)
```ts
@Component({
  selector: 'app-tax-details', standalone: true, changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormActionsComponent, FormActionPrimaryDirective, PageHeaderComponent, CommonModule, RouterModule,
            ReactiveFormsModule, TranslateModule, LoadingOverlayComponent, FormSkeletonComponent, ToggleComponent],
  templateUrl: './tax-details.component.html', styleUrl: './tax-details.component.scss',
})
export class TaxDetailsComponent implements OnInit, CanLeaveComponent {
  private fb = inject(FormBuilder); private service = inject(BusinessSettingsService);
  private translate = inject(TranslateService); private destroyRef = inject(DestroyRef);
  private router = inject(Router); private toast = inject(ToastService);
  loading = signal(false); saving = signal(false);
  private company: any = null; private i18nTick = signal(0);
  form = this.fb.nonNullable.group({ vatNumber: [''], isInclusiveTax: [false] });
  breadcrumbs = computed<BreadcrumbItem[]>(() => { this.i18nTick(); return [
    { label: this.translate.instant('SETTINGS.TITLE'), routerLink: '/settings' },
    { label: this.translate.instant('SETTINGS.ITEMS.TAX_DETAILS') } ]; });

  constructor() {
    withTranslations('settings');
    this.translate.onLangChange.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.i18nTick.update(n => n + 1));
  }
  async ngOnInit() {
    this.loading.set(true);
    try { this.company = await this.service.getCompany();
          this.form.patchValue({ vatNumber: this.company?.vatNumber ?? '', isInclusiveTax: !!this.company?.isInclusiveTax });
          this.form.markAsPristine(); }
    finally { this.loading.set(false); }
  }
  hasUnsavedChanges() { return this.form.dirty && !this.saving(); }
  async save() {
    this.saving.set(true);
    try {
      const v = this.form.getRawValue();
      await this.service.saveCompany({ ...this.company, vatNumber: v.vatNumber, isInclusiveTax: !!v.isInclusiveTax });
      this.form.markAsPristine();
      this.toast.success('COMMON.SAVED_OK');
      this.router.navigate(['/settings']);          // parent
    } catch (e: any) { this.toast.error('COMMON.SAVE_FAILED', e?.message); }
    finally { this.saving.set(false); }
  }
}
```
```html
<app-page-header [title]="'SETTINGS.ITEMS.TAX_DETAILS' | translate" [description]="…" [trail]="breadcrumbs()">
  <app-form-actions pageActions>
    <button formActionPrimary type="button" (click)="save()" [disabled]="saving() || loading()">{{ 'COMMON.SAVE' | translate }}</button>
  </app-form-actions>
</app-page-header>
@if (loading()) { <app-form-skeleton/> } @else { <section class="card"> … <app-toggle formControlName="isInclusiveTax" [label]="…" [hint]="…"/> </section> }
```

### A13.4 Service (`features/employees/services/employee-leave.service.ts`, trimmed)
```ts
@Injectable({ providedIn: 'root' })
export class EmployeeLeaveService {
  private api = inject(ApiService);
  async requests(employeeId: string): Promise<LeaveRequest[]> {
    const res = await this.api.request<any>(this.api.get(`employee/getLeaveRequests/${employeeId}`));
    return (Array.isArray(res?.data) ? res.data : []).map((r: any) => this.mapRequest(r));
  }
  async saveRequest(payload: Record<string, unknown>): Promise<{ id: string; warnings: string[] }> {
    const res = await this.api.request<any>(this.api.post('employee/saveLeaveRequest', payload));
    if (res?.success === false) throw new Error(res?.msg || 'Could not save the request');   // HTTP-200 refusal
    return { id: res?.data?.id ?? '', warnings: Array.isArray(res?.data?.warnings) ? res.data.warnings : [] };
  }
}
function num(v: any): number | null {           // numeric columns arrive as strings
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') { const n = Number(v); return isFinite(n) ? n : null; }
  return null;
}
```
Component side: `catch (e) { this.error.set(describeError(e)); }` and render `hr-error__title/hint/detail`.

---

# PART B — The employee-facing frontend already built (`src/app/features/employees`)

~23.9k lines of TS (non-spec). Directory: `components/`, `pages/`, `services/`, `models/`, `i18n/`, plus `hr-privilege.ts`, `hr-visibility.ts`, `hr-tab-sections.ts`, `employee-feature-flags.ts`, `hr-error.ts`, `hr-labels.ts`, `employee-earnings.guard.ts`.

## B1. Route map (`employees.routes.ts`, all under `/employees`, all `canActivate` include `translationsLoaded`)

| Path | Component | Gate | pageWidth |
|---|---|---|---|
| `''` | EmployeesListComponent | privilegeGuard `employeeSecurity.actions.view` | fluid |
| `access-requests` | AccessRequestsComponent | `privilegeSecurity.actions.view` | fluid |
| `privileges`, `privileges/:id/dashboard`, `privileges/:id` | privilege list / role dashboard / privilege form | `privilegeSecurity.actions.view` / `.add.access` (+unsaved) | form for `:id` |
| `attendance` | AttendanceListComponent | `employeeAttendenceSecurity.actions.view` | fluid |
| `attendance/:id` | AttendanceFormComponent (+unsaved) | same | form |
| `schedule` | EmployeeScheduleComponent (team board) | `employeeScheduleSecurity.actions.view` | fluid |
| `holiday-calendars` | HolidayCalendarsComponent | `employeeLeaveSecurity.actions.view` (privilegeGuard) | form |
| `payroll-run` | PayrollRunComponent | hrPrivilegeGuard `employeePayrollSecurity/viewPay` | fluid |
| `payouts`, `payouts/view/:id`, `payouts/:id` | payouts list/view/form | employeeEarningsGuard (`commission`/`tips`) + `employeePayoutSecurity.*` | fluid/form |
| `tips` | EmployeeTipsComponent | earnings `tips` + `tipsSecurity.actions.view` | form |
| `leave-types` | LeaveTypesComponent | hrPrivilegeGuard `employeeLeaveSecurity/edit` | form |
| `gosi-settings` | GosiSettingsComponent | hrPrivilegeGuard `employeeGosiSecurity/view` | fluid |
| `service-team` | ServiceTeamComponent | `salonSecurity.actions.serviceTeam.access` | form |
| **`my-account`** | **MyAccountComponent** | **auth only** (+unsaved) | form |
| **`acknowledgements/:assignmentId`** | **AssetAcknowledgementComponent** | **auth only; server decides `canSign`** | form |
| `invitation/:id` | EmployeeInvitationComponent (+unsaved) | `employeeInvitationSecurity.actions.add.access` | form |
| `view/:id` | EmployeeViewComponent (read-only record, customer-view layout) | `employeeSecurity.actions.view` | bleed |
| `new` | EmployeeFormComponent (4-step wizard / single page) (+unsaved) | `employeeSecurity.actions.add.access` | form |
| `:id` → children | EmployeeRecordComponent (tab strip shell) | `employeeSecurity.actions.add.access` | form |
| `:id/` → `edit` | EmployeeFormComponent (`?view=basic|employment`, `?section=`, `focus=assets`) | (+unsaved on child) | form |
| `:id/time-pay` | EmployeeTimePayComponent (`?view=leave|payroll|end-of-service`) | hrPrivilegeGuard `hrAny` from config (leave has `self`) | form |
| `:id/performance` | EmployeePerformanceTabComponent (`?view=evaluations|training|disciplinary`) | hrPrivilegeGuard `hrAny` (disciplinary has `self`) | form |
| `:id/assets|leave|payroll|end-of-service|disciplinary` | redirects (`redirectTo()` keeps query) | — | — |

**Important for ESS:** the `:id` parent route requires `employeeSecurity.actions.add.access` via the default-ALLOW `privilegeGuard`, so an ordinary employee only reaches their own leave/disciplinary through `/employees/<ownId>/time-pay` if that privilege is not explicitly `false`. A self-service portal should instead have its own `/me/...` routes that call the same endpoints with the signed-in employee's id (the server admits `isSelf`).

## B2. HR visibility model
- **Feature flags** (`employee-feature-flags.ts`): lowercase keys in `Companies.features` — `hr.profile`, `hr.assets`, `hr.leave`, `hr.performance`, `hr.disciplinary`, `hr.payroll`, `hr.benefits` (STAGED), `hr.eos` (doc says STAGED). No bare `hr` fallback, on purpose. `hrModuleEnabled(key): Signal<boolean>` = `FeatureService.isEnabled$(key)` OR non-production `localStorage['ff.<key>']==='1'`. `hrFieldsEnabled()` gates manifest-driven Personal/Employment cards (`hr.profile`).
- **Tab/section config** (`hr-tab-sections.ts`, pure):
```ts
export interface HrSection { key: string; labelKey: string; flag: string; group: string; action: string; self?: boolean; }
export interface HrTab { key: 'profile'|'time-pay'|'performance'|'benefits'; path: string; labelKey: string; sections: HrSection[]; ready: boolean; }
export const HR_TAB_SECTIONS: HrTab[] = [
  { key: 'profile', path: '', labelKey: 'EMPLOYEES.TABS.PROFILE', sections: [], ready: true },
  { key: 'time-pay', path: 'time-pay', labelKey: 'EMPLOYEES.TABS.TIME_PAY', ready: true, sections: [
    { key: 'leave', labelKey: 'EMPLOYEES.TABS.LEAVE', flag: 'hr.leave', group: 'employeeLeaveSecurity', action: 'view', self: true },
    { key: 'payroll', labelKey: 'EMPLOYEES.TABS.PAYROLL', flag: 'hr.payroll', group: 'employeePayrollSecurity', action: 'viewPay' },
    { key: 'end-of-service', labelKey: 'EMPLOYEES.TABS.EOS', flag: 'hr.eos', group: 'employeeEosSecurity', action: 'view' } ] },
  { key: 'performance', path: 'performance', labelKey: 'EMPLOYEES.TABS.PERFORMANCE', ready: true, sections: [
    { key: 'evaluations', labelKey: 'EMPLOYEES.PERFORMANCE.REVIEWS', flag: 'hr.performance', group: 'employeePerformanceSecurity', action: 'view' },
    { key: 'training', labelKey: 'EMPLOYEES.PERFORMANCE.TRAININGS', flag: 'hr.performance', group: 'employeePerformanceSecurity', action: 'view' },
    { key: 'disciplinary', labelKey: 'EMPLOYEES.TABS.DISCIPLINARY', flag: 'hr.disciplinary', group: 'employeeDisciplinarySecurity', action: 'view', self: true } ] },
  { key: 'benefits', path: 'benefits', labelKey: 'EMPLOYEES.TABS.BENEFITS', ready: false, sections: [
    { key: 'benefits', labelKey: 'EMPLOYEES.TABS.BENEFITS', flag: 'hr.benefits', group: 'employeeBenefitSecurity', action: 'view' } ] },
];
export interface HrVisibilityContext { isNew: boolean; isOwnRecord: boolean; flagOn: (flag: string) => boolean; hasGrant: (g: string, a: string) => boolean; }
// isSectionVisible = flagOn && ((self && isOwnRecord) || hasGrant); visibleSections/visibleTabs; hrAnyEntries(tab) → route data
// setup dots: leaveNeedsSetup(profile), payrollNeedsSetup(current), timePayNeedsSetup(visibleKeys, state)
```
- `hr-visibility.ts` `injectHrVisibility(employeeIdSignal): Signal<HrVisibilityContext>` (reactive to feature hydration; grants via `hrGrantFor`).
- Record shell rule: tabs a user may not open are ABSENT, not disabled. New employees get no tabs. Sub-tabs = `<app-hr-section-tabs [sections] [(view)]>` (wrapper over segmented toggle, `?view=` with `replaceUrl`, `HrSectionTab {key; label; count?}`; `resolveSectionView(keys, requested)` falls back to first).
- **Gap for ESS:** payroll has no `self: true` in the section config, although `payroll-rules.ts` and the server allow the subject to READ their own pay and bank details. Self-service payslip/salary view needs its own entry. Same for EOS (subject cannot view EOS paperwork per `FILE_ENTITY.eos` comment — check server before exposing).

## B3. Shared HR components (`features/employees/components`)
- `app-hr-file-attachments` — inputs `entity: FileEntity` (required), `parentId` (required), `attachments: HrFile[]`, `canUpload`, `disabledReasonKey`, `slot`; output `changed`. Accept list + max size from `employee/fileCatalog` (`{maxBytes, accepted[], storageConfigured}`); download = fresh `employee/getFileUrl/:entity/:fileId` each time (300s signed URL, audited for confidential entities — never cache); delete `employee/deleteFile/:entity/:fileId`; upload multipart `employee/uploadFile`.
- `FILE_ENTITY = { asset:'employeeAsset', disciplinary:'employeeDisciplinary', performance:'employeePerformance', training:'employeeTraining', leave:'employeeLeave', eos:'employeeEos', personal:'employeePersonal', employment:'employeeEmployment', payroll:'employeePayroll' }`; `PERSONAL_SLOTS = ['identity','visa','qualification','other']`.
```ts
export interface HrFile { id: string; fileName: string; contentType: string; sizeBytes: number | null; uploadedAt: string | null; uploadedBy: string | null; slot?: string | null; }
export interface FileCatalog { maxBytes: number; accepted: string[]; storageConfigured: boolean; }
```
- `app-pending-acknowledgements` — on My Account: reads OWN assets (`employee/getAssets/:me`, no grant needed), shows "Assets waiting for your signature" list (`ackStatus === 'Pending'`) with "Sign now" → `/employees/acknowledgements/:assignmentId`; hidden when none or `hr.assets` off; never blocks the page on failure. Exported pure `pendingSignatures(rows)`.
- `app-hr-section-tabs` (above).
- `app-notification-preferences` (My Account > Notifications: grouped toggles, Enable/Disable all per group, saved with `employee/setEmployeeOptions` as `notifications: {enabled, settings}`).
- `app-device-usage` (My Account > Devices: sessions list/revoke via `AuthService.getSessionList/revokeSession`) — UNVERIFIED details.
- Summaries for the record/overview: `app-employee-leave-summary`, `app-employee-loans-summary`, `app-employee-attendance-summary` (`accounts/reports/attendance/{employeeDetail,absence,lateAndEarly,overtime,scorecard}`), `app-employee-sales-summary` (`accounts/reports/salesByEmployee`), `app-employee-slot-attachments` (+ `slot-attachment-access.ts`), `app-gosi-exemptions`.

## B4. Screens

### B4.1 My Account — `/employees/my-account` (`pages/my-account/`, 480+304+250 lines)
- Purpose: signed-in employee edits own basics + security + preferences. Who: everyone signed in (no privilege).
- Data: `EmployeeService.getOne(auth.currentEmployee.id)` → `GET employee/getEmployee/:id` (full record kept in `original` so save round-trips privileges/branches/mediaId); prefs via `UserPreferencesService.load()` (`employee/getEmployeeOptions`).
- Save: `POST employee/saveEmployee` with `{...original, formStatus:'edit', id, name, email, apply2fa, [password], [passCode], [MSR], [mediaId]}` then `userPrefs.save(prefs)` (`employee/setEmployeeOptions`), `auth.patchEmployee(...)`, toast `EMPLOYEES.MY_ACCOUNT.SAVED`, stays on page.
- UX: `app-page-header` + `app-form-actions` (Cancel secondary, Save primary); `<app-pending-acknowledgements>`; tabs via `<app-segmented-toggle>` persisted in `?tab=`: `profile | security | preferences | notifications | devices | info`.
  - Profile: name, email, avatar from shared media library (`MediaPickerModalComponent`, size `xl`, images only).
  - Security: "Change password" toggle (required, min 6), "Change passcode" (required, min 4, digits), "Change MSR" (required) — each toggle on adds validators, off clears value so a blank secret is never sent. 2FA set/unset: confirm modal → `auth.set2FA(token, true)` returns QR → `QrCodeTwoFaComponent` modal (`closeOnBackdrop:false`) → 6-digit code; only if `hasPermissionToChange2fa`.
  - Preferences: timezone (`Intl.supportedValuesOf('timeZone')` in search-dropdown), date format (labelled with today's date), time format 24h/12h, language (from `LanguageService.available`), first day of week Sun/Mon/Sat, theme light/dark/system (live preview), density comfortable/compact (live preview).
  - Unsaved guard counts non-form dirtiness (`dirtyExtra`: avatar pick, toggle flips).
- ESS needs: this page almost as-is (it is already self-service); add filtering of `he/yi` in language list.

### B4.2 Leave — section `leave` of `/employees/:id/time-pay` (`pages/employee-leave/`, 816+661+464 lines)
- Hosted in Time & Pay with `[employeeId]` input (fallback: parent route `:id`).
- Loads in parallel: `GET employee/getLeaveRequests/:id`, `GET employee/getLeaveBalance/:id` (no window sent — server resolves the leave year), `GET employee/getLeaveProfile/:id`, `GET employee/leaveCatalog`, `GET employee/fileCatalog`; HR-only also `GET employee/getLeaveLedger/:id`; branches via `BranchSettingsService` (`branch/getBranches`, may be refused for non-HR — UNVERIFIED).
- **Permissions** (`leave-permissions.ts`, mirrors server `employeeLeave.controller`/repo):
```ts
export interface LeaveActor { actorEmployeeId: string | null; subjectEmployeeId: string; canView: boolean; canEdit: boolean; canApprove: boolean; }
isSelf(a)                = !!a.actorEmployeeId && a.actorEmployeeId === a.subjectEmployeeId
mayViewLeave(a)          = isSelf(a) || a.canView
mayCreateRequest(a)      = isSelf(a) || a.canEdit
mayEditRequest(r, a)     = a.canEdit || (isSelf(a) && (r.status === 'Draft' || r.status === 'Pending'))
mayDeleteRequest(r, a)   = mayEditRequest(r, a)
mayDecideRequest(r, a)   = a.canApprove && r.status === 'Pending' && !!a.actorEmployeeId && a.actorEmployeeId !== r.employeeId   // never own
```
  canView/canEdit/canApprove = `hrGrantFor(…, 'employeeLeaveSecurity', 'view'|'edit'|'approve')`. Setting entitlement (`saveLeaveProfile`) is HR-only (`edit`), no self fallback. Ledger/adjustments HR-only.
- **Balance card** (`.leave-balance`): title + info tooltips (`BALANCE_INFO`, `PENDING_COUNTS` "Pending requests are already counted as used…", `DAY_COUNT_RULES`); period line `yearStart – yearEnd` + basis label — never show a figure without its window; `NO_PERIOD` fallback; loud warning when `basis === 'HireAnniversaryUnavailable'` (`FALLBACK_WARNING`: anniversary year asked, no hire date, figures cover calendar year) and when basis unknown; figures Entitlement / Opening / Carry-over / Used / Remaining (Remaining tone `danger` if <0, `warn` if ≤20% of total); monthly accrual line (`availableNow`, `ENT.ACCRUED_NOTE`), skipped accrual months (before first full month / unpaid leave over threshold), net manual adjustments note, compensatory (TOIL) bucket line with next expiry, per-entitlement rows (sick-leave tiers full/half/unpaid with remaining), by-type rows with `NOT_DEDUCTED` marker; `NO_BALANCE` note; `EXCLUDES_HOLIDAYS_BALANCE` caveat when the catalogue says so. "Used" includes Pending (server definition) — the UI must not show any other remaining figure.
- No-entitlement alert (`NO_ENTITLEMENT_ALERT`) + HR button "Set entitlement"; when an employee adds a request with no entitlement a confirm modal (`NO_ENTITLEMENT_CONFIRM_TITLE/…`) asks first.
- Profile editor (HR): policy name, leave-year start (catalogue `yearStarts`: CompanyYear/HireAnniversary), annual entitlement (required ≥0), opening balance (read-only once `openingBalanceLockedAt`, `OPENING_LOCKED`), carry-over + expiry, accrual rate override + required reason when overridden, encashment eligible, air-ticket entitlement; caveat `ENTITLEMENT_NOT_CALCULATED` while `entitlementValuesCalculated === false`.
- **Request editor** — an inline panel in the Requests card (`editing() === 'new' | requestId`), not a modal. Fields: Type* (`app-search-dropdown` over `activeTypes` = catalogue types with `enabled !== false`; hint line from `entitlementHint()`: "up to N days per year/event/lifetime · max per request · full/half/unpaid pay · calendar/working days · min service months · max times · audience · verify"), Start* / End* (`app-date-field`, each change refreshes the suggestion), **Half day** (`none|first|last`, server `HALF_DAY_OPTIONS`), **Days*** (number, step 0.5 — the DECIDED figure stored and deducted; pre-filled/hinted by the server suggestion `GET employee/leaveCatalog?startDate&endDate&halfDay[&branchId]` → `suggestedDays`; "Use suggestion" button when different; null ≠ 0 → `NO_SUGGESTION`), **holiday disclaimer** when `suggestionExcludesPublicHolidays` (default true): "Excludes rest days. Public holidays are excluded only when the chosen branch has a holiday calendar.", Status (Draft|Pending only — Approved/Rejected go through decide), **Branch** (optional search-dropdown, placeholder "any"; whose holiday calendar applies; deliberately NOT defaulted to the employee's primary branch), Reason (textarea). Save → `POST employee/saveLeaveRequest {id?, employeeId, leaveType, startDate, endDate, halfDay, days, reason, branchId, status}` → returns `warnings[]` (e.g. sick-leave evidence advice) shown in a `leave-warnings` box.
- **Handover picker: NOT built.** `LeaveRequest.handoverToEmployeeId` is mapped from the API, but the form has no control for it (only the asset module uses "handover"). The leave profile has `delegateEmployeeId` (not edited either, UNVERIFIED in template). ESS must add an employee picker if the server accepts `handoverToEmployeeId` on save (verify in InvoCloudBack).
- **Request cards** (`.leave-card`): type label, `startDate → endDate` (raw ISO with `.ui-icon-arrow-right`; note `fmtDate()` exists but cards print raw dates), stored days, status pill `.leave-badge--{approved(green-soft)|pending(amber-soft)|rejected(red-soft)|cancelled(surface-2)|draft(indigo)|unknown(striped)}`, "Counted" chip when `consumesBalance && deductsBalance`, reason, "Decided on … — comment", attachments (`app-hr-file-attachments` entity `employeeLeave`, upload only if `storageConfigured && mayEdit`; medical → audited), footer actions: Edit (mayEdit), lifecycle buttons from `nextStatuses()` (Draft → Pending|Cancelled; Pending → Cancelled|Draft; Approved → Cancelled only with edit grant), Approve/Reject with comment input (mayDecide), note `NO_SELF_APPROVAL` on own pending when approver, Delete (`GET employee/deleteLeaveRequest/:id`, mayDelete).
- **Cancel** = `setStatus(r, 'Cancelled')` → re-posts `saveLeaveRequest` with the same fields + `status:'Cancelled'` (single request). Decide = `POST employee/decideLeaveRequest {requestId, decision:'Approved'|'Rejected', comment}`.
- Empty: `<app-empty-state icon="calendar" EMPTY_TITLE/EMPTY_BODY>`; loading `<app-list-skeleton rows=4 lines=2>`; errors via `describeError` block (title/hint/detail).
- ESS version needs: own balance card, own request list, new/edit/cancel/delete while Draft/Pending, attachments, holiday disclaimer, half-day, (optional) handover picker; no profile editor, no ledger, no decide controls (unless the ESS also serves managers).

**Leave types (verbatim from `services/employee-leave.service.ts`):**
```ts
export type LeaveYearBasis = 'CompanyYear' | 'HireAnniversary' | 'HireAnniversaryUnavailable' | 'Explicit';
export interface LeaveBalanceByType { leaveType: string; days: number | null; requests: number | null; deductsBalance: boolean; }
export interface LeaveBalance {
  yearStart: string | null; yearEnd: string | null; basis: LeaveYearBasis | null;
  entitlementDays: number | null; openingBalance: number | null; carryOverDays: number | null;
  usedDays: number | null;          // counts Pending + Approved
  remainingDays: number | null;     // entitlement + opening + carry-over − used
  byType: LeaveBalanceByType[];
  accrualMethod: 'upfront' | 'monthly' | null; accruedToDate: number | null; availableNow: number | null;
  byEntitlement: LeaveEntitlementRow[]; adjustments: number;
  accrualSkipped: { month: string; reason: 'beforeFirstFullMonth' | 'unpaidLeave'; unpaidDays: number }[];
  unpaidThresholdDays: number | null;
  compensatory: { earned: number; used: number; remaining: number; nextExpiry: string | null; expiryDays: number } | null;
}
export type LedgerReason = 'CORRECTION' | 'LEGAL_SETTLEMENT' | 'OPENING_BALANCE_FIX' | 'MANUAL_GRANT' | 'COMPENSATORY_EARNED' | 'OTHER';
export type LedgerBucket = 'annual' | 'compensatory';
export interface LedgerEntry { id: string; bucket: LedgerBucket; delta: number; reason: LedgerReason; comment: string; earnedOn: string | null; expiresOn: string | null; createdAt: string; createdByName: string | null; }
export interface LeaveSettings { unpaidAccrualThresholdDays: number; compensatoryExpiryDays: number; }
export interface LeaveRequest {
  id: string; employeeId: string; leaveType: string; status: string | null;
  startDate: string | null; endDate: string | null; halfDay: string | null;
  days: number | null;              // decided figure, never recomputed
  reason: string | null; handoverToEmployeeId: string | null;
  branchId: string | null;          // the request's branch (holiday calendar), NOT the employee's
  decidedBy: string | null; decidedAt: string | null; decisionComment: string | null; files: HrFile[];
}
export interface AirTicketEntitlement { isEntitled: boolean | null; class: string | null; destination: string | null; dependantsCovered: boolean | null; lastIssued: string | null; }
export interface LeaveProfile {
  policyName: string | null; leaveYearStart: string | null; annualEntitlementDays: number | null;
  openingBalance: number | null; carryOverDays: number | null; carryOverExpiry: string | null;
  encashmentEligible: boolean | null; delegateEmployeeId: string | null;
  accrualRateDays: number | null; accrualOverrideReason: string | null;
  openingBalanceLockedAt: string | null; airTicket: AirTicketEntitlement | null;
  entitlementValuesCalculated: boolean; hireDate: string | null;
}
export interface LeaveEntitlement {
  days: number | null; per: 'year' | 'event' | 'lifetime'; dayBasis: 'calendar' | 'working';
  maxPerRequest?: number; maxTimes?: number; pay: 'full' | 'half' | 'unpaid' | 'mixed';
  minServiceMonths?: number; audience?: 'female' | 'male' | 'muslim' | 'muslimFemale';
  accrualMethod?: 'upfront' | 'monthly'; source?: string; verify?: boolean;
}
export interface LeaveTypeDescriptor { key: string; labelKey: string; label?: string; deductsBalance: boolean; paid: boolean; enabled?: boolean; entitlement?: LeaveEntitlement; }
export interface RateMultiplier { multiplier: number | null; compensatoryDayAllowed?: boolean; verify?: boolean; source?: string; }
export type RateMultiplierKey = 'overtimeDaytime' | 'overtimeNighttime' | 'weeklyRestDayWorked' | 'publicHolidayWorked';
export interface LeaveEntitlementRow { leaveType: string; tier: string | null; pay: string; allowance: number; used: number; remaining: number; accrualMethod?: 'upfront' | 'monthly'; }
export interface LeaveStatusDescriptor { key: string; labelKey: string; consumesBalance: boolean; open: boolean; }
export interface LeaveCatalog {
  types: LeaveTypeDescriptor[]; statuses: LeaveStatusDescriptor[]; yearStarts: { key: string; labelKey: string }[];
  suggestedDays: number | null;               // suggestion only
  suggestionExcludesPublicHolidays: boolean;  // default true when absent
}
```
Leave endpoints: `getLeaveProfile/:id` (GET), `saveLeaveProfile` (POST, HR), `getLeaveRequests/:id`, `getLeaveBalance/:id`, `getLeaveLedger/:id` (HR), `adjustLeaveBalance` (POST, HR, append-only, mandatory comment), `leaveSettings` / `saveLeaveSettings` (`{reset:true}` resets), `saveLeaveEntitlementTypes {types}`, `resetLeaveEntitlementTypes` (GET), `rateMultipliers` / `saveRateMultipliers`, `leaveCatalog[?startDate&endDate&halfDay&branchId]`, `saveLeaveRequest`, `decideLeaveRequest`, `deleteLeaveRequest/:id` (GET). All prefixed `employee/`.

### B4.3 Schedule board + pending-leave modal — `/employees/schedule`
- `pages/employee-schedule/employee-schedule.component.ts` (846 lines): per-branch weekly grid (rows = members, columns Sat→Fri), shift chips + time-off chips (`chip chip-off`, `chip-pending` when status Pending), public holiday markers (`employee/getScheduleHolidays {branchId, from, to}` — informational only), row menu actions, modals: `shift-form`, `regular-shift-form`, `day-shifts-editor`, `timeoff-form`, `pending-leave-modal`. Data: `POST employee/getEmployeesSchedule {branchId, from, to}`; saves `saveShiftExceptions`, `saveAdditionalShifts`, `saveEmployeeSchedule`, `saveEmployeeOffDay`, `getEmployeeOffDay/:id`, `cancelEmployeeOffDays {offDayIds, reason}`; branches `branch/getBranches`. Pending count per row = distinct pending off-day ids (not days). `canApproveLeave` = `hrGrantFor(… 'employeeLeaveSecurity','approve')` as a computed (privileges hydrate late).
- Types (`employee-schedule.types.ts`): `ScheduleShift {from; to}`, `ScheduleDayOff {type; offDayId; status?: 'Draft'|'Pending'|'Approved'|'Rejected'|'Cancelled'|string}`, `ScheduleDay {date; shift[]; dayOffShift[]; employeeScheduleId}`, `ScheduleEmployee {employeeId; employeeName; avatar?; days[]}`, `EmployeeOffDayPayload {id; employeeId; branchId; type; from; to; description}`, `WEEK_DAYS` Sat..Fri, helpers `buildTimeOptions(30)`, `formatTime12`, `formatShiftRange`, `shiftsHours` (overnight aware), `noOverlaps`.
- Time-off modal (`timeoff-form`): type cards Annual leave / Sick leave / Training / Other absence reasons (inline SVG icons), member picker, date range, note; returns payload for `saveEmployeeOffDay`.
- **Pending-leave modal** (`components/pending-leave-modal/`, data `{employeeId, employeeName}`): opened from a row menu ("deciding leave is a task you sit down to do"). Loads `employee/getLeaveRequests/:employeeId`. Status filter (`app-search-dropdown`) `Pending` (default) | Approved | Rejected | Cancelled | All; type filter built from types present; select-all + per-row checkboxes; bulk bar (`SELECTED_COUNT`) with Approve/Reject (only when every selected row is Pending and user has `approve`) and Cancel (rows Draft/Pending/Approved). Approve/Reject = one `decideLeaveRequest` per id, failures counted; Cancel = single bulk `cancelEmployeeOffDays(ids)`. Result toast: none → `EMPLOYEES.SCHEDULE.CANCEL_LEAVE_SKIPPED` (error), partial → `BULK_PARTIAL`, all → `COMMON.SAVED_OK`. Selection cleared on filter change; null status reads as Approved (legacy rows). Footer `COMMON.CLOSE` (closes with `true` so board reloads).
- ESS: an employee "My schedule" read-only week view can reuse the types/helpers; whether the schedule endpoint admits self is UNVERIFIED.

### B4.4 Time & Pay shell — `pages/employee-time-pay/` (46 lines)
`sections = visibleSections(tabByKey('time-pay'), visibility())`; `<app-hr-section-tabs>` + `@switch`: `<app-employee-leave [employeeId]>`, `<app-employee-payroll [employeeId]>`, `<app-employee-eos [employeeId] [embedded]="true">`.

### B4.5 Payroll — section `payroll` (`pages/employee-payroll/`, 653 lines)
- Endpoints: `employee/payrollCatalog`, `getPayroll/:id[?query]`, `getPayrollHistory/:id`, `savePayroll` (new effective-dated row + required reason; no update path), `deletePayroll/:id`, `getBankDetails/:id`, `saveBankDetails`, `getLoans/:id`, `saveLoan`.
- Two independently gated panels: Pay (salary, components, loans) and Bank (IBAN masked `••••1234`, SWIFT, splits). Disclaimer next to `netBeforeStatutory` ("not take-home": gratuity/GOSI/WPS not implemented; `statutoryDeductionsIncluded`). Three-decimal currencies `BHD KWD OMR TND IQD JOD LYD`.
- `payroll-rules.ts` (mirrors server):
```ts
export interface PayrollActor { actorEmployeeId: string | null; subjectEmployeeId: string; canViewPay: boolean; canEditPay: boolean; canViewBank: boolean; canEditBank: boolean; }
mayViewPay(a)   = a.canViewPay  || isSubject(a)
mayViewBank(a)  = a.canViewBank || isSubject(a)      // NOT implied by viewPay
mayEditPay(a)   = a.canEditPay  && !isSubject(a)
mayEditBank(a)  = a.canEditBank && !isSubject(a)     // saveBankDetails never accepts isSelf
mayEditLoans(a) = a.canEditPay  && !isSubject(a)
isValidIban(raw)  // /^[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}$/ + per-country length table copied from server (unknown countries pass on mod-97 checksum)
maskIban(raw)     // '••••' + last 4
splitTotal / splitsAreValid  // percentages must total 100 ± 0.01 (empty = valid)
```
  Grants: `employeePayrollSecurity` `viewPay` / `editPay` / `viewBank` / `editBank`.
- Types: `PayComponent {type, direction, amount, calculation, isRecurring, effectiveFrom, effectiveTo}`, `PayrollGosi {applicable, tier, reason, employeeRatePercent, employerRatePercent, wageBasis, subjectWage, employee, employer}`, `PayrollRow {id, employeeId, effectiveFrom, basicSalary, currency, payFrequency, changeReason, changeNote, paymentMethod, socialInsuranceApplicable, wpsEnabled, gosiNumber, socialInsuranceRegisteredOn, components[], grossSalary, recurringDeductions, netBeforeStatutory, statutoryDeductionsIncluded, gosi, netAfterGosi, isCurrent, isFuture}`, `SplitAccount {bankName, iban, percentage}`, `BankDetails {id, bankName, iban, swift, accountHolderName, splitAccounts[], updatedAt, updatedBy}`, `EmployeeLoan {id, employeeId, amount, currency, instalment, startDate, repaidAmount, balance, isSettled, notes}`, `PayrollCatalog {frequencies[{key,labelKey,perYear}], paymentMethods[{key,labelKey,needsBank}], changeReasons[], componentTypes[{key,labelKey,direction}], calculationMethods: string[], statutoryCalculationsAvailable}`.
- Payroll run (HR, `/employees/payroll-run`): `employee/payrollRuns`, `getPayrollRun/:id`, `createPayrollRun {month, dayDivisor}`, `savePayrollRunLine {runId, employeeId, overrides}`, `recalculatePayrollRun`, `finalizePayrollRun`, `deletePayrollRun/:id`, `payrollDefaults`; `payslip-modal` component exists there. **No employee-facing payslip endpoint found** — ESS "My payslips" needs a server route (do not invent; verify in InvoCloudBack).
- ESS: read-only own salary/components/loans + masked bank details; nothing editable.

### B4.6 End of Service — section `end-of-service` (`pages/employee-eos/`, 534 lines)
`employee/getEos/:id`, `saveEos`, `completeEos` (irreversible: sets termination date, revokes access for this company), `getOpenAssets/:id` (clearance blockers). Every amount typed; total blank while any line undecided; "nothing is calculated" banner driven by server `statutoryCalculationsAvailable`. Grant `employeeEosSecurity/view` (no self). Types in `services/employee-eos.types.ts` (281 lines; `EosRecord {id, type, noticeGivenDate, lastWorkingDay, reason, rehireEligible, rehireReason, exitInterview{conductedBy,date,summary}, clearance[], settlement[], visaCancellationDate, accessRevokedAt, completedAt}`). ESS: probably not exposed (EOS files are confidential and the subject cannot view them).

### B4.7 Performance shell — `pages/employee-performance-tab/` (72 lines)
Sections evaluations / training / disciplinary; with fewer than two visible sections the sub-tab bar disappears; Disciplinary sub-tab shows a count reported by the section (`countChange`).

### B4.8 Evaluations — section `evaluations` (`pages/employee-evaluations/`, 450 lines)
- Endpoints: `employee/performanceCatalog`, `getReviews/:id`, `saveReview`, `deleteReview/:id`, `calibrateReview {reviewId, score, reason}`, `saveSelfAssessment {reviewId, text}`, `acknowledgeReview {reviewId, comment}`; files entity `employeePerformance`.
- Shows computed goal/competency/final scores AND the calibrated override (who/why) side by side; lifecycle flags from catalogue.
- `review-rules.ts` (mirrors server; self acts authorised by row status, never privilege):
```ts
export interface ReviewActor { actorEmployeeId: string | null; subjectEmployeeId: string; canView: boolean; canEdit: boolean; canCalibrate: boolean; }
mayViewReview(r, a)           = a.canView || isSubject(a) || isReviewer(r, a)        // reviewer = r.reviewerId
isLocked(r, statuses)         = r.isFinal ?? statusOf(r).locked ?? null
mayEditReview(r, a, s)        = a.canEdit && isLocked(r, s) !== true
mayCalibrate(r, a, s)         = a.canCalibrate && isLocked(r, s) !== true          // separate grant from edit
mayWriteSelfAssessment(r,a,s) = isSubject(a) && r.employeeId === a.actorEmployeeId && statusOf(r,s)?.employeeMayWrite === true
mayAcknowledge(r, a)          = isSubject(a) && r.employeeId === a.actorEmployeeId && r.status === 'AwaitingAcknowledgement'
weightTotal(goals); weightsAreValid(goals)  // total 100 ± 0.01; empty list valid
```
  Grants `employeePerformanceSecurity` `view` / `edit` / `calibrate` (verified in `core/auth/privileges/definitions/employeePerformanceSecurity.ts`). Other HR groups verified: `employeeAssetSecurity` `view/edit/sign`, `employeeDisciplinarySecurity` `view/edit/decideAppeal`, `employeeLeaveSecurity` `view/edit/approve`. No `employeeBenefitSecurity.ts` definition file exists yet (benefits is staged).
- Types: `ReviewGoal {title, metric, target, weight, achieved}`, `ReviewCompetency {competency, rating, comment}`, `PerformanceReview {id, employeeId, reviewCycle, status, periodStart, periodEnd, nextReviewDate, reviewerId, reviewerName, goals[], competencies[], selfAssessment, managerFeedback, pip, goalScore, competencyScore, finalScore, calibratedScore, calibrationReason, calibratedBy, calibratedAt, effectiveScore, acknowledgedAt, acknowledgementComment, isFinal, files[]}`, `ReviewStatusDescriptor {key, labelKey, employeeMayWrite, locked}`, `PerformanceCatalog {cycles[{key,labelKey,months}], statuses[], ratingScale[{value,labelKey}]}`.
- **Gap:** the evaluations section has no `self: true`, so the subject cannot reach their own reviews through the tab unless they hold `view`, yet rules allow subject read/self-assessment/acknowledge. ESS needs "My reviews" with self-assessment and acknowledge.

### B4.9 Training — section `training` (`pages/employee-training/`, 168 lines)
`getTrainings/:id`, `saveTraining`, `deleteTraining/:id`; files entity `employeeTraining`. Edit grant `employeePerformanceSecurity.edit`. `EmployeeTraining {id, employeeId, reviewId, name, provider, completionDate, expiryDate, cost, reminderDays: number[], notes, files[]}`. ESS: read-only own trainings/certificates with expiry.

### B4.10 Disciplinary — section `disciplinary` (`pages/employee-disciplinary/`, 477 lines)
- Endpoints: `employee/disciplinaryCatalog`, `getDisciplinary/:id`, `saveDisciplinary`, `deleteDisciplinary/:recordId`, `getDisciplinaryEscalation/:id` (HR only), `acknowledgeDisciplinary {recordId, acknowledged?, refusedToSign?, witnessName?}` (HR), `saveDisciplinaryStatement {recordId, statement}` (subject), `appealDisciplinary {recordId, grounds}` (subject), `decideDisciplinaryAppeal {recordId, outcome}`; files `employeeDisciplinary`.
- `isSpent` taken as sent (expired OR overturned); null = unknown, never "live". Escalation panel hidden from the subject.
- `disciplinary-rules.ts`:
```ts
export interface DisciplinaryActor { actorEmployeeId: string | null; subjectEmployeeId: string; canView: boolean; canEdit: boolean; canDecideAppeal: boolean; }
mayViewRecords(a)              = a.canView || isSubject(a)
mayViewEscalation(a)           = a.canView                         // not the subject
mayEditRecord(a)               = a.canEdit
mayWriteStatement(rec, a)      = isOwnRecord(rec, a) && rec.responseWindowOpen === true
statementWindowClosed(rec, a)  = isOwnRecord && !!rec.statementDeadline && rec.responseWindowOpen === false
mayAppeal(rec, a)              = isOwnRecord(rec, a) && !rec.appeal?.outcome
mayDecideAppeal(rec, a)        = a.canDecideAppeal && !!rec.appeal?.submittedAt && !rec.appeal?.outcome && !!a.actorEmployeeId && a.actorEmployeeId !== rec.issuedBy
mayRecordAcknowledgement(a)    = a.canEdit
acknowledgementIsComplete(i)   = i.refusedToSign ? !!i.witnessName?.trim() : i.acknowledged === true
```
- Types: `DisciplinaryAppeal {submittedAt, grounds, outcome, decidedAt, decidedBy}`, `DisciplinaryRecord {id, employeeId, warningType, severity, reason, incidentDate, reportedDate, expiryDate, statementDeadline, description, actionTaken, issuedBy, issuedByName, employeeStatement, acknowledged, acknowledgedAt, refusedToSign, witnessName, appeal, payrollImpact, notes, isSpent, responseWindowOpen, files[]}`, `DisciplinaryEscalation {level, liveCount, records[]}`, `WarningTypeDescriptor {key, labelKey, rank, endsEmployment}`, `AppealOutcomeDescriptor {key, labelKey, overturnsRecord}`, `DisciplinaryCatalog {warningTypes, severities, reasons, appealOutcomes, payrollImpactTypes}`.
- ESS: "My warnings" read list (spent/live), write statement while window open (show "window ended" otherwise), submit/resubmit appeal grounds until decided.

### B4.11 Assets — in Profile form Employment pane (`?view=employment&focus=assets`) (`pages/employee-assets/`, 395 lines)
- Endpoints: `employee/assetCatalog`, `getAssets/:id`, `getOpenAssets/:id`, `saveAsset`, `deleteAsset/:assignmentId`, files `employeeAsset`.
- `isOverdue` / `daysUntilReturn` taken as sent (only open assignments can be overdue; null = unknown).
- `asset-return-rules.ts`: `returnFieldsMode(statusKey, statuses): 'required'|'forbidden'|'unknown'` from catalogue `expectsReturn` (required → return date + inbound condition; forbidden → neither; unknown → don't enforce); `isOpenStatus(statusKey, statuses)` = `!closesAssignment` or null.
- Types: `AckStatus = 'Pending'|'Signed'|'none'`, `AckLanguage = 'en'|'ar'`, `AssetAssignment {id, employeeId, assetTag, category, description, serialNumber, value, assignedDate, expectedReturnDate, returnDate, conditionOut, conditionIn, status, notes, ackStatus, signedAt, signerName, isOverdue, daysUntilReturn, files[]}`, `AssetStatusDescriptor {key, labelKey, closesAssignment, expectsReturn}`, `AssetCatalog {categories, statuses, conditions}`.

### B4.12 Asset acknowledgement — `/employees/acknowledgements/:assignmentId` (`pages/asset-acknowledgement/`, 168 lines)
- `GET employee/getAssetAcknowledgement/:assignmentId?language=en|ar` (query param `language`, verified), `POST employee/signAssetAcknowledgement {…signature image, language…}`, PDF `GET employee/downloadAssetAcknowledgement/:acknowledgementId` (blob → `saveBlob`).
- UX: full pre-filled read-only form text (`renderedText`) in the UI language when available (`ackLanguageFor(uiLang)` → `'ar'` only for Arabic, else `'en'`), `app-signature-pad`, Clear + Confirm; `canConfirm({padEmpty, canSign, status, busy})` = `!padEmpty && canSign && status==='Pending' && !busy`; toast `EMPLOYEES.ASSETS.ACK.SAVED`; download PDF after signing. Server decides `canSign` (subject, or HR with `employeeAssetSecurity.sign` on the same device).
```ts
export interface AssetAcknowledgement {
  id: string; assignmentId: string; employeeId: string; status: 'Pending' | 'Signed' | 'Superseded';
  formVersion: number; language: AckLanguage; renderedText: string;
  assetSnapshot: { employeeName: string; category: string; description: string; serialNumber: string | null; assignedDate: string | null; assetTag: string; companyName: string | null };
  signedAt: string | null; signerEmployeeId: string | null; signerName: string | null;
  signedByRole: 'self' | 'hr' | null; signatureImage: string | null; canSign: boolean; createdAt: string | null;
}
```
- ESS: reuse directly ("My assets" list from `getAssets/:me` + sign page).

### B4.13 Benefits — STAGED (`pages/employee-benefits/`, 197 lines; tab `ready:false`)
Non-cash entitlements: `benefitCatalog`, `getBenefits/:id`, `saveBenefits`, `saveOtherBenefit`, `deleteOtherBenefit/:id` — API does not exist yet (calls degrade to empty records). Company housing vs payroll housing allowance mutually exclusive (`benefit-rules.ts`): `HOUSING_COMPONENT_KEY='housing'`, `hasHousingAllowance(components)`, `housingBlockedBy(components) → 'payrollHousingComponent'|null`, `housingConflict(isProvided, components)`, `ratePercent(raw) → number|null`, `isActiveWindow(start, end, today)`. Company vehicle is a link to an asset assignment, not a field.

### B4.14 Attendance — `/employees/attendance` (`pages/attendance-list/`, 191 lines) and `attendance/:id`
`<app-list-page>` over `POST employee/getAttendanceList {page, limit, searchTerm, sortBy}`; columns employee name, clocked in, clocked out (adjusted value + "adjusted by"), branch; row click → adjust form (`GET employee/getAttendance/:id`, `POST employee/adjustEmployeeAttendance {id, adjClockedIn|adjClockedOut: 'YYYY-MM-DD HH:mm' local, type}`); per-cell quick-edit pencil (`appTooltip`) and bulk "Adjust attendance" (modal `AttendanceQuickAdjustModalComponent`, size `md`). Type `AttendanceSummary` (in `models/employee.types.ts`). ESS: a read-only "My attendance" would need a self-scoped endpoint (UNVERIFIED whether `getAttendanceList` filters by self for non-HR).

### B4.15 Other employee pages (HR side, for reference)
Employees list (`employee/getEmployeeList`), employee form wizard (manifest-driven fields: `employee/fieldManifest`, `getEmploymentLookups`, validators in `services/employee-validators.ts`, `manifest-form.util.ts`), invitation (`getEmployeeByEmail`, `saveInvitedEmployee`), privileges list/form/role dashboard, access requests (`getAccessRequests`, `resolveAccessRequest {id, action, grantedUntil}`, `archiveAccessRequests`), holiday calendars (`holidayCalendars`, `saveHolidayCalendar`, `deleteHolidayCalendar/:id`), leave types, GOSI settings, payouts, tips, service team, employee view (read-only rail layout), employee overview (unrouted).

## B5. Reusable models (`models/employee.types.ts`, verbatim core)
```ts
export interface EmployeeAvatar { defaultUrl: string; }
export interface EmployeeSummary { id: string; name: string; email: string; avatar: string; admin: boolean; superAdmin: boolean; user: boolean; isDriver: boolean; isSalesPerson?: boolean; isInvitedUser: boolean; branchId: string; }
export interface EmployeeAddress { country?: string; city?: string; block?: string; road?: string; building?: string; flat?: string; postalCode?: string; }
export interface EmergencyContact { name?: string; relationship?: string; phone?: string; isPrimary?: boolean; }
export interface EmployeeDependent { name?: string; relationship?: string; dateOfBirth?: string | null; cprNumber?: string; isInsured?: boolean; isOnVisa?: boolean; }
export interface EmployeeEducation { level?: string; institution?: string; graduationYear?: number | null; fieldOfStudy?: string; }
export interface EmployeeProfile { nameAr?: string; employeeNumber?: string; mobile?: string; personalEmail?: string; gender?: string; dateOfBirth?: string | null; nationality?: string; maritalStatus?: string; languages?: string[]; address?: EmployeeAddress; emergencyContacts?: EmergencyContact[]; dependents?: EmployeeDependent[]; education?: EmployeeEducation[]; [k: string]: any; }
export interface EmploymentHistoryEntry { date?: string; field?: string; from?: string; to?: string; reason?: string; actor?: string; }
export interface EmployeeEmployment { seniorityDate?: string | null; employmentType?: string; status?: string; department?: string; position?: string; jobGrade?: string; reportsTo?: string | null; isDepartmentHead?: boolean; costCenter?: string; probationMonths?: number | null; contractStartDate?: string | null; contractEndDate?: string | null; noticePeriodDays?: number | null; weeklyHours?: number | null; history?: EmploymentHistoryEntry[]; [k: string]: any; }
export interface EmployeeDetails extends EmployeeSummary {
  formStatus?: 'new' | 'edit'; password: string; passCode: string; MSR: string; base64Image: string;
  companyId: string; companyGroupId: string | null; createdAt: string; apply2fa: boolean | null; hasPermissionToChange2fa: boolean;
  branches: any[]; privileges: any; privilegeId: string | null; mediaId: string | null; mediaUrl: EmployeeAvatar;
  resetPasswordDate: string | null; hireDate: string | null; terminationDate: string | null;
  hasSystemAccess?: boolean; isHrDataOwner?: boolean; profile?: EmployeeProfile; employment?: EmployeeEmployment;
}
export interface PagedResult<T> { list: T[]; count: number; pageCount: number; startIndex: number; lastIndex: number; }
export type PrivilegeActions = Record<string, { access: boolean; [k: string]: any }>;
export type Privilege = Record<string, { actions?: PrivilegeActions; [k: string]: any }>;
```
Note (feature flags file): `profile`/`employment` jsonb groups are only persisted once the backend columns exist (`hr.profile` flag); before that `saveEmployee` silently drops them.
`models/employee-catalogs.ts`: country list (GCC first, then by localised name) and `LANGUAGE_CODES` (no he/yi) + `codeOptions()` building `{value,label}` via `Intl.DisplayNames`.

## B6. What a self-service portal needs (summary)
| ESS screen | Reuse | Endpoint(s) (existing) | Notes |
|---|---|---|---|
| Profile & preferences | My Account page as-is | `employee/getEmployee/:id`, `saveEmployee`, `getEmployeeOptions`, `setEmployeeOptions` | filter he/yi |
| My leave | leave component minus HR parts; `leave-permissions.ts` | `getLeaveBalance/:me`, `getLeaveRequests/:me`, `leaveCatalog`, `saveLeaveRequest`, `deleteLeaveRequest/:id`, `fileCatalog`, `uploadFile`, `getFileUrl`, `deleteFile` | cancel = status `Cancelled`; add handover picker only after verifying server |
| Approvals (manager) | pending-leave modal | `getLeaveRequests/:id`, `decideLeaveRequest`, `cancelEmployeeOffDays` | never own requests |
| My assets + sign | pending-acknowledgements + asset-acknowledgement page | `getAssets/:me`, `getAssetAcknowledgement`, `signAssetAcknowledgement`, `downloadAssetAcknowledgement` | server `canSign` |
| My reviews | evaluations + `review-rules.ts` | `getReviews/:me`, `performanceCatalog`, `saveSelfAssessment`, `acknowledgeReview` | tab currently has no `self` |
| My trainings | training section read-only | `getTrainings/:me` | |
| My warnings | disciplinary + `disciplinary-rules.ts` | `getDisciplinary/:me`, `disciplinaryCatalog`, `saveDisciplinaryStatement`, `appealDisciplinary` | hide escalation |
| My pay | payroll read-only + `payroll-rules.ts` | `getPayroll/:me`, `getPayrollHistory/:me`, `getBankDetails/:me`, `getLoans/:me`, `payrollCatalog` | section has no `self`; payslip endpoint for employees NOT found |
| My schedule / attendance | schedule types/helpers | UNVERIFIED self access | |

All HR writes/reads must: use `hrGrantFor` (default-deny) for any HR-only control, treat `success:false` with HTTP 200 as failure, show errors through `describeError`, map numeric strings with `num()`, never recompute server-derived figures (balance, overdue, isSpent, days), and read lifecycle flags from catalogues rather than hardcoding.
