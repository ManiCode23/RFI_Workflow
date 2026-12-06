# System Architecture & Technical Design: Road RFI Workflow & Layer-Wise Progress Monitoring

## 1. Functional & Non-Functional Requirements

### 1.1 Functional Requirements
- **Source of Truth**: Approved RFI segments are the **only** source of layer-wise physical progress (`km done`). No manual progress overrides exist.
- **Public Home Page & Role-Aware Entry**:
  - Public Home Page (`/`) is accessible without authentication, explaining the RFI workflow, 6-layer pavement hierarchy, and role capabilities.
  - Unauthenticated users see a top-right **Login** button; authenticated users see their role badge, a direct **Role Access** button (`/rfis`, `/rfis?status=SUBMITTED`, `/dashboard`, or `/admin`), and **Sign Out**.
- **JWT Authentication & Contractor Registration Approval**:
  - Email + password authentication using `bcryptjs` password hashing and signed JWTs (`Authorization: Bearer <token>`).
  - Contractors who self-register (`POST /api/auth/register`) are created with `approvalStatus = PENDING_APPROVAL` and `isActive = false`.
  - Pending and rejected accounts are strictly blocked on the backend (`POST /api/auth/login` and `requireAuth` middleware) until an Admin approves the registration in the Admin Console.
- **Configurable Hierarchy, Packages & Team Assignments**:
  - Road packages (e.g., `PKG1`, `PKG2`), default 20 km (`0+000` to `20+000`), managed by Admin with mandatory Project Manager assignment (`pmEmail`) at creation.
  - Package statuses derived from actual state & progress: `Not Started`, `In Progress`, `On Hold` (Admin toggle), and `Completed`.
  - Assigned Project Managers manage Contractors and Engineers on their assigned packages using registered emails; Admins retain global access and override capabilities.
  - Road layers ordered bottom-to-top (default: `1. Embankment`, `2. Subgrade`, `3. GSB`, `4. WMM`, `5. DBM`, `6. BC`), with configurable curing times (Variant A) and minimum length rules (Variant D).
- **Package-Level Access Control**:
  - Contractors, Engineers, and Project Managers can access only packages to which they have an active `PackageAssignment`.
  - Enforced server-side across packages, RFIs, progress summaries, strip view, stuck alerts, monthly plans, weekly PDF reports, and audit logs.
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
  - Original RFI transitions to `PARTLY_APPROVED`, approved segment(s) are persisted and immediately count toward `km done`, and each contiguous rejected remainder automatically spawns a `DRAFT` revision (`.../R1`, etc.) for the Contractor to remediate and submit.
- **Progress Calculation & Interactive Strip View (Core Req #4)**:
  - `km done` for a package + layer = union length (in km, overlapping intervals counted once) of active (non-revoked) `APPROVED` segments.
  - Strip View: horizontal axis = chainage (physical distance mapped to chainage labels including realignment markers), vertical axis = layers, color-coded by status (`Approved`, `Under Inspection`, `Rejected`, `Revoked`, `Not Started`, plus `At Risk` overlay). Clicking any stretch opens a detail drawer listing all RFIs intersecting that stretch.
- **Monthly Plan vs Actual (Core Req #5)**:
  - Project Manager uploads/imports a monthly plan (CSV or structured table: package, layer, month, planned km).
  - Dashboard displays planned vs actual cumulative km time-series chart per layer and computes **days behind/ahead** schedule.
- **Stuck Stretches & SLA Monitoring (Core Req #6)**:
  - **Idle Approved Stretches**: Stretches where Layer `k` was approved `> 30 days` ago and Layer `k + 1` has not started (`0` open/approved RFIs covering that stretch).
  - **Overdue Inspections**: Open RFIs in `SUBMITTED` or `SCHEDULED` waiting `> 48 hours` without inspection completion.
- **Concurrency Protection (Core Req #7)**:
  - Two engineers acting simultaneously on the same RFI: guarded by PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) + optimistic version check (`version` column) inside a single ACID transaction. Only one succeeds; the other receives `409 Conflict` with a clear explanation.
- **Complete Audit Trail (Core Req #8)**:
  - Every registration approval/rejection, package creation, PM/team assignment, removal, Admin override, RFI state change, split, revocation, plan upload, and layer config change creates an immutable `AuditLog` entry (`actorId`, `actorRole`, `packageId`, `entityType`, `entityId`, `action`, `field`, `oldValue`, `newValue`, `reason`, `createdAt`).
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
- **Security**: Signed JWT verification (`jsonwebtoken`) + `bcryptjs` password hashing, server-side RBAC + package-level assignment middleware on every route, Zod request validation, parameterized Prisma queries, CORS & Helmet headers.
- **Observability & Auditability**: Structured error responses (`{ error: { code, message, details } }`), immutable audit logs.

---

## 2. User Roles & Permissions Matrix

| Capability / Action | Contractor | Engineer | Project Manager | Admin |
|---|:---:|:---:|:---:|:---:|
| Self-register (starts `PENDING_APPROVAL`) | Yes | No | No | No |
| Approve / reject pending registrations | No | No | No | Yes |
| View packages, RFIs, strip view, dashboard | Assigned only | Assigned only | Assigned only | All |
| Create Draft / Submit / Revise RFI | Yes (assigned) | No | No | No |
| Schedule / Inspect / Approve / Reject / Split / Revoke RFI | No | Yes (assigned) | No | No |
| Upload / Edit Monthly Plan | No | No | Yes (assigned) | No |
| View Historical Progress / Export PDF & PNG | Assigned | Assigned | Assigned | All |
| Create Packages & Assign initial PM | No | No | No | Yes |
| Assign / Remove Contractors & Engineers on package | No | No | Yes (assigned) | Yes (override) |
| Assign / Revoke Project Manager or toggle Package On Hold | No | No | No | Yes |
| Configure Layers, Curing, Users & Roles | No | No | No | Yes |
| View Audit Trail | Assigned packages | Assigned packages | Assigned packages | Full system |

---

## 3. System Architecture

```
+-------------------------------------------------------------------------+
|                           React + Vite Frontend                         |
|  - Public Home Page (/) + JWT Login / Contractor Registration Dialog    |
|  - Role Dashboards, PM Team Console (/team), Package Details (/packages)|
|  - Interactive Road Strip View (SVG + PNG Export)                       |
|  - Planned vs Actual Charts (Recharts)                                  |
|  - Axios API Client (attaches Bearer JWT & handles 403/409 responses)   |
+------------------------------------+------------------------------------+
                                     | REST / JSON (HTTP/HTTPS)
                                     v
+-------------------------------------------------------------------------+
|                        Node.js + Express Backend                        |
|  - Middleware: JWT Auth (requireAuth), RBAC Guard, Zod Validator        |
|  - Domain Services:                                                     |
|      * packageAccessService (package isolation, derived package status) |
|      * chainageService (equations, parsing, interval algebra, gaps)     |
|      * stateMachineService (strict role + transition validation)        |
|      * rfiService (raise, submit, schedule, inspect, decide, split)     |
|      * progressService (union km, as-of-date, strip segments, stuck)    |
|      * planService (monthly CSV/JSON import, cumulative, days-behind)   |
|      * reportService (PDFKit weekly package report)                     |
|      * auditService (immutable field-level & package-scoped logs)       |
+------------------------------------+------------------------------------+
                                     | Prisma ORM (ACID + Row Locks)
                                     v
+-------------------------------------------------------------------------+
|                           PostgreSQL Database                           |
|  Users, Packages, PackageAssignments, ChainageEquations, Layers, Rfis,  |
|  RfiApprovedSegments, MonthlyPlans, AuditLogs                           |
+-------------------------------------------------------------------------+
```

---

## 4. PostgreSQL Database Schema (Prisma Models)

- **`User`**: `id (uuid)`, `email (unique)`, `name`, `passwordHash`, `role (CONTRACTOR | ENGINEER | PROJECT_MANAGER | ADMIN)`, `approvalStatus (PENDING_APPROVAL | APPROVED | REJECTED)`, `isActive`, `approvedAt`, `approvedById`, `rejectionReason`, `createdAt`, `updatedAt`.
- **`Package`**: `id (uuid)`, `code (unique, e.g. PKG1)`, `name`, `startChainageM (int, 0)`, `endChainageM (int, 20000)`, `totalPhysicalLengthM (int)`, `nextRfiSeq (int)`, `isOnHold (boolean, default false)`, `createdAt`, `updatedAt`.
- **`PackageAssignment`**: `id (uuid)`, `packageId (FK)`, `userId (FK)`, `role (UserRole)`, `isActive (boolean, default true)`, `assignedById (FK User)`, `createdAt`, `updatedAt`. Unique `(packageId, userId)`.
- **`ChainageEquation`**: `id (uuid)`, `packageId (FK)`, `sequenceOrder (int)`, `backChainageM (int, e.g. 14600)`, `aheadChainageM (int, e.g. 14450)`, `description`, `createdAt`.
- **`Layer`**: `id (uuid)`, `code (unique, EMB, SUBGRADE, GSB, WMM, DBM, BC)`, `name`, `sequenceOrder (int, unique)`, `curingHours (int, default 0)`, `minLengthM (int, default 100)`, `colorHex`, `createdAt`.
- **`Rfi`**: `id`, `rfiNumber`, `baseNumber`, `revision`, `parentRfiId`, `packageId`, `layerId`, `startChainageM`, `endChainageM`, `startZone`, `endZone`, `physStartM`, `physEndM`, `status`, `version`, `atRisk`, `atRiskReason`, descriptions/notes/reasons, actor foreign keys, lifecycle timestamps.
- **`RfiApprovedSegment`**: `id`, `rfiId`, `packageId`, `layerId`, `startChainageM`, `endChainageM`, `startZone`, `endZone`, `physStartM`, `physEndM`, `status (ACTIVE | REVOKED)`, `approvedAt`, `approvedById`, `revokedAt`, `revokedById`, `revocationReason`.
- **`MonthlyPlan`**: `id`, `packageId`, `layerId`, `month`, `plannedKm`, `cumulativePlannedKm`, `uploadedById`, `createdAt`, `updatedAt`. Unique `(packageId, layerId, month)`.
- **`AuditLog`**: `id`, `entityType`, `entityId`, `packageId (nullable FK)`, `rfiId (nullable FK)`, `action`, `field`, `oldValue`, `newValue`, `reason`, `actorId (FK)`, `actorRole`, `createdAt`.

---

## 5. Backend API Endpoints

### Health, Auth & User Approvals
- `GET /api/health` — DB health check (`authMode: 'jwt'`)
- `POST /api/auth/login` — Email/password verification; blocks `PENDING_APPROVAL`, `REJECTED`, and inactive users; returns signed JWT + safe user profile
- `POST /api/auth/register` — Self-register Contractor with `PENDING_APPROVAL` and `isActive: false` (no token issued)
- `GET /api/auth/me` — Current authenticated user profile & role
- `GET /api/users` (`ADMIN`) — List users (supports `?approvalStatus=PENDING_APPROVAL`)
- `POST /api/users` (`ADMIN`) — Provision approved user with role & password
- `POST /api/users/:id/approve` (`ADMIN`) — Approve & activate pending registration
- `POST /api/users/:id/reject` (`ADMIN`) — Reject registration with optional reason
- `PATCH /api/users/:id` (`ADMIN`) — Update name, role, active status, or password

### Packages, Status & Team Management
- `GET /api/packages` — Lists packages visible to caller (all for `ADMIN`; assigned only for others) with derived `status`, `statusLabel`, `overallPercent`, `assignedPm`, and `teamCounts`
- `GET /api/packages/:id` — Detailed package view (layer progress, PM, Contractors, Engineers, assignments, package audit logs); enforces `assertPackageAccess`
- `POST /api/packages` (`ADMIN`) — Create package with mandatory `pmEmail` assignment
- `PATCH /api/packages/:id/status` (`ADMIN`) — Toggle `isOnHold` (`On Hold` / resume)
- `PUT /api/packages/:id/equations` (`ADMIN`) — Configure realignment chainage equations
- `GET /api/packages/:id/team` — View package assignments (`assertPackageAccess`)
- `POST /api/packages/:id/team` (`ADMIN` or assigned `PROJECT_MANAGER`) — Assign user by unique registered email (PM limited to Contractors & Engineers)
- `PATCH /api/packages/:id/team/:userId` / `DELETE /api/packages/:id/team/:userId` (`ADMIN` or assigned `PROJECT_MANAGER`) — Activate/deactivate member access (PM blocked from modifying PM/Admin accounts; Admin overrides logged)

### Layers, RFIs, Progress, Plans, Reports & Audit
- `GET /api/layers` / `PUT /api/layers/order` (`ADMIN`)
- `GET /api/rfis`, `GET /api/rfis/:id`, `POST /api/rfis`, `PATCH /api/rfis/:id`, `POST /api/rfis/:id/submit`, `POST /api/rfis/:id/revise`, `POST /api/rfis/:id/schedule`, `POST /api/rfis/:id/inspect`, `POST /api/rfis/:id/decide`, `POST /api/rfis/:id/revoke` (all package-scoped via `assertPackageAccess`)
- `GET /api/progress/summary`, `GET /api/progress/strip`, `GET /api/progress/stuck` (all package-scoped)
- `GET /api/plans`, `POST /api/plans/import` (`PROJECT_MANAGER`, package-scoped)
- `GET /api/reports/weekly-pdf` (package-scoped PDF stream)
- `GET /api/audit-logs` (`ADMIN` sees full system log; non-Admins scoped to assigned packages)

---

## 6. Frontend Pages & Dashboard Structure

1. **Public Home Page (`/`) & Login (`/login`)**:
   - Accessible when logged out with top-right **Login** button (Email/Password Sign In & Contractor Self-Registration modal).
   - When logged in, top-right displays role badge, **Role Access** button, and **Sign Out**.
   - Interactive rule simulator, RFI lifecycle stepper, 6-layer cross-section, engineering control cards, and role matrix.
2. **App Shell (`AppLayout`)**:
   - Sidebar navigation (`Dashboard`, `Road Strip View`, `RFI Register`, `Monthly Plan`, `Stuck & SLA Alerts`, `Package Team` for PM, `Admin Console` for Admin), assigned package selector, user role badge, and Sign Out button.
3. **Executive / PM Dashboard (`/dashboard`)**:
   - KPIs, layer progress bars, Recharts Planned vs Actual cumulative chart, days-behind table, historical `asOf` date picker, and Weekly Progress PDF download.
4. **Interactive Road Strip View (`/strip-view`)**:
   - Horizontal chainage, stacked layers, realignment markers, `At Risk` overlay, clickable stretch RFI drawer, `asOf` snapshot, and PNG export.
5. **RFI Register & Detail (`/rfis`, `/rfis/:id`)**:
   - Filters, Raise RFI modal, lifecycle stepper, role-gated actions, Partial Approve split modal, Revoke modal, `409 Conflict` handling, and RFI audit log.
6. **Monthly Plan Manager (`/plans`)** & **Stuck & SLA Alerts (`/alerts`)**
7. **Package Team Management (`/team`)** & **Package Detail View (`/packages/:id`)**:
   - PM team management + Admin/PM package detail monitoring (status badge, layer progress, PM, Contractors, Engineers, email assignment, remove/reactivate, and package audit trail).
8. **Admin Console (`/admin`)**:
   - Packages & Monitoring (create package with PM email, status badges, click-through to `/packages/:id`), Layer Order & Curing, Users & Pending Contractor Approvals (Approve/Reject), and System Audit Log.

---

## 7. Complex Business Rules & Edge Cases
- **Partial Approval Splitting**, **Union Length Calculation**, **As-Of-Date History**, **Curing Time (Variant A)**, **Lab Revocation & At-Risk Flagging (Variant B)**, **Realignment Chainage Mapping (Variant C)**, **Minimum Length Gap Exception (Variant D)**, **Concurrent Engineer `FOR UPDATE` Row Locks**, and **Days Behind Schedule Interpolation** are enforced in backend services.
- **Self-Registration & Assignment Guards**: Pending/rejected users cannot authenticate or be assigned to packages; duplicate email registrations (`409`) and duplicate active package assignments (`409`) are rejected; PM privilege escalation (`ADMIN` / `PROJECT_MANAGER` assignment or role change) returns `403`.

---

## 8. Testing Matrix

| Test Suite | Coverage |
|---|---|
| `backend/tests/chainage.test.js` | Chainage parsing, gaps, overlaps, union km, partial split, curing time, realignment `14+600 -> 14+450`, min length gap exception (13 tests). |
| `backend/tests/stateMachine.test.js` | Valid transitions, disallowed transitions, wrong-role rejections (3 tests). |
| `backend/tests/domainRules.test.js` | Express app bootstrap, Zod schemas, realignment coordinate round-trips (4 tests). |
| `backend/tests/packageStatus.test.js` | Package status derivation: `Not Started`, `In Progress`, `On Hold`, `Completed` (4 tests). |
| `backend/tests/api.integration.test.js` | Live PostgreSQL + JWT integration suite: `401` auth checks, Contractor `PENDING_APPROVAL` registration + Admin approve/reject, PM package creation + PM restrictions + package isolation + Admin override + audit logs, Panel Scenario + dual-engineer `200`/`409` concurrency (4 tests). |

---

## 9. Example `.env` Files

### Backend (`backend/.env.example`)
```env
PORT=4000
NODE_ENV=development
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/rfi_workflow?schema=public"
CORS_ORIGIN="http://localhost:5173"

# JWT Authentication
JWT_SECRET="replace-with-a-strong-random-256-bit-secret"
JWT_EXPIRES_IN="7d"
```

### Frontend (`frontend/.env.example`)
```env
VITE_API_BASE_URL="http://localhost:4000/api"
```
