# System Architecture & Technical Design: RoadTrack RFI

This document describes the architecture, data model, business rules, API endpoints, assumptions, and verification strategy for **RoadTrack RFI** — a highway RFI workflow and layer-wise progress monitoring application.

---

## 1. Core Problem & Design Goals

In traditional road construction projects, progress reports are maintained in disconnected spreadsheets that rarely match approved site inspections. RoadTrack RFI solves this by enforcing two foundational rules:

1. **Approved RFI segments are the sole source of progress (`km done`)** — there are no manual progress overrides.
2. **The server enforces pavement construction order along the chainage** — regardless of what any client sends, invalid transitions, missing lower-layer stretches, uncured layers, overlapping RFIs, and unauthorized package accesses are blocked on the backend.

### Functional Capabilities
- **Public Home Page & JWT Authentication**: `/` is publicly accessible with a top-right Login button (or direct Role Access button when signed in). Authentication uses `bcryptjs` password hashes and signed JWTs (`Authorization: Bearer <token>`).
- **Contractor Registration Approval**: Self-registered Contractors start in `PENDING_APPROVAL` (`isActive = false`) and cannot sign in or call protected APIs until approved by an Admin.
- **Package Management & Isolation**:
  - Admins create packages (default `0+000` to `20+000`) with a mandatory assigned Project Manager (`pmEmail`).
  - Package statuses (`Not Started`, `In Progress`, `On Hold`, `Completed`) are derived from actual RFIs and approved progress, with an Admin `On Hold` toggle.
  - Project Managers manage Contractors and Engineers on packages they are assigned to; Admins retain global access and override capabilities.
  - Contractors, Engineers, and Project Managers are strictly isolated to their assigned packages.
- **State Machine**: `DRAFT → SUBMITTED → SCHEDULED → INSPECTED → APPROVED | REJECTED | PARTLY_APPROVED`, with rejected stretches resubmitted as revisions (`PKG1/GSB/0042/R1`).
- **Layer & Chainage Rules**: Bottom-to-top stack (`Embankment → Subgrade → GSB → WMM → DBM → BC`), whole-stretch lower-layer coverage checks naming exact missing intervals, same-layer non-overlap, union `km done`, and partial approval splitting.
- **Engineering Variants**:
  - **Variant A (Curing Time)**: Per-layer waiting hours (`curingHours`) verified per meter before upper-layer submission.
  - **Variant B (Revoked Approval)**: Lab failure revocation drops progress immediately and flags overlapping upper-layer RFIs `atRisk = true`.
  - **Variant C (Realignment Equations)**: Chainage jumps (e.g., `14+600 BK = 14+450 AH`) mapped to canonical physical linear meters `[physStartM, physEndM)`.
  - **Variant D (Minimum Length)**: Enforces `minLengthM` (default `100 m`), except when filling an exact gap `< 100 m` between two approved stretches or resubmitting a split revision.
- **Monitoring & Stretch Features**: Planned vs. actual cumulative km charts with days-behind calculation, stuck stretches (`>30d` idle lower layer, `>48h` overdue inspection), historical **As-Of-Date** progress queries, **Weekly Progress PDF** generation, and **Strip View PNG** export.

---

## 2. User Roles & Permissions

| Capability | Contractor | Engineer | Project Manager | Admin |
|---|:---:|:---:|:---:|:---:|
| Self-register (starts `PENDING_APPROVAL`) | Yes | — | — | — |
| Approve / reject pending registrations | — | — | — | Yes |
| View packages, dashboards, strip view, RFIs | Assigned only | Assigned only | Assigned only | All |
| Create Draft / Submit / Revise RFI | Yes (assigned) | — | — | — |
| Schedule / Inspect / Approve / Reject / Split / Revoke | — | Yes (assigned) | — | — |
| Upload Monthly Plan | — | — | Yes (assigned) | — |
| Export As-Of History / Weekly PDF / Strip PNG | Assigned | Assigned | Assigned | All |
| Create Packages & Assign initial PM | — | — | — | Yes |
| Assign / Remove Contractors & Engineers on package | — | — | Yes (assigned) | Yes (override) |
| Assign / Revoke PM, Toggle Package Hold, Configure Layers & Users | — | — | — | Yes |
| View Audit Logs | Assigned packages | Assigned packages | Assigned packages | Full system |

---

## 3. System Architecture

```
+-------------------------------------------------------------------------+
|                    React + Vite Frontend (Port 5173)                    |
|  - Public Home Page (/), Login & Contractor Registration Modal          |
|  - Tailwind CSS + Radix/Shadcn UI + Recharts                            |
|  - Interactive Road Strip View (SVG + PNG Export)                       |
|  - Role Dashboards, PM Team Console (/team), Package Details (/packages)|
|  - Axios Client (Bearer JWT + 403/409 handling)                         |
+------------------------------------+------------------------------------+
                                     | REST / JSON
                                     v
+-------------------------------------------------------------------------+
|                 Node.js + Express Backend (Port 4000)                   |
|  - Middleware: requireAuth (JWT), requireRole, Zod validation           |
|  - Services:                                                            |
|      * packageAccessService (package isolation, derived status)         |
|      * chainageService (zones, interval algebra, gaps, curing, splits)  |
|      * stateMachineService (role + transition rules)                    |
|      * rfiService (ACID transactions, FOR UPDATE + advisory locks)      |
|      * progressService (union km, as-of-date, strip view, stuck alerts) |
|      * planService (monthly import, cumulative series, days-behind)     |
|      * reportService (PDFKit weekly package report)                     |
|      * auditService (immutable audit logging)                           |
+------------------------------------+------------------------------------+
                                     | Prisma ORM
                                     v
+-------------------------------------------------------------------------+
|                           PostgreSQL Database                           |
|  User, Package, PackageAssignment, ChainageEquation, Layer, Rfi,        |
|  RfiApprovedSegment, MonthlyPlan, AuditLog                              |
+-------------------------------------------------------------------------+
```

### One-Command Orchestration (`scripts/dev.mjs`)
Running `npm run dev` from the repository root coordinates setup and startup in a single command:
1. Validates `.env` configuration and installs missing `node_modules` in `backend/` and `frontend/`.
2. Pushes the Prisma schema to PostgreSQL (`npx prisma db push`).
3. Runs `backend/prisma/ensureSeeded.js` to populate demo users, layers, and packages if the database is empty (preserving existing data on subsequent runs; `npm run dev -- --seed` forces a clean reset).
4. Launches both `backend` (`:4000`) and `frontend` (`:5173`) concurrently with prefixed logs and unified `SIGINT`/`SIGTERM` shutdown.

---

## 4. PostgreSQL Data Model

- **`User`**: `id (uuid)`, `email (unique)`, `name`, `passwordHash`, `role`, `approvalStatus (PENDING_APPROVAL | APPROVED | REJECTED)`, `isActive`, `approvedAt`, `approvedById`, `rejectionReason`, `createdAt`, `updatedAt`.
- **`Package`**: `id (uuid)`, `code (unique)`, `name`, `startChainageM`, `endChainageM`, `totalPhysicalLengthM`, `nextRfiSeq`, `isOnHold`, `createdAt`, `updatedAt`.
- **`PackageAssignment`**: `id (uuid)`, `packageId (FK)`, `userId (FK)`, `role`, `isActive`, `assignedById (FK)`, `createdAt`, `updatedAt`. Unique `(packageId, userId)`.
- **`ChainageEquation`**: `id (uuid)`, `packageId (FK)`, `sequenceOrder`, `backChainageM`, `aheadChainageM`, `description`, `createdAt`.
- **`Layer`**: `id (uuid)`, `code (unique)`, `name`, `sequenceOrder (unique)`, `curingHours`, `minLengthM`, `colorHex`, `createdAt`, `updatedAt`.
- **`Rfi`**: `id (uuid)`, `rfiNumber (unique)`, `baseNumber`, `revision`, `parentRfiId`, `packageId`, `layerId`, `startChainageM`, `endChainageM`, `startZone`, `endZone`, `physStartM`, `physEndM`, `status`, `version`, `atRisk`, `atRiskReason`, descriptions/notes/reasons, actor FKs, lifecycle timestamps.
- **`RfiApprovedSegment`**: `id (uuid)`, `rfiId`, `packageId`, `layerId`, `startChainageM`, `endChainageM`, `startZone`, `endZone`, `physStartM`, `physEndM`, `status (ACTIVE | REVOKED)`, `approvedAt`, `approvedById`, `revokedAt`, `revokedById`, `revocationReason`.
- **`MonthlyPlan`**: `id (uuid)`, `packageId`, `layerId`, `month`, `plannedKm`, `cumulativePlannedKm`, `uploadedById`, `createdAt`, `updatedAt`. Unique `(packageId, layerId, month)`.
- **`AuditLog`**: `id (uuid)`, `entityType`, `entityId`, `packageId`, `rfiId`, `action`, `field`, `oldValue`, `newValue`, `reason`, `actorId`, `actorRole`, `createdAt`.

---

## 5. Backend API Endpoints

### Health, Auth & User Management
- `GET /api/health` — Database connectivity & auth mode check
- `POST /api/auth/login` — Email/password verification; blocks `PENDING_APPROVAL`, `REJECTED`, and inactive users
- `POST /api/auth/register` — Self-register Contractor with `PENDING_APPROVAL` status (`isActive: false`)
- `GET /api/auth/me` — Authenticated user profile
- `GET /api/users` (`ADMIN`) — List users (optional `?approvalStatus=`)
- `POST /api/users` (`ADMIN`) — Provision user with role & password
- `POST /api/users/:id/approve` / `POST /api/users/:id/reject` (`ADMIN`) — Approve or reject pending registration
- `PATCH /api/users/:id` (`ADMIN`) — Update name, role, active state, or password

### Packages & Team Assignments
- `GET /api/packages` — Packages visible to caller (`ADMIN` sees all; others see assigned only) with derived status & progress
- `GET /api/packages/:id` — Package detail, layer progress, PM, Contractors, Engineers, assignments, package audit logs (`assertPackageAccess`)
- `POST /api/packages` (`ADMIN`) — Create package with mandatory `pmEmail`
- `PATCH /api/packages/:id/status` (`ADMIN`) — Toggle `isOnHold`
- `PUT /api/packages/:id/equations` (`ADMIN`) — Configure realignment chainage equations
- `GET /api/packages/:id/team` — View package team (`assertPackageAccess`)
- `POST /api/packages/:id/team` (`ADMIN` or assigned `PROJECT_MANAGER`) — Assign approved member by email
- `PATCH /api/packages/:id/team/:userId` / `DELETE /api/packages/:id/team/:userId` (`ADMIN` or assigned `PROJECT_MANAGER`) — Deactivate or reactivate access

### Layers, RFIs, Progress, Plans, Reports & Audit
- `GET /api/layers` / `PUT /api/layers/order` (`ADMIN`)
- `GET /api/rfis`, `GET /api/rfis/:id`, `POST /api/rfis`, `PATCH /api/rfis/:id`, `POST /api/rfis/:id/submit`, `POST /api/rfis/:id/revise`, `POST /api/rfis/:id/schedule`, `POST /api/rfis/:id/inspect`, `POST /api/rfis/:id/decide`, `POST /api/rfis/:id/revoke` (package-scoped)
- `GET /api/progress/summary`, `GET /api/progress/strip`, `GET /api/progress/stuck` (package-scoped)
- `GET /api/plans`, `POST /api/plans/import` (`PROJECT_MANAGER`, package-scoped)
- `GET /api/reports/weekly-pdf` (package-scoped PDF download)
- `GET /api/audit-logs` (`ADMIN` global; non-Admin scoped to assigned packages)

---

## 6. Key Assumptions & Business Rules

1. **Integer-Meter Half-Open Intervals `[start, end)`**: Chainages are converted to integer meters so boundary-touching stretches (`10+000–10+500` and `10+500–11+000`) abut cleanly without rounding errors or false overlaps.
2. **Realignment Zone Mapping (Variant C)**: When a chainage equation (e.g., `14+600 BK = 14+450 AH`) creates duplicate station numbers, each RFI stores both station/zone coordinates and canonical physical `[physStartM, physEndM)`. Stations outside the duplicate band auto-resolve their zone; stations inside the duplicate band allow explicit `startZone`/`endZone`.
3. **Partial Approval Splitting**: Approving an interior sub-stretch (e.g., `10+150–10+350` of `10+000–10+500`) splits both ends into sequential `DRAFT` revisions (`.../R1`, `.../R2`). Split revisions are exempt from the 100 m minimum length rule so contractors can always remediate rejected remainders.
4. **Curing Time Across Multiple Lower RFIs (Variant A)**: If a requested stretch spans multiple lower-layer approved segments with different `approvedAt` timestamps, every meter must satisfy `now >= approvedAt + curingHours`.
5. **Dual-Engineer Concurrency**: `SELECT ... FOR UPDATE` row locks serialize concurrent actions on the same RFI, and `version` validation returns `409 Conflict` to the second engineer.
6. **Days Behind Calculation**: Interpolates the monthly cumulative plan curve at the current date and finds the equivalent planned timestamp for `actualKm` to compute `daysBehind`.

---

## 7. Verification & Environment Configuration

### Test Suites
- `tests/chainage.test.js` (13 tests): Parsing, intervals, gaps, overlaps, union length, partial splits, curing time, realignment `14+600 -> 14+450`, minimum length gap exception.
- `tests/stateMachine.test.js` (3 tests): Allowed transitions, disallowed jumps, role rejections.
- `tests/domainRules.test.js` (4 tests): App bootstrap, Zod schemas, realignment coordinate round-trips.
- `tests/packageStatus.test.js` (4 tests): Derived `Not Started`, `In Progress`, `On Hold`, and `Completed` statuses.
- `tests/api.integration.test.js` (4 tests): End-to-end PostgreSQL + JWT suite covering `401` rejections, Contractor `PENDING_APPROVAL` registration + Admin approve/reject, PM package creation + team isolation + Admin overrides + audit logs, and the Panel Scenario + dual-engineer `200`/`409` concurrency test.

### Environment Templates
- **Backend (`backend/.env.example`)**: `PORT`, `NODE_ENV`, `DATABASE_URL`, `CORS_ORIGIN`, `JWT_SECRET`, `JWT_EXPIRES_IN`.
- **Frontend (`frontend/.env.example`)**: `VITE_API_BASE_URL`.
