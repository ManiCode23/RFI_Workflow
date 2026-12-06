import React, { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, Clock, ExternalLink, XCircle } from 'lucide-react';
import { api, extractApiError } from '@/lib/api';
import { formatChainage } from '@/lib/chainage';
import { PackageStatusBadge } from '@/components/packages/PackageStatusBadge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Alert } from '@/components/ui/alert';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const APPROVAL_BADGE = {
  APPROVED: { label: 'Approved', variant: 'success' },
  PENDING_APPROVAL: { label: 'Pending Approval', variant: 'warning' },
  REJECTED: { label: 'Rejected', variant: 'destructive' },
};

export function AdminPage({ onRefreshGlobals }) {
  const navigate = useNavigate();
  const [packages, setPackages] = useState([]);
  const [layers, setLayers] = useState([]);
  const [users, setUsers] = useState([]);
  const [logs, setLogs] = useState([]);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  // New Package Form
  const [pkgCode, setPkgCode] = useState('');
  const [pkgName, setPkgName] = useState('');
  const [pmEmail, setPmEmail] = useState('');
  const [pkgStart, setPkgStart] = useState('0+000');
  const [pkgEnd, setPkgEnd] = useState('20+000');
  const [eqBack, setEqBack] = useState('');
  const [eqAhead, setEqAhead] = useState('');

  // New User Form
  const [userEmail, setUserEmail] = useState('');
  const [userName, setUserName] = useState('');
  const [userPassword, setUserPassword] = useState('');
  const [userRole, setUserRole] = useState('CONTRACTOR');

  const loadAdmin = useCallback(async () => {
    setError(null);
    try {
      const [pkgRes, layerRes, userRes, logRes] = await Promise.all([
        api.get('/packages'),
        api.get('/layers'),
        api.get('/users'),
        api.get('/audit-logs', { params: { limit: 75 } }),
      ]);
      const fetchedUsers = userRes.data.users || [];
      setPackages(pkgRes.data.packages || []);
      setLayers(layerRes.data.layers || []);
      setUsers(fetchedUsers);
      setLogs(logRes.data.logs || []);

      const activePm = fetchedUsers.find(
        (u) => u.role === 'PROJECT_MANAGER' && u.approvalStatus === 'APPROVED' && u.isActive
      );
      if (activePm && !pmEmail) {
        setPmEmail(activePm.email);
      }
    } catch (err) {
      setError(extractApiError(err));
    }
  }, [pmEmail]);

  useEffect(() => {
    loadAdmin();
  }, [loadAdmin]);

  const handleCreatePackage = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const chainageEquations =
        eqBack.trim() && eqAhead.trim()
          ? [{ backChainage: eqBack.trim(), aheadChainage: eqAhead.trim(), description: 'Realignment' }]
          : [];
      await api.post('/packages', {
        code: pkgCode,
        name: pkgName,
        pmEmail: pmEmail.trim(),
        startChainage: pkgStart,
        endChainage: pkgEnd,
        chainageEquations,
      });
      setPkgCode('');
      setPkgName('');
      setEqBack('');
      setEqAhead('');
      setMessage('Package created and Project Manager assigned successfully.');
      await loadAdmin();
      onRefreshGlobals?.();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveLayers = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.put('/layers/order', {
        layers: layers.map((l) => ({
          id: l.id,
          code: l.code,
          name: l.name,
          sequenceOrder: Number(l.sequenceOrder),
          curingHours: Number(l.curingHours),
          minLengthM: Number(l.minLengthM),
          colorHex: l.colorHex,
        })),
      });
      setMessage('Layer order, curing times, and minimum length rules saved.');
      await loadAdmin();
      onRefreshGlobals?.();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.post('/users', {
        email: userEmail,
        name: userName,
        role: userRole,
        ...(userPassword.trim() ? { password: userPassword.trim() } : {}),
      });
      setUserEmail('');
      setUserName('');
      setUserPassword('');
      setMessage('User provisioned successfully.');
      await loadAdmin();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleApproveUser = async (userId, email) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.post(`/users/${userId}/approve`);
      setMessage(`Approved registration for ${email}.`);
      await loadAdmin();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRejectUser = async (userId, email) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.post(`/users/${userId}/reject`, {
        reason: 'Registration rejected by Administrator',
      });
      setMessage(`Rejected registration for ${email}.`);
      await loadAdmin();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRoleChange = async (userId, nextRole) => {
    setError(null);
    try {
      await api.patch(`/users/${userId}`, { role: nextRole });
      await loadAdmin();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const handleActiveToggle = async (u) => {
    setError(null);
    try {
      await api.patch(`/users/${u.id}`, { isActive: !u.isActive });
      await loadAdmin();
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const pendingUsers = users.filter((u) => u.approvalStatus === 'PENDING_APPROVAL');
  const activePMs = users.filter(
    (u) => u.role === 'PROJECT_MANAGER' && u.approvalStatus === 'APPROVED' && u.isActive
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Admin Console</h1>
        <p className="text-sm text-slate-500">
          Configure road packages, assign Project Managers, approve Contractor registrations, manage teams, and inspect audit trails.
        </p>
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}
      {message && <Alert variant="success">{message}</Alert>}

      <Tabs defaultValue={pendingUsers.length > 0 ? 'users' : 'packages'}>
        <TabsList>
          <TabsTrigger value="packages">Packages &amp; Monitoring</TabsTrigger>
          <TabsTrigger value="layers">Layer Order &amp; Curing</TabsTrigger>
          <TabsTrigger value="users" className="gap-1.5">
            Users &amp; Approvals
            {pendingUsers.length > 0 && (
              <Badge variant="warning" className="ml-1 px-1.5 py-0 text-[10px]">
                {pendingUsers.length} Pending
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="audit">System Audit Log</TabsTrigger>
        </TabsList>

        <TabsContent value="packages" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Create Road Package</CardTitle>
              <CardDescription>
                Assign an active Project Manager by registered email when creating a package. Optional realignment equation (e.g. Back 14+600 = Ahead 14+450).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreatePackage} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Input value={pkgCode} onChange={(e) => setPkgCode(e.target.value)} placeholder="Code (e.g. PKG3)" required />
                <Input value={pkgName} onChange={(e) => setPkgName(e.target.value)} placeholder="Package Name" required />
                <div>
                  <Input
                    list="pm-email-options"
                    type="email"
                    value={pmEmail}
                    onChange={(e) => setPmEmail(e.target.value)}
                    placeholder="Project Manager Email (required)"
                    required
                  />
                  <datalist id="pm-email-options">
                    {activePMs.map((pm) => (
                      <option key={pm.id} value={pm.email}>
                        {pm.name}
                      </option>
                    ))}
                  </datalist>
                </div>
                <div className="flex gap-2">
                  <Input value={pkgStart} onChange={(e) => setPkgStart(e.target.value)} placeholder="0+000" required />
                  <Input value={pkgEnd} onChange={(e) => setPkgEnd(e.target.value)} placeholder="20+000" required />
                </div>
                <Input value={eqBack} onChange={(e) => setEqBack(e.target.value)} placeholder="Eq Back (optional, 14+600)" />
                <Input value={eqAhead} onChange={(e) => setEqAhead(e.target.value)} placeholder="Eq Ahead (optional, 14+450)" />
                <div className="sm:col-span-3 flex justify-end">
                  <Button type="submit" disabled={busy}>Create Package &amp; Assign PM</Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>All Road Packages</CardTitle>
              <CardDescription>
                Click any package to view its assigned PM, Contractors, Engineers, progress, and override team access.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Progress</TableHead>
                    <TableHead>Assigned PM</TableHead>
                    <TableHead>Team</TableHead>
                    <TableHead>Limits</TableHead>
                    <TableHead className="text-right">Manage</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {packages.map((p) => (
                    <TableRow
                      key={p.id}
                      className="cursor-pointer"
                      onClick={() => navigate(`/packages/${p.id}`)}
                    >
                      <TableCell className="font-semibold text-blue-600">{p.code}</TableCell>
                      <TableCell>{p.name}</TableCell>
                      <TableCell>
                        <PackageStatusBadge status={p.status} statusLabel={p.statusLabel} />
                      </TableCell>
                      <TableCell className="font-medium">{p.overallPercent ?? 0}%</TableCell>
                      <TableCell className="text-xs">
                        {p.assignedPm ? (
                          <div>
                            <div className="font-medium text-slate-800">{p.assignedPm.name}</div>
                            <div className="text-slate-500">{p.assignedPm.email}</div>
                          </div>
                        ) : (
                          <span className="text-amber-600">Unassigned</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600">
                        {p.teamCounts?.contractors ?? 0} Contractors • {p.teamCounts?.engineers ?? 0} Engineers
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {formatChainage(p.startChainageM)} – {formatChainage(p.endChainageM)}
                      </TableCell>
                      <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                        <Link to={`/packages/${p.id}`}>
                          <Button variant="outline" size="sm">
                            Details &amp; Team <ExternalLink className="h-3.5 w-3.5" />
                          </Button>
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="layers">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Layer Hierarchy, Curing Times &amp; Min Length</CardTitle>
                <CardDescription>
                  Adjust bottom-to-top sequence order, Variant A curing hours, and Variant D minimum RFI length.
                </CardDescription>
              </div>
              <Button onClick={handleSaveLayers} disabled={busy}>Save Layer Config</Button>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Order</TableHead>
                    <TableHead>Code</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Curing Hours (Variant A)</TableHead>
                    <TableHead>Min Length m (Variant D)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {layers.map((l, idx) => (
                    <TableRow key={l.id}>
                      <TableCell className="w-24">
                        <Input
                          type="number"
                          value={l.sequenceOrder}
                          onChange={(e) =>
                            setLayers((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, sequenceOrder: e.target.value } : row))
                            )
                          }
                        />
                      </TableCell>
                      <TableCell className="font-mono text-xs font-semibold">{l.code}</TableCell>
                      <TableCell>
                        <Input
                          value={l.name}
                          onChange={(e) =>
                            setLayers((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row))
                            )
                          }
                        />
                      </TableCell>
                      <TableCell className="w-36">
                        <Input
                          type="number"
                          value={l.curingHours}
                          onChange={(e) =>
                            setLayers((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, curingHours: e.target.value } : row))
                            )
                          }
                        />
                      </TableCell>
                      <TableCell className="w-36">
                        <Input
                          type="number"
                          value={l.minLengthM}
                          onChange={(e) =>
                            setLayers((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, minLengthM: e.target.value } : row))
                            )
                          }
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="users" className="space-y-4">
          {/* Pending Contractor Registrations */}
          <Card className={pendingUsers.length > 0 ? 'border-amber-300 bg-amber-50/30' : ''}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-amber-600" />
                Pending Contractor Registrations ({pendingUsers.length})
              </CardTitle>
              <CardDescription>
                Self-registered Contractors stay blocked until approved by an Administrator.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {pendingUsers.length === 0 ? (
                <p className="text-sm text-slate-500">No pending contractor registrations.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Registered At</TableHead>
                      <TableHead className="text-right">Decision</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pendingUsers.map((u) => (
                      <TableRow key={u.id}>
                        <TableCell className="font-medium">{u.name}</TableCell>
                        <TableCell className="text-xs text-slate-600">{u.email}</TableCell>
                        <TableCell>
                          <Badge variant="warning">Pending Approval</Badge>
                        </TableCell>
                        <TableCell className="text-xs text-slate-500">
                          {new Date(u.createdAt).toLocaleString()}
                        </TableCell>
                        <TableCell className="text-right space-x-2">
                          <Button
                            size="sm"
                            className="bg-emerald-600 hover:bg-emerald-700"
                            disabled={busy}
                            onClick={() => handleApproveUser(u.id, u.email)}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={busy}
                            onClick={() => handleRejectUser(u.id, u.email)}
                          >
                            <XCircle className="h-3.5 w-3.5" /> Reject
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Provision User</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateUser} className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                <Input type="email" value={userEmail} onChange={(e) => setUserEmail(e.target.value)} placeholder="Email" required />
                <Input value={userName} onChange={(e) => setUserName(e.target.value)} placeholder="Full Name" required />
                <Input type="password" value={userPassword} onChange={(e) => setUserPassword(e.target.value)} placeholder="Password (default: Password@123)" />
                <Select value={userRole} onChange={(e) => setUserRole(e.target.value)}>
                  <option value="CONTRACTOR">CONTRACTOR</option>
                  <option value="ENGINEER">ENGINEER</option>
                  <option value="PROJECT_MANAGER">PROJECT_MANAGER</option>
                  <option value="ADMIN">ADMIN</option>
                </Select>
                <Button type="submit" disabled={busy}>Add User</Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-5">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Registration</TableHead>
                    <TableHead>Access</TableHead>
                    <TableHead className="text-right">Manage</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((u) => {
                    const appr = APPROVAL_BADGE[u.approvalStatus] || APPROVAL_BADGE.APPROVED;
                    return (
                      <TableRow key={u.id}>
                        <TableCell className="font-medium">{u.name}</TableCell>
                        <TableCell className="text-xs text-slate-600">{u.email}</TableCell>
                        <TableCell className="w-44">
                          <Select value={u.role} onChange={(e) => handleRoleChange(u.id, e.target.value)}>
                            <option value="CONTRACTOR">CONTRACTOR</option>
                            <option value="ENGINEER">ENGINEER</option>
                            <option value="PROJECT_MANAGER">PROJECT_MANAGER</option>
                            <option value="ADMIN">ADMIN</option>
                          </Select>
                        </TableCell>
                        <TableCell>
                          <Badge variant={appr.variant}>{appr.label}</Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant={u.isActive ? 'success' : 'outline'}>
                            {u.isActive ? 'Active' : 'Inactive'}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right space-x-2">
                          {u.approvalStatus !== 'APPROVED' ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => handleApproveUser(u.id, u.email)}
                            >
                              Approve
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => handleActiveToggle(u)}
                            >
                              {u.isActive ? 'Deactivate' : 'Activate'}
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="audit">
          <Card>
            <CardHeader>
              <CardTitle>System Audit Log</CardTitle>
              <CardDescription>
                Records all registration approvals, package creations, team assignments, removals, overrides, and RFI transitions.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Time</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Package / Target</TableHead>
                    <TableHead>Change</TableHead>
                    <TableHead>Reason</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="text-xs text-slate-500">
                        {new Date(l.createdAt).toLocaleString()}
                      </TableCell>
                      <TableCell className="text-xs font-medium">
                        {l.actor?.name} <Badge variant="outline">{l.actorRole}</Badge>
                      </TableCell>
                      <TableCell className="text-xs font-semibold">{l.action}</TableCell>
                      <TableCell className="text-xs">
                        {l.package?.code ? (
                          <Badge variant="outline">{l.package.code}</Badge>
                        ) : null}{' '}
                        {l.rfi?.rfiNumber || (!l.package?.code ? l.entityType : '')}
                      </TableCell>
                      <TableCell className="text-xs">
                        {l.oldValue || '—'} → {l.newValue || '—'}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600">{l.reason || '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
