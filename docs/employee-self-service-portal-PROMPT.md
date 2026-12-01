# Prompts to send with `employee-self-service-portal-spec.md`

Two NEW projects: an ESS **backend** and an ESS **frontend**. Put `employee-self-service-portal-spec.md` in each
(e.g. `docs/`). Start with Prompt A (backend). Prompt B (frontend) can start once the backend has published its API
contract (OpenAPI). The reference paths are already filled in.

---

## Prompt A — ESS backend (new Node project)

````text
You are creating a NEW backend project: the API for an Employee Self-Service (ESS) portal. It is a separate service
from our existing InvoCloudBack, but it uses the SAME PostgreSQL database and the SAME login credentials: an employee
signs in with the email + password already stored in the `Employees` table. Everything else (routes, JWT secrets,
cookie, deployment) is its own.

READ FIRST, COMPLETELY: `employee-self-service-portal-spec.md` (attached). Part 0 is the architecture, rules and
decisions; Part 1 the behaviour of every HR module you must reproduce, plus the endpoint gaps you must build; Part 2
the auth/DB/tenancy facts; Part 3 is frontend (skim only). IMPORTANT: Parts 1-2 describe the OLD InvoCloudBack, which
has NO ESS routes. Read "endpoint exists" as "behaviour to reproduce" and "recommended endpoint" as "route you build".

Reference repo (read in place, do NOT modify, do NOT copy wholesale): D:\Projects\InvoCloudBack (branch
feature/new-project). The spec was written from code on 2026-12-01 and not run against a live server; items marked
UNVERIFIED are questions. When the spec and the code disagree, the code wins, and tell me.

WHAT YOU MUST GET RIGHT
1. Login against `Employees` with the exact existing password hash (HashingALgorithm.hashPassword + HASHING_SALT;
   spec Part 2 §1.2). Prove it with test vectors taken from the old repo before writing any other auth code.
   Issue your OWN access/refresh tokens (own secrets, short access lifetime, own cookie name, revocable sessions).
   Company selection and the "must have a non-empty branches grant" rule follow Part 2 §1.2/§1.6. Reject revoked or
   terminated employees. Real login attempt limiting.
2. identity (`employeeId`, `companyId`) comes ONLY from the verified token. Every query is scoped by both.
3. You own your SQL, so you must re-implement tenancy, default-deny privileges, `isSelf` carve-outs and
   direct-manager checks (spec Part 0 §0.1, Part 1 §15, Part 2 §1.9-1.10). Do NOT replicate the security defects in
   spec Part 0 §0.5 / Part 1 §13 (e.g. create-leave-as-Approved, password change by body id, ungated cancel).
4. Reproduce the business rules that produce numbers users see (leave balance windows/basis, accrual, working-day
   suggestion with rest days + holiday calendars, leave status transitions + overlap refusal, payroll derivation, loan
   balance, review scores, disciplinary isSpent/responseWindowOpen). Copy the PURE rule modules and their tests from
   InvoCloudBack as parity fixtures (spec decision D2); never re-derive from memory.
5. Write rows the POS/back-office still read, using their storage conventions (e.g. leave requests in
   EmployeeOffDays with columns type/from/to/description), and write EmployeeAudit rows like the old modules.
6. Schema: do NOT alter existing tables or edit applied migrations; InvoCloudBack owns them. Create only your own
   `Ess*` tables, via your own migration table (e.g. pgmigrations_ess), node-pg-migrate style, never DDL by hand. A
   blocked migration runner is a finding to report, not something to route around. If you need a column on an
   existing table, stop and ask me.
7. Use a dedicated least-privilege Postgres role. Use proper HTTP status codes (401/403/404/422) and a documented
   error body (do not reproduce the old "HTTP 200 + success:false" quirk). Parse pg `numeric` strings before
   responding. Never log passwords, tokens, signatures, IBANs, salaries.
8. Publish an OpenAPI contract that the frontend project is generated against.

HOW TO WORK
- Do NOT write code yet. Reply first with: (a) your plan following spec §0.6, (b) your answers/recommendations for
  decisions D1-D10 in spec §0.7 as questions to me, (c) the exact list of tables/columns you will touch, verified
  against the migrations, (d) anything in the spec you think is wrong. Wait for my answers.
- Then build in the order of §0.6, one module at a time, each with tests (cross-tenant and not-my-row tests are
  mandatory for every endpoint) and parity tests against the old behaviour. Prove each green with a mutant (a test
  that reddens only by throwing before its assertion proves nothing).
- Do not run production builds to verify; use the type checker and tests. State plainly what you did not run
  against a real database or browser.
````

---

## Prompt B — ESS frontend (new Angular project)

````text
You are creating a NEW Angular project: the Employee Self-Service (ESS) portal frontend. It must look and behave like
our back-office portal (invo-portal2): same theme, tokens, shell, shared components, same conventions. It talks ONLY
to the new ESS backend (a separate project) through its OpenAPI contract, never to the old InvoCloudBack and never to
the database.

READ FIRST, COMPLETELY: `employee-self-service-portal-spec.md` (attached). Part 0 = architecture, product brief and
rules; Part 3 = the design system, shell, shared UI kit, conventions and code to copy, plus every HR screen already
built in invo-portal2; Parts 1-2 describe the OLD backend's behaviour (use them to understand data shapes and
rules; the ESS backend's own OpenAPI contract is the contract you code against).

Reference repo (read in place, copy patterns, do not edit): D:\Users\Invo\Downloads\angular-customizer\invo-portal2. Spec facts were read from code on
2026-12-01; UNVERIFIED items are questions. If the spec and the code disagree, the code wins and tell me.

PRODUCT: employees apply for leave and see balance, payslips, attendance, schedule, assets (with signature
acknowledgement), performance reviews (self-assessment/acknowledge), warnings (statement/appeal), trainings,
benefits, profile and password; managers approve team leave, see who is off, conduct reviews. Home screen = greeting
card + 2-column tile grid + leave-balance rings (spec §0.3) in the invo-portal2 skin.

NON-NEGOTIABLE (full list spec §0.4)
- Same stack and exact versions as invo-portal2 (Part 3 §A1), global SCSS architecture and design tokens (§A2-A4),
  shell/layout (§A6), i18n (§A7), HTTP + auth layers (§A8-A9). Mobile-first AND desktop. Arabic + English with
  RTL/LTR. NEVER offer Hebrew/Yiddish (he/yi) anywhere (the back-office switcher does not filter them: do not copy).
- No coloured edge stripes on cards. No emoji or typed glyphs: use the SVG icon classes.
- Never recompute server-derived fields (status, daysRemaining, isOverdue, balance, suggestedDays, effectiveScore...).
  Show a leave balance with its `basis` window and say used days include Pending requests. Money through a pipe that
  honours 3-decimal currencies (no raw `| currency`); net-before-statutory is not take-home pay.
- Custom dropdown instead of native <select>, appTooltip not title=, shared list/empty-state (illustrated)/modal/toast
  components, one component per folder (ts+html+scss), kebab-case routes, list state in the URL, unsaved-changes guard,
  save toast + navigate to parent. Every form validated, mirroring the server's refusal rules.
- Hide what the server would refuse (privileges, isSelf, company feature flags) but never rely on hiding for security.
- Tokens: use the ESS backend's own cookie/refresh scheme (its contract), never store signed file URLs, never log PII.

HOW TO WORK
- Do NOT write code yet. Reply first with: (a) plan following spec §0.6, (b) the screens/routes list with the API
  call each one needs, (c) questions on anything undecided (spec §0.7: D3, D5, D6, D7, D10 affect you), (d) anything
  in the spec you think is wrong. Wait for my answers.
- Then scaffold, and build module by module in the order: Home -> Leave -> Payslips -> Attendance & Schedule ->
  Assets & acknowledgement -> Performance & trainings -> Disciplinary -> Benefits -> Profile & password -> Manager
  screens -> Notifications. Show me each module before moving on.
- Verify with the template type-checker (npx ngc -p tsconfig.app.json --noEmit) and unit tests, not production
  builds. Test the pure rules files. Say plainly what you did not check in a browser, including RTL.
- Definition of done per module: lazy routes, typed service from the OpenAPI contract, en+ar i18n, loading / empty /
  error states, RTL checked, gating, validation, tests.
````
