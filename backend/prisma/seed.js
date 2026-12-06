import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function seed() {
  console.log('Seeding Road RFI Workflow database...');

  // Clear existing data in safe FK order for idempotent re-seeding
  await prisma.auditLog.deleteMany();
  await prisma.monthlyPlan.deleteMany();
  await prisma.rfiApprovedSegment.deleteMany();
  await prisma.rfi.deleteMany();
  await prisma.packageAssignment.deleteMany();
  await prisma.chainageEquation.deleteMany();
  await prisma.package.deleteMany();
  await prisma.layer.deleteMany();
  await prisma.user.deleteMany();

  const defaultPasswordHash = await bcrypt.hash('Password@123', 10);

  // 1. Seed Users
  const [contractor, engineer1, engineer2, pm, admin] = await Promise.all([
    prisma.user.create({
      data: {
        email: 'contractor@rfi.local',
        name: 'Ravi Kumar (Contractor)',
        role: 'CONTRACTOR',
        approvalStatus: 'APPROVED',
        isActive: true,
        passwordHash: defaultPasswordHash,
      },
    }),
    prisma.user.create({
      data: {
        email: 'engineer1@rfi.local',
        name: 'Anita Sharma (Engineer 1)',
        role: 'ENGINEER',
        approvalStatus: 'APPROVED',
        isActive: true,
        passwordHash: defaultPasswordHash,
      },
    }),
    prisma.user.create({
      data: {
        email: 'engineer2@rfi.local',
        name: 'Vikram Patel (Engineer 2)',
        role: 'ENGINEER',
        approvalStatus: 'APPROVED',
        isActive: true,
        passwordHash: defaultPasswordHash,
      },
    }),
    prisma.user.create({
      data: {
        email: 'pm@rfi.local',
        name: 'Meera Nair (Project Manager)',
        role: 'PROJECT_MANAGER',
        approvalStatus: 'APPROVED',
        isActive: true,
        passwordHash: defaultPasswordHash,
      },
    }),
    prisma.user.create({
      data: {
        email: 'admin@rfi.local',
        name: 'Suresh Menon (Admin)',
        role: 'ADMIN',
        approvalStatus: 'APPROVED',
        isActive: true,
        passwordHash: defaultPasswordHash,
      },
    }),
  ]);

  // Extra demo users for registration approval & isolated PM assignment testing
  await prisma.user.createMany({
    data: [
      {
        email: 'pm2@rfi.local',
        name: 'Arjun Verma (Project Manager 2)',
        role: 'PROJECT_MANAGER',
        approvalStatus: 'APPROVED',
        isActive: true,
        passwordHash: defaultPasswordHash,
      },
      {
        email: 'pending.contractor@rfi.local',
        name: 'Karthik Rao (Pending Contractor)',
        role: 'CONTRACTOR',
        approvalStatus: 'PENDING_APPROVAL',
        isActive: false,
        passwordHash: defaultPasswordHash,
      },
    ],
  });

  // 2. Seed Layers (bottom to top)
  const layersData = [
    { code: 'EMB', name: 'Embankment', sequenceOrder: 1, curingHours: 0, minLengthM: 100, colorHex: '#78716c' },
    { code: 'SUBGRADE', name: 'Subgrade', sequenceOrder: 2, curingHours: 0, minLengthM: 100, colorHex: '#ca8a04' },
    { code: 'GSB', name: 'GSB', sequenceOrder: 3, curingHours: 24, minLengthM: 100, colorHex: '#ea580c' },
    { code: 'WMM', name: 'WMM', sequenceOrder: 4, curingHours: 24, minLengthM: 100, colorHex: '#0284c7' },
    { code: 'DBM', name: 'DBM', sequenceOrder: 5, curingHours: 72, minLengthM: 100, colorHex: '#4f46e5' },
    { code: 'BC', name: 'BC', sequenceOrder: 6, curingHours: 0, minLengthM: 100, colorHex: '#0f172a' },
  ];

  const layers = {};
  for (const l of layersData) {
    layers[l.code] = await prisma.layer.create({ data: l });
  }

  // 3. Seed Packages
  const pkg1 = await prisma.package.create({
    data: {
      code: 'PKG1',
      name: 'Package 1 — NH-48 Main Carriageway (0+000 to 20+000)',
      startChainageM: 0,
      endChainageM: 20000,
      totalPhysicalLengthM: 20000,
      nextRfiSeq: 15,
    },
  });

  // Variant C Realignment package: at 14+600 chainage jumps back to 14+450 (+150m physical length)
  const pkg2 = await prisma.package.create({
    data: {
      code: 'PKG2',
      name: 'Package 2 — Bypass with Realignment Equation (14+600 = 14+450)',
      startChainageM: 0,
      endChainageM: 20000,
      totalPhysicalLengthM: 20150,
      nextRfiSeq: 3,
      chainageEquations: {
        create: [
          {
            sequenceOrder: 1,
            backChainageM: 14600,
            aheadChainageM: 14450,
            description: 'Realignment curve correction: 14+600 BK = 14+450 AH',
          },
        ],
      },
    },
  });

  // Assign seeded team members to PKG1 and PKG2
  const assignedMembers = [pm, contractor, engineer1, engineer2];
  for (const pkg of [pkg1, pkg2]) {
    await prisma.packageAssignment.createMany({
      data: assignedMembers.map((member) => ({
        packageId: pkg.id,
        userId: member.id,
        role: member.role,
        isActive: true,
        assignedById: member.id === pm.id ? admin.id : pm.id,
      })),
    });
  }

  const now = new Date();
  const daysAgo = (d) => new Date(now.getTime() - d * 24 * 3600 * 1000);
  const hoursAgo = (h) => new Date(now.getTime() - h * 3600 * 1000);

  // Helper to create an approved RFI + segment cleanly
  async function createApproved({ pkg, layer, rfiNumber, baseNumber, startM, endM, approvedAt }) {
    const rfi = await prisma.rfi.create({
      data: {
        rfiNumber,
        baseNumber,
        revision: 0,
        packageId: pkg.id,
        layerId: layer.id,
        startChainageM: startM,
        endChainageM: endM,
        physStartM: startM,
        physEndM: endM,
        status: 'APPROVED',
        workDescription: `${layer.name} construction & compaction check`,
        inspectionNotes: 'Compaction, thickness & camber verified within MORTH tolerance.',
        decisionRemarks: 'Approved',
        createdById: contractor.id,
        scheduledById: engineer1.id,
        inspectedById: engineer1.id,
        decidedById: engineer1.id,
        submittedAt: new Date(approvedAt.getTime() - 12 * 3600 * 1000),
        scheduledAt: new Date(approvedAt.getTime() - 8 * 3600 * 1000),
        scheduledFor: new Date(approvedAt.getTime() - 4 * 3600 * 1000),
        inspectedAt: new Date(approvedAt.getTime() - 2 * 3600 * 1000),
        decidedAt: approvedAt,
      },
    });
    await prisma.rfiApprovedSegment.create({
      data: {
        rfiId: rfi.id,
        packageId: pkg.id,
        layerId: layer.id,
        startChainageM: startM,
        endChainageM: endM,
        physStartM: startM,
        physEndM: endM,
        status: 'ACTIVE',
        approvedAt,
        approvedById: engineer1.id,
      },
    });
    await prisma.auditLog.create({
      data: {
        entityType: 'RFI',
        entityId: rfi.id,
        rfiId: rfi.id,
        action: 'RFI_APPROVED',
        field: 'status',
        oldValue: 'INSPECTED',
        newValue: 'APPROVED',
        actorId: engineer1.id,
        actorRole: engineer1.role,
        createdAt: approvedAt,
      },
    });
    return rfi;
  }

  // 4. Seed PKG1 realistic multi-layer progression + Panel Scenario setup
  // Embankment approved 0+000 to 12+000 (60 days ago)
  await createApproved({
    pkg: pkg1, layer: layers.EMB, rfiNumber: 'PKG1/EMB/0001', baseNumber: 'PKG1/EMB/0001',
    startM: 0, endM: 6000, approvedAt: daysAgo(70),
  });
  await createApproved({
    pkg: pkg1, layer: layers.EMB, rfiNumber: 'PKG1/EMB/0002', baseNumber: 'PKG1/EMB/0002',
    startM: 6000, endM: 12000, approvedAt: daysAgo(60),
  });

  // Subgrade approved 0+000 to 5+000 and 10+000 to 11+000 (45 days ago)
  await createApproved({
    pkg: pkg1, layer: layers.SUBGRADE, rfiNumber: 'PKG1/SUBGRADE/0003', baseNumber: 'PKG1/SUBGRADE/0003',
    startM: 0, endM: 5000, approvedAt: daysAgo(50),
  });
  await createApproved({
    pkg: pkg1, layer: layers.SUBGRADE, rfiNumber: 'PKG1/SUBGRADE/0004', baseNumber: 'PKG1/SUBGRADE/0004',
    startM: 10000, endM: 11000, approvedAt: daysAgo(45),
  });

  // GSB approved 0+000 to 4+000 (38 days ago) AND 10+000..10+500 & 10+700..11+000 (35 days ago -> exact Panel Scenario setup!)
  await createApproved({
    pkg: pkg1, layer: layers.GSB, rfiNumber: 'PKG1/GSB/0005', baseNumber: 'PKG1/GSB/0005',
    startM: 0, endM: 4000, approvedAt: daysAgo(38),
  });
  await createApproved({
    pkg: pkg1, layer: layers.GSB, rfiNumber: 'PKG1/GSB/0006', baseNumber: 'PKG1/GSB/0006',
    startM: 10000, endM: 10500, approvedAt: daysAgo(35),
  });
  await createApproved({
    pkg: pkg1, layer: layers.GSB, rfiNumber: 'PKG1/GSB/0007', baseNumber: 'PKG1/GSB/0007',
    startM: 10700, endM: 11000, approvedAt: daysAgo(35),
  });

  // WMM approved 0+000 to 2+500 (20 days ago)
  await createApproved({
    pkg: pkg1, layer: layers.WMM, rfiNumber: 'PKG1/WMM/0008', baseNumber: 'PKG1/WMM/0008',
    startM: 0, endM: 2500, approvedAt: daysAgo(20),
  });

  // DBM approved 0+000 to 1+500 (10 days ago)
  await createApproved({
    pkg: pkg1, layer: layers.DBM, rfiNumber: 'PKG1/DBM/0009', baseNumber: 'PKG1/DBM/0009',
    startM: 0, endM: 1500, approvedAt: daysAgo(10),
  });

  // BC approved 0+000 to 0+800 (3 days ago)
  await createApproved({
    pkg: pkg1, layer: layers.BC, rfiNumber: 'PKG1/BC/0010', baseNumber: 'PKG1/BC/0010',
    startM: 0, endM: 800, approvedAt: daysAgo(3),
  });

  // Overdue inspection (>48h): Subgrade 5+000 to 5+800 submitted 60h ago
  await prisma.rfi.create({
    data: {
      rfiNumber: 'PKG1/SUBGRADE/0011',
      baseNumber: 'PKG1/SUBGRADE/0011',
      revision: 0,
      packageId: pkg1.id,
      layerId: layers.SUBGRADE.id,
      startChainageM: 5000,
      endChainageM: 5800,
      physStartM: 5000,
      physEndM: 5800,
      status: 'SUBMITTED',
      workDescription: 'Subgrade proof rolling & MDD check',
      createdById: contractor.id,
      submittedAt: hoursAgo(62),
      createdAt: hoursAgo(63),
    },
  });

  // An INSPECTED RFI ready for concurrent dual-engineer approval test in UI: Subgrade 5+800 to 6+300
  await prisma.rfi.create({
    data: {
      rfiNumber: 'PKG1/SUBGRADE/0012',
      baseNumber: 'PKG1/SUBGRADE/0012',
      revision: 0,
      packageId: pkg1.id,
      layerId: layers.SUBGRADE.id,
      startChainageM: 5800,
      endChainageM: 6300,
      physStartM: 5800,
      physEndM: 6300,
      status: 'INSPECTED',
      workDescription: 'Subgrade layer ready for final sign-off (dual-engineer concurrency test)',
      inspectionNotes: 'Field density 98.2% achieved across all 5 test pits.',
      createdById: contractor.id,
      scheduledById: engineer1.id,
      inspectedById: engineer1.id,
      submittedAt: hoursAgo(12),
      scheduledAt: hoursAgo(8),
      scheduledFor: hoursAgo(6),
      inspectedAt: hoursAgo(1),
    },
  });

  // A Rejected RFI on WMM 2+500 to 3+000
  await prisma.rfi.create({
    data: {
      rfiNumber: 'PKG1/WMM/0013',
      baseNumber: 'PKG1/WMM/0013',
      revision: 0,
      packageId: pkg1.id,
      layerId: layers.WMM.id,
      startChainageM: 2500,
      endChainageM: 3000,
      physStartM: 2500,
      physEndM: 3000,
      status: 'REJECTED',
      workDescription: 'WMM compaction test stretch',
      inspectionNotes: 'Excessive segregation observed near 2+800.',
      rejectionReason: 'Segregation and low field dry density at 2+750 to 2+900; scarify and re-compact.',
      createdById: contractor.id,
      scheduledById: engineer2.id,
      inspectedById: engineer2.id,
      decidedById: engineer2.id,
      submittedAt: daysAgo(5),
      scheduledAt: daysAgo(4),
      inspectedAt: daysAgo(4),
      decidedAt: daysAgo(3),
    },
  });

  // Seed PKG2 Embankment base so Variant C can be explored in UI immediately
  await createApproved({
    pkg: pkg2, layer: layers.EMB, rfiNumber: 'PKG2/EMB/0001', baseNumber: 'PKG2/EMB/0001',
    startM: 14000, endM: 14600, approvedAt: daysAgo(15),
  });
  // Zone 1 post-realignment (14+450 to 15+000 -> phys 14600 to 15150)
  const rfiPkg2Z1 = await prisma.rfi.create({
    data: {
      rfiNumber: 'PKG2/EMB/0002',
      baseNumber: 'PKG2/EMB/0002',
      revision: 0,
      packageId: pkg2.id,
      layerId: layers.EMB.id,
      startChainageM: 14450,
      endChainageM: 15000,
      startZone: 1,
      endZone: 1,
      physStartM: 14600,
      physEndM: 15150,
      status: 'APPROVED',
      workDescription: 'Post-realignment embankment Zone 2 (550m physical)',
      inspectionNotes: 'Realignment coordinates verified.',
      decisionRemarks: 'Approved',
      createdById: contractor.id,
      scheduledById: engineer1.id,
      inspectedById: engineer1.id,
      decidedById: engineer1.id,
      submittedAt: daysAgo(12),
      scheduledAt: daysAgo(11),
      inspectedAt: daysAgo(10),
      decidedAt: daysAgo(10),
    },
  });
  await prisma.rfiApprovedSegment.create({
    data: {
      rfiId: rfiPkg2Z1.id,
      packageId: pkg2.id,
      layerId: layers.EMB.id,
      startChainageM: 14450,
      endChainageM: 15000,
      startZone: 1,
      endZone: 1,
      physStartM: 14600,
      physEndM: 15150,
      status: 'ACTIVE',
      approvedAt: daysAgo(10),
      approvedById: engineer1.id,
    },
  });

  // 5. Seed Monthly Plan for PKG1 (Jul 2026 to Dec 2026)
  const months = ['2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01'];
  const planMatrix = {
    EMB: [2.5, 2.5, 2.5, 2.5, 2.5, 2.5],
    SUBGRADE: [1.5, 2.0, 2.0, 2.0, 2.0, 2.0],
    GSB: [0.5, 1.5, 1.5, 2.0, 2.0, 2.0],
    WMM: [0.0, 0.5, 1.5, 1.5, 1.5, 2.0],
    DBM: [0.0, 0.0, 0.5, 1.0, 1.5, 1.5],
    BC: [0.0, 0.0, 0.0, 0.5, 1.0, 1.5],
  };

  for (const [code, monthlyArr] of Object.entries(planMatrix)) {
    let cum = 0;
    for (let i = 0; i < months.length; i += 1) {
      cum = Number((cum + monthlyArr[i]).toFixed(3));
      await prisma.monthlyPlan.create({
        data: {
          packageId: pkg1.id,
          layerId: layers[code].id,
          month: new Date(`${months[i]}T00:00:00.000Z`),
          plannedKm: monthlyArr[i],
          cumulativePlannedKm: cum,
          uploadedById: pm.id,
        },
      });
    }
  }

  console.log('Seed completed successfully.');
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
