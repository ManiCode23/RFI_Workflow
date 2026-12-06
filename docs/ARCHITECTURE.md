# System Architecture & Technical Design: Road RFI Workflow & Layer-Wise Progress Monitoring

## 1. Functional & Non-Functional Requirements

### 1.1 Functional Requirements
- **Source of Truth**: Approved RFI segments are the **only** source of layer-wise physical progress (`km done`). No manual progress overrides exist.
- **Configurable Hierarchy & Packages**:
  - Road packages (e.g., `PKG1`, `PKG2`), default 20 km (`0+000` to `20+000`), managed by Admin.
  - Road layers ordered bottom-to-top (default: `1. Embankment`, `2. Subgrade`, `3. GSB`, `4. WMM`, `5. DBM`, `6. BC`), with configurable curing times (Variant A) and minimum length rules (Variant D).
- **Strict Server-Side State Machine (Core Req #1)**:
  - Allowed statuses: `DRAFT → SUBMITTED → SCHEDULED → INSPECTED → APPROVED | REJECTED | PARTLY_APPROVED`.
  - Allowed transitions enforced strictly on server by role:
    - `DRAFT → SUBMITTED` (`CONTRACTOR`)
    - `SUBMITTED → SCHEDULED` (`ENGINEER`)
    - `SCHEDULED → INSPECTED` (`ENGINEER`)
    - `INSPECTED → APPROVED` (`ENGINEER`)
    - `INSPECTED → REJECTED` (`ENGINEER`)
    - `INSPECTED → PARTLY_APPROVED` (`ENGINEER`)
  - Rejected work is resubmitted as a new revision with incremented suffix (`PKG1/GSB/0042/R1`, `R2`, ...).
- **Layer Dependency & Non-Overlap Rules (Core Req #2)**:
  - Layer `k` (`k > 1`) can only be requested on `[start, end)` if Layer `k - 1` has active `APPROVED` coverage across **every meter** of `[start, end)`.
  - Missing coverage returns a deterministic error naming exact missing chainage stretches (e.g. `"GSB not approved on 10+500 to 10+700"`).
  - Two open (`DRAFT`, `SUBMITTED`, `SCHEDULED`, `INSPECTED`) or `APPROVED` segments on the same package + layer may never overlap.
- **Partial Approval & Splitting (Core Req #3)**:
  - On an `INSPECTED` RFI covering `[A, B)`, Engineer can approve one or more sub-stretches (e.g. `[10+000, 10+300)`) and reject the complement (`[10+300, 10+500)`).
  - Original RFI transitions to `PARTLY_APPROVED`, approved segment(s) are persisted and immediately count toward `km done`, and each contiguous rejected remainder automatically spawns a `DRAFT` revision (`.../R1`, or `R1a/R1b` if split into two non-adjacent rejected ends) for the Contractor to remediate and submit.
- **Progress Calculation & Interactive Strip View (Core Req #4)**:
  - `km done` for a package + layer = union length (in km, overlapping intervals counted once) of active (non-revoked) `APPROVED` segments.
  - Strip View: horizontal axis = chainage (physical distance mapped to chainage labels including realignment markers), vertical axis = layers bottom-to-top (or top-to-bottom road cross-section view with clear layer rank), color-coded by status (`Approved`, `Under Inspection`, `Rejected`, `Not Started`, plus `At Risk` / `Revoked` indicators). Clicking any stretch opens a detail drawer listing all RFIs intersecting that stretch.
- **Monthly Plan vs Actual (Core Req #5)**:
  - Project Manager uploads/imports a monthly plan (CSV or structured table: package, layer, month, planned cumulative/monthly km).
  - Dashboard displays planned vs actual cumulative km time-series chart per layer and computes **days behind/ahead** schedule.
- **Stuck Stretches & SLA Monitoring (Core Req #6)**:
  - **Idle Approved Stretches**: Stretches where Layer `k` was approved `> 30 days` ago and Layer `k + 1` has not started (`0` open/approved RFIs covering that stretch).
  - **Overdue Inspections**: Open RFIs in `SUBMITTED` or `SCHEDULED` waiting `> 48 hours` without inspection completion.
- **Concurrency Protection (Core Req #7)**:
  - Two engineers acting simultaneously on the same RFI: guarded by PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) + optimistic version check (`version` column) inside a single ACID transaction. Only one succeeds; the other receives `409 Conflict` with a clear explanation.
- **Complete Audit Trail (Core Req #8)**:
  - Every entity creation, state change, split, revocation, plan upload, and admin config change creates an immutable `AuditLog` entry (`actorId`, `actorRole`, `entityType`, `entityId`, `action`, `field`, `oldValue`, `newValue`, `metadata`, `createdAt`).
- **Variants Implemented**:
  - **Variant A (Curing Time)**: Configurable `curingHours` per layer (e.g., `GSB = 24h`, `DBM = 72h`). Layer `k` cannot be raised/submitted until `now >= approvedAt + curingHours` across the entire requested stretch of Layer `k - 1`.
  - **Variant B (Revoked Approval)**: Engineer can revoke an approved stretch on lab-test failure. Approved segment is marked `REVOKED`, progress drops immediately, and all overlapping upper-layer RFIs (open or approved) are flagged `atRisk = true` with reason.
  - **Variant C (Realignment / Chainage Equations)**: Package supports chainage equations (e.g. `14+600` back to `14+450`). All interval math uses canonical physical linear meters `[physStartM, physEndM)` mapped bijectively via zone equations, keeping lengths, overlaps, and strip view accurate.
  - **Variant D (Minimum Length)**: Configurable `minLengthM` (default `100 m`). An RFI must be `>= 100 m` unless it exactly fills a gap `< 100 m` bounded on both sides by active approved stretches on that layer (or is a revision of a split/rejected remainder).
- **Stretch Features Implemented**:
  - **As-Of-Date Progress**: Query `km done` on any historical date (`?asOf=YYYY-MM-DD`).
  - **Weekly Progress PDF**: Server-generated downloadable PDF report per package summarizing layer-wise km done, planned vs actual, pending inspections, and stuck stretches.
  - **Strip View PNG Export**: Client-side high-DPI PNG export of the interactive road strip view.

### 1.2 Non-Functional Requirements
- **Strict Separation**: Standalone `backend/` (Node.js + Express + Prisma + PostgreSQL) and `frontend/` (React + JS + Vite + Tailwind + Shadcn-style UI + Recharts + Axios).
- **Data Integrity**: Integer-meter precision for all chainage calculations (zero floating-point rounding drift), ACID transactions for all RFI mutations and splits.
- **Security**: Clerk JWT verification in production, server-side RBAC middleware on every route, Zod request validation, parameterized Prisma queries, CORS & Helmet headers.
- **Observability & Auditability**: Structured error responses (`{ error: { code, message, details } }`), immutable audit logs.

---

## 2. User Roles & Permissions Matrix

| Capability / Action | Contractor | Engineer | Project Manager | Admin |
|---|:---:|:---:|:---:|:---:|
| View packages, layers, RFIs, strip view, dashboard | Assigned / All | Assigned / All | All | All |
| Create Draft RFI (`POST /rfis`) | Yes | No | No | No |
| Edit Draft RFI (`PATCH /rfis/:id`) | Yes (own) | No | No | No |
| Submit RFI (`Draft → Submitted`) | Yes | No | No | No |
| Create Revision from Rejected RFI (`R1`) | Yes | No | No | No |
| Schedule Inspection (`Submitted → Scheduled`) | No | Yes | No | No |
| Record Inspection (`Scheduled → Inspected`) | No | Yes | No | No |
| Approve / Reject / Partial Approve (`Inspected → ...`) | No | Yes | No | No |
| Revoke Approved Segment (Variant B) | No | Yes | No | No |
| Upload / Edit Monthly Plan | No | No | Yes | No |
| View Historical Progress / Export PDF & PNG | Yes | Yes | Yes | Yes |
| Configure Packages, Chainage Equations, Layers, Curing | No | No | No | Yes |
| Manage Users & Roles | No | No | No | Yes |
| View Full System Audit Trail | Read (RFI) | Read (RFI) | Read | Full |

---

## 3. System Architecture

```
+-------------------------------------------------------------------------+
|                           React + Vite Frontend                         |
|  - Clerk Auth (@clerk/clerk-react) + Role Context                       |
|  - Role Dashboards (Contractor, Engineer, PM, Admin)                    |
|  - Interactive Road Strip View (SVG + PNG Export)                       |
|  - Planned vs Actual Charts (Recharts)                                  |
|  - Axios API Client (auto attaches Bearer JWT & handles 409 conflicts)  |
+------------------------------------+------------------------------------+
                                     | REST / JSON (HTTPS)
                                     v
+-------------------------------------------------------------------------+
|                        Node.js + Express Backend                        |
|  - Middleware: Clerk JWT Auth / Dev Auth, RBAC Guard, Zod Validator     |
|  - Controllers: Thin HTTP adapters                                      |
|  - Domain Services (Pure + Transactional):                              |
|      * chainageService (equations, parsing, interval algebra, gaps)     |
|      * stateMachineService (strict role + transition validation)        |
|      * rfiService (raise, submit, schedule, inspect, decide, split)     |
|      * progressService (union km, as-of-date, strip segments, stuck)    |
|      * planService (monthly CSV/JSON import, cumulative, days-behind)   |
|      * reportService (PDFKit weekly package report)                     |
|      * auditService (immutable field-level diffs)                       |
+------------------------------------+------------------------------------+
                                     | Prisma ORM (ACID + Row Locks)
                                     v
+-------------------------------------------------------------------------+
|                            PostgreSQL 17 DB                             |
|  Users, Packages, ChainageEquations, Layers, Rfis, RfiApprovedSegments, |
|  MonthlyPlans, AuditLogs                                                |
+-------------------------------------------------------------------------+
```

---

## 4. PostgreSQL Database Schema (Prisma Models)

- **`User`**: `id (uuid)`, `clerkId (unique, nullable for pre-seeded invites)`, `email (unique)`, `name`, `role (CONTRACTOR | ENGINEER | PROJECT_MANAGER | ADMIN)`, `isActive`, `createdAt`, `updatedAt`.
- **`Package`**: `id (uuid)`, `code (unique, e.g. PKG1)`, `name`, `startChainageM (int, 0)`, `endChainageM (int, 20000)`, `totalPhysicalLengthM (int)`, `nextRfiSeq (int)`, `createdAt`, `updatedAt`.
- **`ChainageEquation`**: `id (uuid)`, `packageId (FK)`, `sequenceOrder (int)`, `backChainageM (int, e.g. 14600)`, `aheadChainageM (int, e.g. 14450)`, `description`, `createdAt`.
  - Enables computing alignment zones deterministically: Zone 0 `[0, 14600]`, Zone 1 `[14450, 20000]` with physical offset `14600 - 14450 = +150m`.
- **`Layer`**: `id (uuid)`, `code (unique, EMB, SUBGRADE, GSB, WMM, DBM, BC)`, `name`, `sequenceOrder (int, unique)`, `curingHours (int, default 0)`, `minLengthM (int, default 100)`, `colorHex`, `createdAt`.
- **`Rfi`**:
  - `id (uuid)`
  - `rfiNumber (unique, e.g. PKG1/GSB/0001 or PKG1/GSB/0001/R1)`
  - `baseNumber (e.g. PKG1/GSB/0001)`
  - `revision (int, 0 for original, 1, 2...)`
  - `parentRfiId (nullable self-FK)`
  - `packageId (FK)`, `layerId (FK)`
  - `startChainageM (int)`, `endChainageM (int)`
  - `startZone (int, default 0)`, `endZone (int, default 0)`
  - `physStartM (int)`, `physEndM (int)` — canonical linear road interval `[physStartM, physEndM)`
  - `status (DRAFT | SUBMITTED | SCHEDULED | INSPECTED | APPROVED | REJECTED | PARTLY_APPROVED)`
  - `version (int, default 1)` — optimistic concurrency + `FOR UPDATE` row lock
  - `atRisk (boolean, default false)`, `atRiskReason (text, nullable)`
  - `workDescription`, `inspectionNotes`, `decisionRemarks`, `rejectionReason`
  - `createdById (FK User)`, `scheduledById`, `inspectedById`, `decidedById`
  - `submittedAt`, `scheduledFor`, `scheduledAt`, `inspectedAt`, `decidedAt`, `createdAt`, `updatedAt`
- **`RfiApprovedSegment`**:
  - `id (uuid)`
  - `rfiId (FK)`
  - `packageId (FK)`, `layerId (FK)`
  - `startChainageM (int)`, `endChainageM (int)`, `startZone (int)`, `endZone (int)`
  - `physStartM (int)`, `physEndM (int)`
  - `status (ACTIVE | REVOKED)`
  - `approvedAt (DateTime)`, `approvedById (FK)`
  - `revokedAt (DateTime, nullable)`, `revokedById (FK, nullable)`, `revocationReason (text, nullable)`
- **`MonthlyPlan`**:
  - `id (uuid)`, `packageId (FK)`, `layerId (FK)`, `month (DateTime - 1st of month)`, `plannedKm (Decimal/Float)`, `cumulativePlannedKm (Float)`, `uploadedById (FK)`, `createdAt`, `updatedAt`. Unique `(packageId, layerId, month)`.
- **`AuditLog`**:
  - `id (uuid)`, `entityType`, `entityId`, `rfiId (nullable FK)`, `action`, `field`, `oldValue (jsonb/text)`, `newValue (jsonb/text)`, `actorId (FK)`, `actorRole`, `reason`, `createdAt`.

---

## 5. Backend API Endpoints

### Auth & Reference Data
- `GET /api/health` — DB health check
- `GET /api/me` — Current authenticated user profile & role
- `GET /api/packages` — List packages with chainage equations
- `POST /api/packages` (`ADMIN`) — Create package
- `PATCH /api/packages/:id` (`ADMIN`) — Update package / add chainage equations
- `GET /api/layers` — List ordered layers with curing hours & min length
- `PUT /api/layers/order` (`ADMIN`) — Configure layer sequence, curing hours, min length
- `GET /api/users` (`ADMIN`) — List users
- `POST /api/users` (`ADMIN`) — Create/invite user with role
- `PATCH /api/users/:id` (`ADMIN`) — Update role/status

### RFI Lifecycle & Workflow
- `GET /api/rfis` — Filter by `packageId`, `layerId`, `status`, `atRisk`, `physStartM`, `physEndM`, `search`
- `GET /api/rfis/:id` — Full RFI details, approved segments, revisions, and audit trail
- `POST /api/rfis` (`CONTRACTOR`) — Raise RFI (Draft, or `submitNow: true`); enforces layer-below, curing, overlap, min-length
- `PATCH /api/rfis/:id` (`CONTRACTOR`) — Edit Draft RFI; re-validates rules
- `POST /api/rfis/:id/submit` (`CONTRACTOR`) — `DRAFT → SUBMITTED`
- `POST /api/rfis/:id/revise` (`CONTRACTOR`) — Create next revision (`R1`, `R2`...) from a `REJECTED` RFI
- `POST /api/rfis/:id/schedule` (`ENGINEER`) — `SUBMITTED → SCHEDULED` (requires `version`, `scheduledFor`)
- `POST /api/rfis/:id/inspect` (`ENGINEER`) — `SCHEDULED → INSPECTED` (requires `version`, `inspectionNotes`)
- `POST /api/rfis/:id/decide` (`ENGINEER`) — `INSPECTED → APPROVED | REJECTED | PARTLY_APPROVED` (requires `version`; for `PARTLY_APPROVED`, accepts `approvedRanges: [{ startChainage, endChainage, startZone?, endZone? }]`, splits remainder into `DRAFT` revision(s))
- `POST /api/rfis/:id/revoke` (`ENGINEER`) — Variant B: revoke approved segment(s) on lab test failure, flag upper-layer RFIs `atRisk`

### Progress, Strip View, Plans, Alerts, Reports & Audit
- `GET /api/progress/summary` — `?packageId=...&asOf=YYYY-MM-DD`: layer-wise `kmDone`, `totalKm`, `%`, active/open/rejected counts
- `GET /api/progress/strip` — `?packageId=...&asOf=...`: normalized strip segments per layer + realignment markers + click-through RFI IDs
- `GET /api/progress/stuck` — `?packageId=...`: stretches approved `>30d` without next layer started + RFIs waiting `>48h` for inspection
- `GET /api/plans` — `?packageId=...`: monthly planned vs actual cumulative time series + days behind/ahead per layer
- `POST /api/plans/import` (`PROJECT_MANAGER`) — Bulk JSON or CSV upload of monthly planned km
- `GET /api/reports/weekly-pdf` — `?packageId=...`: streams generated PDF progress report
- `GET /api/audit-logs` — Filterable audit history (`entityId`, `rfiId`, `actorId`, `limit`)

---

## 6. Frontend Pages & Dashboard Structure

1. **App Shell & Navigation**:
   - Persistent enterprise sidebar with role badge, package selector, Clerk UserButton (or dev role switcher in `AUTH_MODE=dev`), and navigation links filtered/highlighted by role.
2. **Executive / PM Dashboard (`/`)**:
   - KPI cards: Overall Package Progress, Total Approved Layer-km, Stuck Stretches (>30d), Overdue Inspections (>48h), At-Risk RFIs.
   - Layer-wise Progress Bars + Planned vs Actual Recharts Area/Line Chart + "Days Behind" indicator table + Historical "As-Of Date" time-travel picker + Weekly PDF download button.
3. **Interactive Road Strip View (`/strip-view`)**:
   - Linear road schematic from `0+000` to `20+000` (with Realignment markers if configured), layers stacked vertically, color-coded segments (`Approved`, `Under Inspection`, `Rejected`, `Not Started`, `At Risk` hatch/border).
   - Zoom/range filter + "As-Of Date" toggle + **Export PNG** button.
   - Clicking any stretch opens a slide-over sheet listing all RFIs covering that stretch with direct links.
4. **RFI Workspace (`/rfis` & `/rfis/:id`)**:
   - Filterable table (Package, Layer, Status, At-Risk, Chainage search) with status badges and revision indicators (`PKG1/GSB/0042/R1`).
   - "Raise RFI" modal (Contractor): chainage input (`10+000` format), zone selector (shown when realignment creates duplicate station band), instant validation feedback displaying exact missing stretches / curing countdown / overlap conflicts.
   - RFI Detail View: timeline stepper, action buttons gated by role & current state, confirmation dialogs for `Approve`, `Reject`, `Partial Approve` (interactive sub-range builder), `Revoke Approval`, optimistic `version` conflict alert banner, and full field-level Audit Trail tab.
5. **Monthly Plan Manager (`/plans`)** (PM view + read-only for others):
   - CSV template download, CSV/grid upload, and layer-by-layer planned km editor.
6. **Stuck Stretches & Alerts (`/alerts`)**:
   - Two tabs: `>30 Days Idle Approved Stretches` and `>48 Hours Pending Inspections` + `At-Risk Upper Layers (Revoked Dependencies)`.
7. **Admin Console (`/admin`)**:
   - Packages & Chainage Equations manager, Layer Order & Curing/Min-Length settings, User Role management, Full System Audit Log viewer.

---

## 7. Complex Business Rules & Edge Cases

1. **Partial Approval Splitting**:
   - Suppose RFI `[10+000, 10+500)` has middle `[10+150, 10+350)` approved and left `[10+000, 10+150)` + right `[10+350, 10+500)` rejected.
   - System splits cleanly: creates approved segment `[10+150, 10+350)` on original RFI (`PARTLY_APPROVED`), and creates revision(s) `.../R1` (`[10+000, 10+150)`) and `.../R1-2` or `.../R2` (`[10+350, 10+500)`) if two disjoint remainders exist, or `.../R1` when one contiguous remainder exists (the standard `10+000..10+300` approved, `10+300..10+500` rejected case).
2. **Union Length Calculation (Overlap Counting Once)**:
   - Interval merge algorithm sorts `[physStartM, physEndM)` ascending, merges overlapping/touching intervals, and sums `(end - start) / 1000`.
3. **As-Of-Date Historical Progress**:
   - Segment counts as approved on `asOf` iff `approvedAt <= asOfEndOfDay` AND (`revokedAt == null || revokedAt > asOfEndOfDay`).
4. **Curing Time (Variant A) Across Split Lower Segments**:
   - If `[10+000, 10+500)` on GSB was approved in two RFIs (`10+000..10+300` 48h ago, `10+300..10+500` 6h ago) and GSB curing = 24h, WMM on `[10+000, 10+500)` is blocked specifically naming `"Curing period (24h) not completed for GSB on 10+300 to 10+500"`.
5. **Realignment Chainage Mapping (Variant C)**:
   - Back-equation `14+600 -> 14+450` creates overlapping station labels `[14+450, 14+600]` in Zone 0 (`phys [14450, 14600]`) and Zone 1 (`phys [14600, 14750]`).
   - An RFI spanning across the equation (`startZone=0, start=14+400` to `endZone=1, end=14+700`) maps to `phys [14400, 14850)` = `450 m`.
6. **Minimum Length Gap Exception (Variant D)**:
   - Requesting `[10+500, 10+560)` (`60 m < 100 m`) is permitted **only** if on the same layer `[?, 10+500)` and `[10+560, ?)` are both active `APPROVED` segments (exact abutment), OR it is a revision of a previously valid RFI split by partial approval.
7. **Concurrent Engineer Actions**:
   - `FOR UPDATE` row lock serializes concurrent transactions; `version` mismatch or post-commit status mismatch returns HTTP `409 Conflict`.
8. **Days Behind Schedule Calculation**:
   - Interpolates/compares current `actualKm` against the planned trajectory from `MonthlyPlan`: finds the latest date `t_equiv` on the planned curve where `plannedKm(t_equiv) == actualKm`; `daysBehind = max(0, round((today - t_equiv) / 86400s))` when `actualKm < plannedKm(today)`.

---

## 8. Phased Development Roadmap

1. **Phase 1 — Foundation & Schema**: Backend Express app, Prisma schema, PostgreSQL setup, seed script (packages, 6 layers with curing times, demo users, sample data).
2. **Phase 2 — Core Domain Engine**: Pure TypeScript/JS modules for Chainage Equations, Interval Algebra, Layer/Curing/MinLength Validation, State Machine, Partial Split, and Unit Tests.
3. **Phase 3 — Transactional Services & REST APIs**: Auth/RBAC middleware (Clerk + dev test mode), Concurrency-safe `RfiService`, `ProgressService`, `PlanService`, `ReportService` (PDF), `AuditService`.
4. **Phase 4 — Frontend Application**: Vite + React + Tailwind + Shadcn UI components, Clerk integration, Executive Dashboard + Recharts, Interactive Strip View + PNG export, RFI Lifecycle & Split Modal, Plan Import, Stuck Stretches, Admin Console.
5. **Phase 5 — Automated Verification**: Unit tests (chainage, gaps, overlaps, realignment, curing, min-length, state machine) + API Integration Tests (including the exact Panel Scenario and simultaneous dual-engineer race test).

---

## 9. Testing Strategy mapped to Assignment Requirements

| Requirement | Test Coverage |
|---|---|
| Req 1: Server State Machine | Unit + API tests verifying every allowed transition by correct role succeeds, and every disallowed transition or wrong role returns `400/403`. |
| Req 2: Layer Rule & Non-Overlap | Unit + API tests: GSB `[10+000..10+500]` & `[10+700..11+000]` -> WMM `[10+000..11+000]` rejected naming `10+500 to 10+700`; overlapping open/approved RFIs rejected. |
| Req 3: Partial Approval | API test: approve `[10+000..10+300]` of `[10+000..10+500]`, verify parent `PARTLY_APPROVED`, `km done = 0.3`, child `.../R1` created for `[10+300..10+500]`. |
| Req 4: Progress & Strip View | Unit + API tests: overlapping segments counted once, strip segments & click-through RFI mapping accurate. |
| Req 5: Planned vs Actual | API test: upload monthly plan, verify cumulative km & `daysBehind` computation. |
| Req 6: Stuck Stretches | API test with backdated timestamps: verify `>30d` idle stretch and `>48h` pending RFI flagged. |
| Req 7: Two Engineers at Once | Concurrent `Promise.all` integration test firing two simultaneous `POST /decide` calls on the same RFI; asserts exactly 1 `200 OK` and 1 `409 Conflict`. |
| Req 8: Audit Trail | Integration test asserting every state/field change writes an `AuditLog` with actor, old, new, timestamp. |
| Variant A (Curing) | Unit + API test: GSB approved 2h ago (24h curing) blocks WMM submission with remaining curing time error. |
| Variant B (Revocation) | API test: approve GSB -> approve WMM -> revoke GSB -> GSB `km done` drops and WMM RFI flagged `atRisk = true`. |
| Variant C (Realignment) | Unit + API test: `14+600 -> 14+450` jump; verifies crossing RFI length (`450m`), non-collision of Z0 vs Z1 `14+500`, and accurate strip view coordinates. |
| Variant D (Min Length) | Unit + API test: `<100m` rejected normally, allowed when filling exact `<100m` gap between two approved stretches. |
| Stretch Goals | API test for `?asOf=` historical date & PDF generation (`application/pdf` non-empty); UI PNG export verification. |

---

## 10. Example `.env` Files (Required Keys)

### Backend (`backend/.env.example`)
```env
PORT=4000
NODE_ENV=development
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/rfi_workflow?schema=public"
CORS_ORIGIN="http://localhost:5173"

# Clerk Authentication (obtain from https://dashboard.clerk.com)
AUTH_MODE="clerk" # Set to "dev" only for local offline testing without Clerk keys
CLERK_PUBLISHABLE_KEY="pk_test_your_clerk_publishable_key"
CLERK_SECRET_KEY="sk_test_your_clerk_secret_key"
```

### Frontend (`frontend/.env.example`)
```env
VITE_API_BASE_URL="http://localhost:4000/api"
VITE_AUTH_MODE="clerk" # Set to "dev" only for local offline testing without Clerk keys
VITE_CLERK_PUBLISHABLE_KEY="pk_test_your_clerk_publishable_key"
```
