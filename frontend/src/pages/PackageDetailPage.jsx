import React, { useEffect, useState, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  PauseCircle,
  PlayCircle,
  ShieldAlert,
  UserCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { api, extractApiError } from '@/lib/api';
import { formatChainage } from '@/lib/chainage';
import { useAppAuth } from '@/context/AuthContext';
import { PackageStatusBadge } from '@/components/packages/PackageStatusBadge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Alert } from '@/components/ui/alert';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export function PackageDetailPage({ onRefreshGlobals }) {
  const { id } = useParams();
  const { user } = useAppAuth();

  const [pkg, setPkg] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);

  const [memberEmail, setMemberEmail] = useState('');
  const [assignReason, setAssignReason] = useState('');
  const [busy, setBusy] = useState(false);

  const loadPackage = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/packages/${id}`);
      setPkg(res.data.package);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadPackage();
  }, [loadPackage]);

  const isAdmin = user?.role === 'ADMIN';
  const isPm = user?.role === 'PROJECT_MANAGER';
  const canManageTeam = isAdmin || isPm;

  const handleAssignMember = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.post(`/packages/${id}/team`, {
        email: memberEmail.trim(),
        ...(assignReason.trim() ? { reason: assignReason.trim() } : {}),
      });
      setMemberEmail('');
      setAssignReason('');
      setMessage('Team member assigned successfully.');
      await loadPackage();
      onRefreshGlobals?.();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAccess = async (assignment, nextActive) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.patch(`/packages/${id}/team/${assignment.userId}`, {
        isActive: nextActive,
        reason: isAdmin
          ? `Admin override: ${nextActive ? 'reactivated' : 'revoked'} ${assignment.user.email}`
          : `PM ${nextActive ? 'reactivated' : 'removed'} ${assignment.user.email}`,
      });
      setMessage(
        `${assignment.user.email} access ${nextActive ? 'restored' : 'revoked'} for ${pkg.code}.`
      );
      await loadPackage();
      onRefreshGlobals?.();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleHold = async () => {
    if (!pkg) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.patch(`/packages/${pkg.id}/status`, {
        isOnHold: !pkg.isOnHold,
        reason: !pkg.isOnHold ? 'Placed On Hold by Admin' : 'Resumed by Admin',
      });
      setMessage(!pkg.isOnHold ? 'Package placed On Hold.' : 'Package resumed.');
      await loadPackage();
      onRefreshGlobals?.();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="p-8 text-sm text-slate-500">Loading package details...</div>;
  }

  if (error && !pkg) {
    return (
      <div className="space-y-4">
        <Alert variant="destructive">{error}</Alert>
        <Link to={isAdmin ? '/admin' : '/dashboard'}>
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4" /> Back
          </Button>
        </Link>
      </div>
    );
  }

  if (!pkg) return null;

  const pmAssignments = (pkg.assignments || []).filter((a) => a.role === 'PROJECT_MANAGER');
  const teamAssignments = (pkg.assignments || []).filter((a) => a.role !== 'PROJECT_MANAGER');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link to={isAdmin ? '/admin' : isPm ? '/team' : '/dashboard'}>
            <Button variant="outline" size="icon">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                {pkg.code} — {pkg.name}
              </h1>
              <PackageStatusBadge status={pkg.status} statusLabel={pkg.statusLabel} />
            </div>
            <p className="text-sm text-slate-500">
              Chainage {formatChainage(pkg.startChainageM)} to {formatChainage(pkg.endChainageM)} (
              {(pkg.totalPhysicalLengthM / 1000).toFixed(3)} km) • Overall Progress:{' '}
              <strong>{pkg.overallPercent}%</strong>
            </p>
          </div>
        </div>

        {isAdmin && (
          <Button
            variant={pkg.isOnHold ? 'default' : 'outline'}
            size="sm"
            disabled={busy}
            onClick={handleToggleHold}
          >
            {pkg.isOnHold ? (
              <>
                <PlayCircle className="h-4 w-4" /> Resume Package
              </>
            ) : (
              <>
                <PauseCircle className="h-4 w-4" /> Put Package On Hold
              </>
            )}
          </Button>
        )}
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}
      {message && <Alert variant="success">{message}</Alert>}

      {/* Layer Progress Summary & Assigned Project Manager */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Package Layer Progress</CardTitle>
            <CardDescription>Derived strictly from active approved RFI segments.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {pkg.layerProgress?.map((l) => (
              <div key={l.layerId} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">
                    {l.sequenceOrder}. {l.name}
                  </span>
                  <span className="text-slate-600">
                    {l.kmDone.toFixed(3)} / {l.totalKm} km ({l.percentComplete}%)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, l.percentComplete)}%`,
                      backgroundColor: l.colorHex,
                    }}
                  />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Assigned Project Manager(s)</CardTitle>
            <CardDescription>
              {isAdmin
                ? 'Admin can assign or revoke Project Managers on this package.'
                : 'Only Administrators can assign or modify Project Manager access.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {pmAssignments.length === 0 ? (
              <p className="text-sm text-slate-500">No Project Manager assigned.</p>
            ) : (
              <div className="divide-y rounded-lg border">
                {pmAssignments.map((a) => (
                  <div key={a.id} className="flex items-center justify-between px-3 py-2.5 text-sm">
                    <div>
                      <div className="font-semibold text-slate-900">{a.user.name}</div>
                      <div className="text-xs text-slate-500">{a.user.email}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={a.isActive ? 'success' : 'outline'}>
                        {a.isActive ? 'Active PM' : 'Revoked'}
                      </Badge>
                      {isAdmin && (
                        <Button
                          size="sm"
                          variant={a.isActive ? 'outline' : 'default'}
                          disabled={busy}
                          onClick={() => handleToggleAccess(a, !a.isActive)}
                        >
                          {a.isActive ? 'Revoke' : 'Restore'}
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 pt-2 text-center">
              <div className="rounded-lg border bg-slate-50 p-3">
                <div className="text-xl font-bold text-slate-900">{pkg.contractors?.length || 0}</div>
                <div className="text-xs text-slate-500">Active Contractors</div>
              </div>
              <div className="rounded-lg border bg-slate-50 p-3">
                <div className="text-xl font-bold text-slate-900">{pkg.engineers?.length || 0}</div>
                <div className="text-xs text-slate-500">Active Engineers</div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Team Assignments (Contractors & Engineers) */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {isAdmin && <ShieldAlert className="h-4 w-4 text-amber-600" />}
            Package Team Assignments (Contractors &amp; Engineers)
          </CardTitle>
          <CardDescription>
            {isAdmin
              ? 'Admin can directly assign, reactivate, or revoke any Contractor, Engineer, or Project Manager (overriding PM assignments if needed).'
              : isPm
              ? 'Assign approved Contractors or Engineers by their unique registered email address, or deactivate their access to this package.'
              : 'View team members assigned to this package.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {canManageTeam && (
            <form onSubmit={handleAssignMember} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <Input
                type="email"
                value={memberEmail}
                onChange={(e) => setMemberEmail(e.target.value)}
                placeholder={
                  isAdmin
                    ? 'Registered user email (Contractor, Engineer, or PM)'
                    : 'Registered Contractor or Engineer email'
                }
                className="sm:col-span-2"
                required
              />
              <Input
                value={assignReason}
                onChange={(e) => setAssignReason(e.target.value)}
                placeholder="Assignment note / reason (optional)"
              />
              <Button type="submit" disabled={busy}>
                <UserPlus className="h-4 w-4" /> Assign by Email
              </Button>
            </form>
          )}

          {teamAssignments.length === 0 ? (
            <p className="text-sm text-slate-500">No Contractors or Engineers assigned yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Assigned By</TableHead>
                  <TableHead>Updated</TableHead>
                  {canManageTeam && <TableHead className="text-right">Action</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {teamAssignments.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="font-medium">{a.user.name}</TableCell>
                    <TableCell className="text-xs text-slate-600">{a.user.email}</TableCell>
                    <TableCell>
                      <Badge variant={a.role === 'CONTRACTOR' ? 'info' : 'purple'}>
                        {a.role}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={a.isActive ? 'success' : 'destructive'}>
                        {a.isActive ? 'Active' : 'Removed / Inactive'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-slate-500">
                      {a.assignedBy?.name || '—'}
                    </TableCell>
                    <TableCell className="text-xs text-slate-500">
                      {new Date(a.updatedAt).toLocaleString()}
                    </TableCell>
                    {canManageTeam && (
                      <TableCell className="text-right">
                        {a.isActive ? (
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={busy}
                            onClick={() => handleToggleAccess(a, false)}
                          >
                            <UserMinus className="h-3.5 w-3.5" /> Remove Access
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => handleToggleAccess(a, true)}
                          >
                            <UserCheck className="h-3.5 w-3.5" /> Reactivate
                          </Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Package Audit Log */}
      <Card>
        <CardHeader>
          <CardTitle>Package Assignment &amp; Activity Audit Log</CardTitle>
          <CardDescription>
            Every team assignment, removal, revocation, override, and package event is recorded immutably.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {pkg.auditLogs?.length === 0 ? (
            <p className="text-sm text-slate-500">No audit entries recorded for this package yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Timestamp</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Old → New</TableHead>
                  <TableHead>Reason</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pkg.auditLogs?.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell className="text-xs text-slate-500">
                      {new Date(log.createdAt).toLocaleString()}
                    </TableCell>
                    <TableCell className="text-xs font-medium">
                      {log.actor?.name} <Badge variant="outline">{log.actorRole}</Badge>
                    </TableCell>
                    <TableCell className="text-xs font-semibold">{log.action}</TableCell>
                    <TableCell className="text-xs">
                      {log.oldValue || '—'} → <strong>{log.newValue || '—'}</strong>
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">{log.reason || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
