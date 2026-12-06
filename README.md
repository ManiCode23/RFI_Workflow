# RoadTrack RFI — Highway RFI Workflow & Layer-Wise Progress Monitoring

RoadTrack RFI is a full-stack web application built for highway and road construction teams to manage Requests for Inspection (RFIs) and measure physical progress accurately.

On many road projects, weekly progress spreadsheets are compiled separately from site inspection records and rarely match what has actually been approved on the ground. RoadTrack RFI fixes this by making **approved RFI segments the single source of truth** for progress. Every kilometer of progress is calculated directly from verified site approvals, and the server enforces structural pavement order along every meter of road chainage.

---

## Key Capabilities

- **Public Overview & Role-Based Entry**: Anyone can open the landing page (`/`) to see how the workflow and pavement layers work, then sign in using JWT authentication to jump directly into their role workspace.
- **Contractor Self-Registration Approval**: Contractors who self-register start in `PENDING_APPROVAL` status (`isActive = false`). The backend blocks login and API access until an Administrator approves the account.
- **Package Creation & Team Isolation**:
  - Admins create road packages (default 20 km, `0+000` to `20+000`) and assign a Project Manager by registered email.
  - Project Managers assign or remove Contractors and Engineers on their own packages, without being able to change user roles, create packages, or modify other PMs.
  - Non-admin users can view and act only on packages to which they are explicitly assigned.
- **Server-Enforced RFI Lifecycle**: `DRAFT → SUBMITTED → SCHEDULED → INSPECTED → APPROVED | REJECTED | PARTLY_APPROVED`, strictly validated by role on every transition. Rejected work is resubmitted as a revision (`PKG1/GSB/0042/R1`).
- **Chainage & Layer Dependency Rules**:
  - Layers follow bottom-to-top order (`Embankment → Subgrade → GSB → WMM → DBM → BC`).
  - Upper-layer RFIs are refused unless the layer below is approved across 100% of the requested stretch, naming exact missing stretches (for example, `"GSB not approved on 10+500 to 10+700"`).
  - Open and approved RFIs on the same layer cannot overlap, and overlapping approved stretches are counted only once in `km done`.
- **Partial Approval & Automatic Splitting**: Approving part of an inspected RFI immediately counts that stretch toward progress and creates a `DRAFT` revision (`.../R1`) for the rejected remainder.
- **Concurrent Engineer Protection**: Row-level PostgreSQL locking (`SELECT ... FOR UPDATE`) plus an optimistic `version` check guarantees that if two engineers act on the same RFI at the exact same moment, one succeeds and the other receives a clear `409 Conflict` message.
- **Engineering Variants Included**:
  - **Curing Time**: Per-layer waiting periods (e.g., 24h after GSB/WMM, 72h after DBM) checked across every meter of the underlying layer.
  - **Revoked Approvals**: Lab test failures can revoke an approved stretch, immediately reducing progress and flagging overlapping upper-layer RFIs as `At Risk`.
  - **Realignment Equations**: Supports chainage jumps (such as `14+600 BK = 14+450 AH`) using canonical physical linear coordinates.
  - **Minimum Stretch Length**: Enforces `>= 100 m` per RFI, except when filling an exact gap shorter than 100 m between two approved stretches.
- **Planning, Alerts & Exports**: Monthly planned vs. actual cumulative charts with days-behind calculation, stuck stretch alerts (`>30 days` idle lower layers and `>48 hours` overdue inspections), historical **As-Of-Date** progress queries, **Weekly Progress PDF** downloads, and **Strip View PNG** exports.

---

## How to Set Up and Run

### Prerequisites
- **Node.js** v20.9+ (developed and verified on Node `v24.16.0`)
- **PostgreSQL** (local instance or cloud PostgreSQL such as Neon)

### 1. Configure Environment Files
Create `backend/.env` and `frontend/.env` from the provided `.env.example` templates (see the [Required Environment Variables](#required-environment-variables-env) section at the end of this file).

### 2. Install Dependencies (One-Time Setup)
From the repository root:
```bash
npm run setup
```
*(If you skip this step, `npm run dev` will also automatically install `backend` and `frontend` dependencies when `node_modules` is missing.)*

### 3. One-Command Start (Recommended)
Run a single command from the repository root:
```bash
npm run dev
```

This single command automatically performs the entire startup flow:
1. Connects to your PostgreSQL database and syncs the Prisma schema (`npx prisma db push`).
2. Checks if the database is empty and, if so, seeds the demo accounts, road layers, sample packages (`PKG1` and `PKG2`), monthly plans, and sample RFIs (`prisma/ensureSeeded.js`). Existing data is preserved on subsequent runs.
3. Starts the Express API server on `http://localhost:4000` and the React Vite frontend on `http://localhost:5173`.

To force a clean database reset with fresh demo data at any time:
```bash
npm run dev -- --seed
```

### Seeded Demo Accounts
After initial seeding, you can sign in using any of these accounts (all use password `Password@123`):

| Role | Email | Notes |
|---|---|---|
| Admin | `admin@rfi.local` | Global access, registration approvals, package creation, overrides |
| Project Manager 1 | `pm@rfi.local` | Assigned to `PKG1` and `PKG2` |
| Project Manager 2 | `pm2@rfi.local` | Initially unassigned (useful for testing package isolation) |
| Contractor | `contractor@rfi.local` | Assigned to `PKG1` and `PKG2` |
| Engineer 1 | `engineer1@rfi.local` | Assigned to `PKG1` and `PKG2` |
| Engineer 2 | `engineer2@rfi.local` | Assigned to `PKG1` and `PKG2` (use with Engineer 1 for concurrency tests) |
| Pending Contractor | `pending.contractor@rfi.local` | Starts in `PENDING_APPROVAL` status for testing Admin approval |

---

## System Architecture

The application is split into two independent packages under one repository:

```
┌──────────────────────────────────────────────────────────────────────┐
│                     Frontend (React + Vite + Tailwind)               │
│  • Public Home Page (/), Login & Contractor Registration             │
│  • Executive Dashboard (Recharts Planned vs Actual, As-Of History)   │
│  • Interactive Road Strip View (SVG + PNG Export)                    │
│  • RFI Register, Detail Stepper, Split & Revoke Modals               │
│  • PM Package Team Console (/team) & Admin Console (/admin)          │
└──────────────────────────────────┬───────────────────────────────────┘
                                   │ REST / JSON (Authorization: Bearer JWT)
                                   ▼
┌──────────────────────────────────────────────────────────────────────┐
│                   Backend (Node.js + Express + Prisma)               │
│  • Auth & RBAC Middleware (JWT verification, role & approval checks) │
│  • packageAccessService (package isolation & derived status)         │
│  • chainageService (zone equations, gaps, overlaps, curing, splits)  │
│  • stateMachineService (strict role + status transition table)       │
│  • rfiService (ACID transactions, FOR UPDATE row & advisory locks)   │
│  • progressService, planService, reportService (PDFKit), auditService│
└──────────────────────────────────┬───────────────────────────────────┘
                                   │ Prisma ORM
                                   ▼
┌──────────────────────────────────────────────────────────────────────┐
│                          PostgreSQL Database                         │
└──────────────────────────────────────────────────────────────────────┘
```

For full endpoint specifications and detailed architectural notes, see [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).

---

## Data Model

All business records are persisted in PostgreSQL via Prisma ([backend/prisma/schema.prisma](./backend/prisma/schema.prisma)):

1. **`User`**: Stores user identity, `bcryptjs` password hash, role (`CONTRACTOR`, `ENGINEER`, `PROJECT_MANAGER`, `ADMIN`), `approvalStatus` (`PENDING_APPROVAL`, `APPROVED`, `REJECTED`), `isActive`, and approval/rejection metadata.
2. **`Package`**: Represents a road package (`code`, `name`, `startChainageM`, `endChainageM`, `totalPhysicalLengthM`, `nextRfiSeq`, `isOnHold`).
3. **`PackageAssignment`**: Links users to packages (`packageId`, `userId`, `role`, `isActive`, `assignedById`) with a unique `(packageId, userId)` constraint to govern package-level access.
4. **`ChainageEquation`**: Stores realignment equations (`backChainageM`, `aheadChainageM`, `sequenceOrder`) for packages where station numbering jumps.
5. **`Layer`**: Defines the bottom-to-top pavement stack (`sequenceOrder`, `code`, `name`, `curingHours`, `minLengthM`, `colorHex`).
6. **`Rfi`**: Tracks each RFI (`rfiNumber`, `baseNumber`, `revision`, `parentRfiId`, zone-aware stationing and canonical `[physStartM, physEndM)`, `status`, `version` for concurrency, `atRisk` flag, and actor timestamps).
7. **`RfiApprovedSegment`**: Records the exact approved stretches (`[physStartM, physEndM)`, `status = ACTIVE | REVOKED`, `approvedAt`, `revokedAt`, `revocationReason`). This table is the sole source of truth for progress.
8. **`MonthlyPlan`**: Stores monthly and cumulative planned km per package and layer (`(packageId, layerId, month)` unique).
9. **`AuditLog`**: Immutable history of every change (`actorId`, `actorRole`, `packageId`, `rfiId`, `entityType`, `entityId`, `action`, `field`, `oldValue`, `newValue`, `reason`, `createdAt`).

---

## Assumptions & Design Decisions

To handle edge cases cleanly and predictably, the system makes the following explicit assumptions:

1. **Integer-Meter Half-Open Intervals `[start, end)`**: All chainages (e.g., `10+000` to `10+500`) are converted to integer meters (`[10000, 10500)`) to eliminate floating-point rounding bugs. Adjacent stretches like `10+000–10+500` and `10+500–11+000` share a boundary point without overlapping.
2. **Canonical Physical Coordinates for Realignments**: When a package has a chainage jump (such as `14+600` jumping back to `14+450`), station labels repeat. Every RFI maps its start/end stations and optional alignment zones into linear physical road meters `[physStartM, physEndM)` so lengths, overlaps, and the strip view remain exact.
3. **Minimum-Length Rule & Revisions**: New RFIs must span at least `minLengthM` (default `100 m`), except when filling an exact gap shorter than `100 m` bounded on both sides by active approved stretches on the same layer. Revisions created when an Engineer partly approves an RFI are also exempt so contractors are never deadlocked on a short rejected remainder.
4. **Validation on Both Creation and Submission**: Lower-layer coverage, curing time, non-overlap, and minimum-length rules are checked when creating a `DRAFT` and re-checked on `SUBMIT` (in case a lower-layer approval was revoked while an RFI sat in Draft).
5. **Derived Package Status**: Rather than relying on manual status edits that could drift from reality, package status (`Not Started`, `In Progress`, `Completed`) is derived automatically from RFIs and approved progress, with `On Hold` explicitly controlled by Admin.
6. **Self-Registration & Role Provisioning**: Public self-registration is intentionally limited to `CONTRACTOR` accounts in `PENDING_APPROVAL` state. Engineer, Project Manager, and Admin accounts are provisioned by an Admin, and Project Managers can only assign or remove existing approved Contractors and Engineers on packages they manage.
7. **Dual-Layer Concurrency Protection**: Every state transition uses `SELECT ... FOR UPDATE` row locks inside a Prisma ACID transaction combined with an optimistic `version` check, while RFI creations/submissions take a per-package-layer PostgreSQL advisory lock (`pg_advisory_xact_lock`).

---

## Running Automated Tests

```bash
# Run all unit and integration tests (5 test files, 28 tests)
npm test

# Run unit tests only (chainage, state machine, schemas, package statuses)
npm run test:unit

# Run live PostgreSQL API integration tests (JWT, approvals, package isolation, concurrency)
npm run test:integration
```

---

## Required Environment Variables (`.env`)

Before running the project, create `.env` files in **both** `backend/` and `frontend/` (you can copy from `backend/.env.example` and `frontend/.env.example`). Never commit `.env` files with real secrets.

### 1. Backend (`backend/.env`)
```env
PORT=4000
NODE_ENV=development
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/rfi_workflow?schema=public"
CORS_ORIGIN="http://localhost:5173"

# JWT Authentication
JWT_SECRET="replace-with-a-strong-random-256-bit-secret"
JWT_EXPIRES_IN="7d"
```

| Variable | Required | Description |
|---|---|---|
| `PORT` | No (default `4000`) | Port on which the Express backend API listens. |
| `NODE_ENV` | No (default `development`) | Environment mode (`development` or `production`). In `development`, local `localhost` / `127.0.0.1` origins are automatically allowed by CORS. |
| `DATABASE_URL` | **Yes** | PostgreSQL connection string used by Prisma ORM (local Postgres or cloud Postgres like Neon). |
| `CORS_ORIGIN` | Yes in production | Comma-separated frontend origin(s) permitted to access the API, e.g. `http://localhost:5173`. |
| `JWT_SECRET` | **Yes** | Secret key used to sign and verify JWT Bearer tokens (required in `production`; use a strong random secret). |
| `JWT_EXPIRES_IN` | No (default `7d`) | Lifetime of issued JWT session tokens (e.g., `1d`, `7d`, `12h`). |

### 2. Frontend (`frontend/.env`)
```env
VITE_API_BASE_URL="http://localhost:4000/api"
```

| Variable | Required | Description |
|---|---|---|
| `VITE_API_BASE_URL` | No (default `http://localhost:4000/api`) | Base URL of the backend REST API used by Axios. Can also be set to `/api` when routing through Vite's built-in dev proxy. |
