-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('CONTRACTOR', 'ENGINEER', 'PROJECT_MANAGER', 'ADMIN');

-- CreateEnum
CREATE TYPE "RfiStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'SCHEDULED', 'INSPECTED', 'APPROVED', 'REJECTED', 'PARTLY_APPROVED');

-- CreateEnum
CREATE TYPE "SegmentStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "clerkId" TEXT,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Package" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startChainageM" INTEGER NOT NULL DEFAULT 0,
    "endChainageM" INTEGER NOT NULL DEFAULT 20000,
    "totalPhysicalLengthM" INTEGER NOT NULL DEFAULT 20000,
    "nextRfiSeq" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Package_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChainageEquation" (
    "id" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "sequenceOrder" INTEGER NOT NULL,
    "backChainageM" INTEGER NOT NULL,
    "aheadChainageM" INTEGER NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChainageEquation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Layer" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sequenceOrder" INTEGER NOT NULL,
    "curingHours" INTEGER NOT NULL DEFAULT 0,
    "minLengthM" INTEGER NOT NULL DEFAULT 100,
    "colorHex" TEXT NOT NULL DEFAULT '#3b82f6',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Layer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Rfi" (
    "id" TEXT NOT NULL,
    "rfiNumber" TEXT NOT NULL,
    "baseNumber" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "parentRfiId" TEXT,
    "packageId" TEXT NOT NULL,
    "layerId" TEXT NOT NULL,
    "startChainageM" INTEGER NOT NULL,
    "endChainageM" INTEGER NOT NULL,
    "startZone" INTEGER NOT NULL DEFAULT 0,
    "endZone" INTEGER NOT NULL DEFAULT 0,
    "physStartM" INTEGER NOT NULL,
    "physEndM" INTEGER NOT NULL,
    "status" "RfiStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "atRisk" BOOLEAN NOT NULL DEFAULT false,
    "atRiskReason" TEXT,
    "workDescription" TEXT,
    "inspectionNotes" TEXT,
    "decisionRemarks" TEXT,
    "rejectionReason" TEXT,
    "createdById" TEXT NOT NULL,
    "scheduledById" TEXT,
    "inspectedById" TEXT,
    "decidedById" TEXT,
    "submittedAt" TIMESTAMP(3),
    "scheduledFor" TIMESTAMP(3),
    "scheduledAt" TIMESTAMP(3),
    "inspectedAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Rfi_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RfiApprovedSegment" (
    "id" TEXT NOT NULL,
    "rfiId" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "layerId" TEXT NOT NULL,
    "startChainageM" INTEGER NOT NULL,
    "endChainageM" INTEGER NOT NULL,
    "startZone" INTEGER NOT NULL DEFAULT 0,
    "endZone" INTEGER NOT NULL DEFAULT 0,
    "physStartM" INTEGER NOT NULL,
    "physEndM" INTEGER NOT NULL,
    "status" "SegmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedById" TEXT NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokedById" TEXT,
    "revocationReason" TEXT,

    CONSTRAINT "RfiApprovedSegment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonthlyPlan" (
    "id" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "layerId" TEXT NOT NULL,
    "month" TIMESTAMP(3) NOT NULL,
    "plannedKm" DOUBLE PRECISION NOT NULL,
    "cumulativePlannedKm" DOUBLE PRECISION NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MonthlyPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "rfiId" TEXT,
    "action" TEXT NOT NULL,
    "field" TEXT,
    "oldValue" TEXT,
    "newValue" TEXT,
    "reason" TEXT,
    "actorId" TEXT NOT NULL,
    "actorRole" "UserRole" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_clerkId_key" ON "User"("clerkId");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Package_code_key" ON "Package"("code");

-- CreateIndex
CREATE INDEX "ChainageEquation_packageId_idx" ON "ChainageEquation"("packageId");

-- CreateIndex
CREATE UNIQUE INDEX "ChainageEquation_packageId_sequenceOrder_key" ON "ChainageEquation"("packageId", "sequenceOrder");

-- CreateIndex
CREATE UNIQUE INDEX "Layer_code_key" ON "Layer"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Layer_sequenceOrder_key" ON "Layer"("sequenceOrder");

-- CreateIndex
CREATE UNIQUE INDEX "Rfi_rfiNumber_key" ON "Rfi"("rfiNumber");

-- CreateIndex
CREATE INDEX "Rfi_packageId_layerId_status_idx" ON "Rfi"("packageId", "layerId", "status");

-- CreateIndex
CREATE INDEX "Rfi_packageId_layerId_physStartM_physEndM_idx" ON "Rfi"("packageId", "layerId", "physStartM", "physEndM");

-- CreateIndex
CREATE INDEX "Rfi_baseNumber_idx" ON "Rfi"("baseNumber");

-- CreateIndex
CREATE INDEX "RfiApprovedSegment_packageId_layerId_status_idx" ON "RfiApprovedSegment"("packageId", "layerId", "status");

-- CreateIndex
CREATE INDEX "RfiApprovedSegment_packageId_layerId_physStartM_physEndM_idx" ON "RfiApprovedSegment"("packageId", "layerId", "physStartM", "physEndM");

-- CreateIndex
CREATE INDEX "MonthlyPlan_packageId_month_idx" ON "MonthlyPlan"("packageId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "MonthlyPlan_packageId_layerId_month_key" ON "MonthlyPlan"("packageId", "layerId", "month");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditLog_rfiId_idx" ON "AuditLog"("rfiId");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- AddForeignKey
ALTER TABLE "ChainageEquation" ADD CONSTRAINT "ChainageEquation_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "Package"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rfi" ADD CONSTRAINT "Rfi_parentRfiId_fkey" FOREIGN KEY ("parentRfiId") REFERENCES "Rfi"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rfi" ADD CONSTRAINT "Rfi_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "Package"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rfi" ADD CONSTRAINT "Rfi_layerId_fkey" FOREIGN KEY ("layerId") REFERENCES "Layer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rfi" ADD CONSTRAINT "Rfi_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rfi" ADD CONSTRAINT "Rfi_scheduledById_fkey" FOREIGN KEY ("scheduledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rfi" ADD CONSTRAINT "Rfi_inspectedById_fkey" FOREIGN KEY ("inspectedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rfi" ADD CONSTRAINT "Rfi_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfiApprovedSegment" ADD CONSTRAINT "RfiApprovedSegment_rfiId_fkey" FOREIGN KEY ("rfiId") REFERENCES "Rfi"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfiApprovedSegment" ADD CONSTRAINT "RfiApprovedSegment_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "Package"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfiApprovedSegment" ADD CONSTRAINT "RfiApprovedSegment_layerId_fkey" FOREIGN KEY ("layerId") REFERENCES "Layer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfiApprovedSegment" ADD CONSTRAINT "RfiApprovedSegment_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfiApprovedSegment" ADD CONSTRAINT "RfiApprovedSegment_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthlyPlan" ADD CONSTRAINT "MonthlyPlan_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "Package"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthlyPlan" ADD CONSTRAINT "MonthlyPlan_layerId_fkey" FOREIGN KEY ("layerId") REFERENCES "Layer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthlyPlan" ADD CONSTRAINT "MonthlyPlan_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_rfiId_fkey" FOREIGN KEY ("rfiId") REFERENCES "Rfi"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
