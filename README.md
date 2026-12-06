# RoadTrack RFI — Highway RFI Workflow & Layer-Wise Progress Monitoring

A full-stack construction RFI and layer-wise road progress monitoring platform where **approved RFI segments are the sole source of progress**.

## Key Features
- **Public Home Page & Role-Aware Navigation**: Unauthenticated visitors can explore the RFI workflow, 6-layer pavement stack, and role matrix on `/`, with top-right **Login** (or direct **Role Access** buttons when signed in).
- **JWT Authentication & Contractor Registration Approval**:
  - Uses signed JWTs (`jsonwebtoken`) and `bcryptjs` password hashing.
  - Self-registered Contractors start in `PENDING_APPROVAL` status (`isActive: false`) and remain blocked on the backend until approved by an Administrator in the Admin Console.
- **Package Creation, Team Management & Isolation**:
  - Admin creates packages with a mandatory assigned Project Manager (`pmEmail`), monitors derived package statuses (`Not Started`, `In Progress`, `On Hold`, `Completed`), and can override team access or put packages on hold.
  - Assigned Project Managers can assign/remove Contractors and Engineers on their packages using registered emails, without ability to change user roles, create packages, or alter other PMs.
  - Contractors, Engineers, and Project Managers are strictly restricted on both frontend and backend to packages they are actively assigned to.
- **Strict Server State Machine & RBAC**: `DRAFT → SUBMITTED → SCHEDULED → INSPECTED → APPROVED | REJECTED | PARTLY_APPROVED`, enforced per role (`CONTRACTOR`, `ENGINEER`, `PROJECT_MANAGER`, `ADMIN`).
- **Chainage & Layer Dependency Engine**: Enforces lower-layer coverage across every meter, prevents same-layer open/approved overlaps, and names exact missing stretches (e.g., `"GSB not approved on 10+500 to 10+700"`).
- **Partial Approval & Auto-Revision Splitting**: Approving a sub-stretch updates `km done` immediately and spawns a `DRAFT` revision (`.../R1`) for the rejected remainder.
- **Concurrency Protection**: PostgreSQL `SELECT ... FOR UPDATE` row locks + optimistic `version` checks ensure two engineers acting on the same RFI simultaneously results in one success and one `409 Conflict`.
- **All 4 Variants Implemented**:
  - **A (Curing Time)**: Per-layer curing hours enforced before upper-layer RFI creation/submission.
  - **B (Revoked Approval)**: Lab-test revocation drops progress immediately and flags overlapping upper-layer RFIs as `At Risk`.
  - **C (Realignment Equations)**: Handles chainage jumps (e.g., `14+600 BK = 14+450 AH`) with canonical physical linear coordinates.
  - **D (Minimum Length)**: Enforces `>= 100 m` unless filling an exact gap `< 100 m` between two approved stretches.
- **Stretch Features & Complete Audit Trail**: Historical **As-Of-Date** progress queries, **Weekly Progress PDF** export, **Road Strip View PNG** export, and immutable audit logs for all RFI, registration, package, and team actions.

## Architecture & Documentation
See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for the complete system design, PostgreSQL schema, API specification, business rules, and testing matrix.

## Seeded Demo Accounts
Running `npm run prisma:seed` in `backend/` provisions these test accounts (all using password `Password@123`):
- **Admin**: `admin@rfi.local`
- **Project Manager (PKG1 & PKG2)**: `pm@rfi.local`
- **Project Manager 2 (Unassigned initially)**: `pm2@rfi.local`
- **Contractor (PKG1 & PKG2)**: `contractor@rfi.local`
- **Engineer 1 (PKG1 & PKG2)**: `engineer1@rfi.local`
- **Engineer 2 (PKG1 & PKG2)**: `engineer2@rfi.local`
- **Pending Contractor (awaiting Admin approval)**: `pending.contractor@rfi.local`

## Setup & Running Locally

### 1. Backend
```bash
cd backend
cp .env.example .env
# Update backend/.env with your PostgreSQL DATABASE_URL and JWT_SECRET
npm install
npx prisma db push
npm run prisma:seed
npm run dev
```

### 2. Frontend
Run in a second terminal while the backend server is running on port `4000`:
```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

### 3. Tests
```bash
cd backend
npm run test:unit         # Runs chainage, state machine, domain schema, and package status unit tests (24 tests)
npm run test:integration  # Runs live PostgreSQL + JWT auth, registration approval, package access, and concurrency tests
npm test                  # Runs all 5 test files (28 tests)
```

---

## Environment Files (`.env`) Setup

Before running the application, create a `.env` file in **both** `backend/` and `frontend/` (you can copy from `backend/.env.example` and `frontend/.env.example`). Never commit real `.env` files to Git.

### 1. Backend (`backend/.env`)
Create `backend/.env` with the following variables:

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
| `PORT` | No (default `4000`) | Port on which the Express API server listens. |
| `NODE_ENV` | No (default `development`) | Runtime environment (`development` or `production`). In `development`, localhost/127.0.0.1 origins are also permitted by CORS. |
| `DATABASE_URL` | **Yes** | PostgreSQL connection string used by Prisma ORM (local PostgreSQL or cloud Postgres such as Neon). |
| `CORS_ORIGIN` | Yes in prod | Comma-separated allowed frontend origin(s), e.g. `http://localhost:5173`. |
| `JWT_SECRET` | **Yes** | Secret key used to sign and verify JWT Bearer tokens (required in `production`; use a strong random 256-bit secret). |
| `JWT_EXPIRES_IN` | No (default `7d`) | JWT token expiration duration (e.g. `1d`, `7d`, `12h`). |

### 2. Frontend (`frontend/.env`)
Create `frontend/.env` with the following variable:

```env
VITE_API_BASE_URL="http://localhost:4000/api"
```

| Variable | Required | Description |
|---|---|---|
| `VITE_API_BASE_URL` | No (default `http://localhost:4000/api`) | Base URL of the backend REST API used by Axios. Can also be set to `/api` when using Vite's dev proxy. |
