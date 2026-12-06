import { prisma } from '../lib/prisma.js';
import { ForbiddenError, NotFoundError } from '../lib/errors.js';
import { ROLES } from './stateMachineService.js';
import { unionLengthM } from './chainageService.js';

/**
 * Enforce package-level access control on the server.
 * Admins have global access; Contractors, Engineers, and Project Managers
 * must have an active PackageAssignment for the target package.
 */
export async function assertPackageAccess(user, packageId) {
  if (!packageId) {
    throw new NotFoundError('Package ID is required');
  }

  if (user.role === ROLES.ADMIN) {
    const pkg = await prisma.package.findUnique({ where: { id: packageId } });
    if (!pkg) throw new NotFoundError('Package not found');
    return { isAdmin: true, assignment: null };
  }

  const assignment = await prisma.packageAssignment.findUnique({
    where: {
      packageId_userId: {
        packageId,
        userId: user.id,
      },
    },
  });

  if (!assignment || !assignment.isActive) {
    throw new ForbiddenError('Access denied: you are not assigned to this package');
  }

  return { isAdmin: false, assignment };
}

/**
 * Return null for Admin (all packages) or the list of packageIds assigned to the user.
 */
export async function getAccessiblePackageIds(user) {
  if (user.role === ROLES.ADMIN) return null;

  const assignments = await prisma.packageAssignment.findMany({
    where: { userId: user.id, isActive: true },
    select: { packageId: true },
  });

  return assignments.map((a) => a.packageId);
}

/**
 * Derive professional package status & completion percentage from actual state and approved progress.
 */
export function computePackageSummaryMetrics(pkg, layers, activeSegments, rfiCount) {
  const totalPhysicalLengthM = pkg.totalPhysicalLengthM || 20000;

  const layerProgress = layers.map((layer) => {
    const segs = activeSegments.filter((s) => s.layerId === layer.id);
    const metersDone = unionLengthM(segs);
    const percentComplete =
      totalPhysicalLengthM > 0
        ? Number(((metersDone / totalPhysicalLengthM) * 100).toFixed(1))
        : 0;
    return {
      layerId: layer.id,
      code: layer.code,
      name: layer.name,
      sequenceOrder: layer.sequenceOrder,
      colorHex: layer.colorHex,
      kmDone: Number((metersDone / 1000).toFixed(3)),
      totalKm: Number((totalPhysicalLengthM / 1000).toFixed(3)),
      percentComplete,
    };
  });

  const overallPercent =
    layerProgress.length > 0
      ? Number(
          (
            layerProgress.reduce((acc, l) => acc + l.percentComplete, 0) /
            layerProgress.length
          ).toFixed(1)
        )
      : 0;

  let status = 'NOT_STARTED';
  let statusLabel = 'Not Started';

  if (pkg.isOnHold) {
    status = 'ON_HOLD';
    statusLabel = 'On Hold';
  } else if (layerProgress.length > 0 && layerProgress.every((l) => l.percentComplete >= 100)) {
    status = 'COMPLETED';
    statusLabel = 'Completed';
  } else if (rfiCount > 0 || activeSegments.length > 0) {
    status = 'IN_PROGRESS';
    statusLabel = 'In Progress';
  }

  return {
    status,
    statusLabel,
    overallPercent,
    layerProgress,
  };
}
