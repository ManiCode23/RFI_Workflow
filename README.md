# RoadTrack RFI — Highway RFI Workflow & Layer-Wise Progress Monitoring

A full-stack construction RFI and layer-wise road progress monitoring platform where **approved RFI segments are the sole source of progress**.

## Key Features
- **Strict Server State Machine & RBAC**: `DRAFT → SUBMITTED → SCHEDULED → INSPECTED → APPROVED | REJECTED | PARTLY_APPROVED`, strictly enforced per role (`CONTRACTOR`, `ENGINEER`, `PROJECT_MANAGER`, `ADMIN`).
- **Chainage & Layer Dependency Engine**: Enforces lower-layer coverage across every meter, prevents same-layer open/approved overlaps, and names exact missing stretches (e.g. `"GSB not approved on 10+500 to 10+700"`).
- **Partial Approval & Auto-Revision Splitting**: Approving a sub-stretch updates `km done` immediately and spawns a `DRAFT` revision (`.../R1`) for the rejected remainder.
- **Concurrency Protection**: PostgreSQL `SELECT ... FOR UPDATE` row locks + optimistic `version` checks ensure two engineers acting on the same RFI simultaneously results in one success and one `409 Conflict`.
- **All 4 Variants Implemented**:
  - **A (Curing Time)**: Per-layer curing hours enforced before upper-layer RFI creation/submission.
  - **B (Revoked Approval)**: Lab-test revocation drops progress immediately and flags overlapping upper-layer RFIs as `At Risk`.
  - **C (Realignment Equations)**: Handles chainage jumps (e.g., `14+600 BK = 14+450 AH`) with canonical physical linear coordinates.
  - **D (Minimum Length)**: Enforces `>= 100 m` unless filling an exact gap `< 100 m` between two approved stretches.
- **Stretch Features**: Historical **As-Of-Date** progress queries, **Weekly Progress PDF** export, and **Road Strip View PNG** export.

## Architecture & Documentation
See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for the complete analysis, database schema, API specification, edge cases, testing matrix, and environment variable documentation.

## Setup & Running Locally

### 1. Backend
```bash
cd backend
cp .env.example .env
# Edit .env with your PostgreSQL DATABASE_URL (and Clerk keys, or set AUTH_MODE=dev for local persona switching)
npm install
npx prisma migrate dev --name init
npm run prisma:seed
npm run dev
```

### 2. Frontend
```bash
cd frontend
cp .env.example .env
# Edit .env (set VITE_AUTH_MODE=dev if running locally without Clerk keys)
npm install
npm run dev
```

### 3. Tests
```bash
cd backend
npm run test:unit         # Runs chainage, interval, variants, and state machine tests
npm run test:integration  # Runs full API + PostgreSQL concurrency & panel scenario tests
```
