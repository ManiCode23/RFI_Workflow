import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../src/app.js';

const prisma = new PrismaClient();
let dbAvailable = false;

try {
  await prisma.$queryRaw`SELECT 1`;
  dbAvailable = true;
} catch {
  dbAvailable = false;
}

describe.skipIf(!dbAvailable)('API Integration Tests (Auth Approval + Package Access + Team + Panel Scenario)', () => {
  const app = createApp();
  let pkg1;
  let gsbLayer;
  let wmmLayer;
  let contractorHdr;
  let eng1Hdr;
  let eng2Hdr;
  let pm1Hdr;
  let pm2Hdr;
  let adminHdr;

  async function loginAs(email, password = 'Password@123') {
    const res = await request(app).post('/api/auth/login').send({ email, password });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    return { Authorization: `Bearer ${res.body.token}` };
  }

  beforeAll(async () => {
    pkg1 = await prisma.package.findUnique({ where: { code: 'PKG1' } });
    gsbLayer = await prisma.layer.findUnique({ where: { code: 'GSB' } });
    wmmLayer = await prisma.layer.findUnique({ where: { code: 'WMM' } });
    contractorHdr = await loginAs('contractor@rfi.local');
    eng1Hdr = await loginAs('engineer1@rfi.local');
    eng2Hdr = await loginAs('engineer2@rfi.local');
    pm1Hdr = await loginAs('pm@rfi.local');
    pm2Hdr = await loginAs('pm2@rfi.local');
    adminHdr = await loginAs('admin@rfi.local');
  }, 30000);

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('rejects unauthenticated requests and wrong-password logins', async () => {
    const unauth = await request(app).get('/api/auth/me');
    expect(unauth.status).toBe(401);

    const badLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'contractor@rfi.local', password: 'wrong-password' });
    expect(badLogin.status).toBe(401);
  }, 15000);

  it('enforces Contractor self-registration PENDING_APPROVAL, Admin approval, and rejection blocking', async () => {
    const uniqueSuffix = Date.now();
    const pendingEmail = `reg.pending.${uniqueSuffix}@rfi.local`;
    const rejectEmail = `reg.reject.${uniqueSuffix}@rfi.local`;

    // 1. Self-register -> PENDING_APPROVAL, inactive, no JWT issued
    const regRes = await request(app).post('/api/auth/register').send({
      name: 'New Contractor',
      email: pendingEmail,
      password: 'Password@123',
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.pendingApproval).toBe(true);
    expect(regRes.body.token).toBeUndefined();
    expect(regRes.body.user.approvalStatus).toBe('PENDING_APPROVAL');
    expect(regRes.body.user.isActive).toBe(false);

    // Duplicate email rejected
    const dupRes = await request(app).post('/api/auth/register').send({
      name: 'Dup Contractor',
      email: pendingEmail,
      password: 'Password@123',
    });
    expect(dupRes.status).toBe(409);

    // Login blocked while pending
    const blockedLogin = await request(app).post('/api/auth/login').send({
      email: pendingEmail,
      password: 'Password@123',
    });
    expect(blockedLogin.status).toBe(403);
    expect(blockedLogin.body.error.message).toMatch(/pending Admin approval/i);

    // Non-admin cannot approve
    const pmApprove = await request(app)
      .post(`/api/users/${regRes.body.user.id}/approve`)
      .set(pm1Hdr);
    expect(pmApprove.status).toBe(403);

    // Admin approves -> login succeeds
    const approveRes = await request(app)
      .post(`/api/users/${regRes.body.user.id}/approve`)
      .set(adminHdr);
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.user.approvalStatus).toBe('APPROVED');
    expect(approveRes.body.user.isActive).toBe(true);

    const allowedLogin = await request(app).post('/api/auth/login').send({
      email: pendingEmail,
      password: 'Password@123',
    });
    expect(allowedLogin.status).toBe(200);
    expect(allowedLogin.body.token).toBeTruthy();

    // Newly approved contractor has NO assigned packages yet
    const myPkgs = await request(app)
      .get('/api/packages')
      .set({ Authorization: `Bearer ${allowedLogin.body.token}` });
    expect(myPkgs.status).toBe(200);
    expect(myPkgs.body.packages).toHaveLength(0);

    // 2. Register and Reject -> remains blocked
    const reg2 = await request(app).post('/api/auth/register').send({
      name: 'Rejected Contractor',
      email: rejectEmail,
      password: 'Password@123',
    });
    expect(reg2.status).toBe(201);

    const rejRes = await request(app)
      .post(`/api/users/${reg2.body.user.id}/reject`)
      .set(adminHdr)
      .send({ reason: 'Unverified vendor' });
    expect(rejRes.status).toBe(200);
    expect(rejRes.body.user.approvalStatus).toBe('REJECTED');

    const rejLogin = await request(app).post('/api/auth/login').send({
      email: rejectEmail,
      password: 'Password@123',
    });
    expect(rejLogin.status).toBe(403);
    expect(rejLogin.body.error.message).toMatch(/rejected/i);
  }, 45000);

  it('enforces package creation PM assignment, PM team restrictions, package-level access control, Admin override, and audit logging', async () => {
    const code = `PKG${String(Date.now()).slice(-5)}`;

    // PM cannot create packages
    const pmCreate = await request(app)
      .post('/api/packages')
      .set(pm1Hdr)
      .send({ code, name: 'Unauthorized PM Pkg', pmEmail: 'pm@rfi.local' });
    expect(pmCreate.status).toBe(403);

    // Admin must provide valid PM email (non-PM rejected)
    const badPm = await request(app)
      .post('/api/packages')
      .set(adminHdr)
      .send({ code, name: 'Bad PM Pkg', pmEmail: 'contractor@rfi.local' });
    expect(badPm.status).toBe(422);

    // Admin creates package assigned to pm2@rfi.local
    const pkgRes = await request(app)
      .post('/api/packages')
      .set(adminHdr)
      .send({ code, name: 'Isolated Package Test', pmEmail: 'pm2@rfi.local' });
    expect(pkgRes.status).toBe(201);
    const newPkgId = pkgRes.body.package.id;

    // Unassigned PM (pm1), Contractor, and Engineer cannot access newPkgId
    expect((await request(app).get(`/api/packages/${newPkgId}`).set(pm1Hdr)).status).toBe(403);
    expect((await request(app).get(`/api/progress/summary?packageId=${newPkgId}`).set(contractorHdr)).status).toBe(403);
    expect((await request(app).get(`/api/rfis?packageId=${newPkgId}`).set(eng1Hdr)).status).toBe(403);
    expect((await request(app).get(`/api/plans?packageId=${newPkgId}`).set(pm1Hdr)).status).toBe(403);
    expect((await request(app).get(`/api/reports/weekly-pdf?packageId=${newPkgId}`).set(pm1Hdr)).status).toBe(403);

    // pm1 cannot manage pm2's package team
    const pm1Manage = await request(app)
      .post(`/api/packages/${newPkgId}/team`)
      .set(pm1Hdr)
      .send({ email: 'contractor@rfi.local' });
    expect(pm1Manage.status).toBe(403);

    // Assigned pm2 cannot assign ADMIN or another PM or change user roles
    const pm2AssignAdmin = await request(app)
      .post(`/api/packages/${newPkgId}/team`)
      .set(pm2Hdr)
      .send({ email: 'admin@rfi.local' });
    expect(pm2AssignAdmin.status).toBe(403);

    const pm2AssignOtherPm = await request(app)
      .post(`/api/packages/${newPkgId}/team`)
      .set(pm2Hdr)
      .send({ email: 'pm@rfi.local' });
    expect(pm2AssignOtherPm.status).toBe(403);

    const pm2ChangeRole = await request(app)
      .patch(`/api/users/${pkgRes.body.package.assignments[0].userId}`)
      .set(pm2Hdr)
      .send({ role: 'ADMIN' });
    expect(pm2ChangeRole.status).toBe(403);

    // Assigned pm2 assigns contractor@rfi.local and engineer1@rfi.local
    const assignC = await request(app)
      .post(`/api/packages/${newPkgId}/team`)
      .set(pm2Hdr)
      .send({ email: 'contractor@rfi.local' });
    expect(assignC.status).toBe(201);

    const assignE = await request(app)
      .post(`/api/packages/${newPkgId}/team`)
      .set(pm2Hdr)
      .send({ email: 'engineer1@rfi.local' });
    expect(assignE.status).toBe(201);

    // Duplicate assignment rejected
    const dupAssign = await request(app)
      .post(`/api/packages/${newPkgId}/team`)
      .set(pm2Hdr)
      .send({ email: 'contractor@rfi.local' });
    expect(dupAssign.status).toBe(409);

    // Now contractor@rfi.local can access newPkgId
    const cAccess = await request(app)
      .get(`/api/progress/summary?packageId=${newPkgId}`)
      .set(contractorHdr);
    expect(cAccess.status).toBe(200);

    // pm2 cannot revoke own/another PM access
    const pm2RevokePm = await request(app)
      .delete(`/api/packages/${newPkgId}/team/${pkgRes.body.package.assignments[0].userId}`)
      .set(pm2Hdr);
    expect(pm2RevokePm.status).toBe(403);

    // pm2 removes contractor@rfi.local -> access immediately revoked
    const contractorUser = await prisma.user.findUnique({ where: { email: 'contractor@rfi.local' } });
    const pm2RemoveC = await request(app)
      .delete(`/api/packages/${newPkgId}/team/${contractorUser.id}`)
      .set(pm2Hdr);
    expect(pm2RemoveC.status).toBe(200);

    const cRevoked = await request(app)
      .get(`/api/progress/summary?packageId=${newPkgId}`)
      .set(contractorHdr);
    expect(cRevoked.status).toBe(403);

    // Admin overrides and reactivates contractor@rfi.local
    const adminOverride = await request(app)
      .patch(`/api/packages/${newPkgId}/team/${contractorUser.id}`)
      .set(adminHdr)
      .send({ isActive: true, reason: 'Admin override restoration' });
    expect(adminOverride.status).toBe(200);

    const cRestored = await request(app)
      .get(`/api/progress/summary?packageId=${newPkgId}`)
      .set(contractorHdr);
    expect(cRestored.status).toBe(200);

    // Package details show status Not Started, PM, Contractors, Engineers, and Audit Logs
    const detailRes = await request(app).get(`/api/packages/${newPkgId}`).set(adminHdr);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.package.statusLabel).toBe('Not Started');
    expect(detailRes.body.package.assignedPm.email).toBe('pm2@rfi.local');
    expect(detailRes.body.package.contractors).toHaveLength(1);
    expect(detailRes.body.package.engineers).toHaveLength(1);
    const actions = detailRes.body.package.auditLogs.map((l) => l.action);
    expect(actions).toContain('PACKAGE_CREATED');
    expect(actions).toContain('PACKAGE_PM_ASSIGNED');
    expect(actions).toContain('PACKAGE_MEMBER_ASSIGNED');
    expect(actions).toContain('PACKAGE_MEMBER_REMOVED');
    expect(actions).toContain('ADMIN_OVERRIDE_REACTIVATED');
  }, 60000);

  it('Panel Scenario: refuses WMM 10+000..11+000 naming 10+500..10+700, partial approves 10+000..10+300 (=0.3km), and prevents dual-engineer concurrent approval', async () => {
    // 1. Raise WMM 10+000 to 11+000 -> must fail naming 10+500 to 10+700
    const badWmm = await request(app)
      .post('/api/rfis')
      .set(contractorHdr)
      .send({
        packageId: pkg1.id,
        layerId: wmmLayer.id,
        startChainage: '10+000',
        endChainage: '11+000',
        submitNow: true,
      });
    expect(badWmm.status).toBe(422);
    expect(badWmm.body.error.message).toContain('GSB not approved on 10+500 to 10+700');

    // 2. Raise WMM 10+000 to 10+500 -> succeeds
    const goodWmm = await request(app)
      .post('/api/rfis')
      .set(contractorHdr)
      .send({
        packageId: pkg1.id,
        layerId: wmmLayer.id,
        startChainage: '10+000',
        endChainage: '10+500',
        submitNow: true,
      });
    expect(goodWmm.status).toBe(201);
    let rfi = goodWmm.body.rfi;

    // Schedule & Inspect
    const sched = await request(app)
      .post(`/api/rfis/${rfi.id}/schedule`)
      .set(eng1Hdr)
      .send({ version: rfi.version });
    expect(sched.status).toBe(200);
    rfi = sched.body.rfi;

    const insp = await request(app)
      .post(`/api/rfis/${rfi.id}/inspect`)
      .set(eng1Hdr)
      .send({ version: rfi.version, inspectionNotes: '10+000..10+300 passed' });
    expect(insp.status).toBe(200);
    rfi = insp.body.rfi;

    // Partial Approve only 10+000 to 10+300
    const partial = await request(app)
      .post(`/api/rfis/${rfi.id}/decide`)
      .set(eng1Hdr)
      .send({
        version: rfi.version,
        decision: 'PARTLY_APPROVE',
        approvedRanges: [{ startChainage: '10+000', endChainage: '10+300' }],
        rejectionReason: '10+300..10+500 compaction low',
      });
    expect(partial.status).toBe(200);
    expect(partial.body.rfi.status).toBe('PARTLY_APPROVED');
    expect(partial.body.spawnedRevisions).toHaveLength(1);

    // Check WMM km done increased by 0.300 (from 2.500 seeded to 2.800)
    const sumRes = await request(app)
      .get(`/api/progress/summary?packageId=${pkg1.id}`)
      .set(contractorHdr);
    const wmmStat = sumRes.body.layers.find((l) => l.code === 'WMM');
    expect(wmmStat.kmDone).toBe(2.8);

    // 3. Simultaneous approval by two engineers on PKG1/SUBGRADE/0012
    const targetRfi = await prisma.rfi.findUnique({ where: { rfiNumber: 'PKG1/SUBGRADE/0012' } });
    const [res1, res2] = await Promise.all([
      request(app)
        .post(`/api/rfis/${targetRfi.id}/decide`)
        .set(eng1Hdr)
        .send({ version: targetRfi.version, decision: 'APPROVE' }),
      request(app)
        .post(`/api/rfis/${targetRfi.id}/decide`)
        .set(eng2Hdr)
        .send({ version: targetRfi.version, decision: 'APPROVE' }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 409]);
  }, 60000);
});
