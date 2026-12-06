import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, UserCheck, UserMinus, UserPlus } from 'lucide-react';
import { api, extractApiError } from '@/lib/api';
import { PackageStatusBadge } from '@/components/packages/PackageStatusBadge';
import { NoAssignedPackagesCard } from '@/components/packages/NoAssignedPackagesCard';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Alert } from '@/components/ui/alert';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export function TeamPage({ packages, selectedPackageId }) {
  const [assignments, setAssignments] = useState([]);
  const [memberEmail, setMemberEmail] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);

  const loadTeam = useCallback(async () => {
    if (!selectedPackageId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/packages/${selectedPackageId}/team`);
      setAssignments(res.data.assignments || []);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [selectedPackageId]);

  useEffect(() => {
    loadTeam();
  }, [loadTeam]);

  if (!selectedPackageId || packages.length === 0) {
    return <NoAssignedPackagesCard title="No Packages Assigned to Manage" />;
  }

  const activePkg = packages.find((p) => p.id === selectedPackageId);

  const handleAssign = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.post(`/packages/${selectedPackageId}/team`, {
        email: memberEmail.trim(),
      });
      setMemberEmail('');
      setMessage('Member assigned to package successfully.');
      await loadTeam();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (assignment, nextActive) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.patch(`/packages/${selectedPackageId}/team/${assignment.userId}`, {
        isActive: nextActive,
      });
      setMessage(
        `${assignment.user.email} access ${nextActive ? 'reactivated' : 'removed'} for ${activePkg?.code}.`
      );
      await loadTeam();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Package Team Management
          </h1>
          <p className="text-sm text-slate-500">
            Assign or remove Contractors and Engineers on packages you manage using their registered email addresses.
          </p>
        </div>

        {activePkg && (
          <Link to={`/packages/${activePkg.id}`}>
            <Button variant="outline" size="sm">
              Full Package Details <ExternalLink className="h-3.5 w-3.5" />
            </Button>
          </Link>
        )}
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}
      {message && <Alert variant="success">{message}</Alert>}

      {/* Assigned Packages Overview */}
      <Card>
        <CardHeader>
          <CardTitle>Your Assigned Packages</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Code</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Progress</TableHead>
                <TableHead>Contractors / Engineers</TableHead>
                <TableHead className="text-right">Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {packages.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-semibold">{p.code}</TableCell>
                  <TableCell>{p.name}</TableCell>
                  <TableCell>
                    <PackageStatusBadge status={p.status} statusLabel={p.statusLabel} />
                  </TableCell>
                  <TableCell>{p.overallPercent ?? 0}%</TableCell>
                  <TableCell className="text-xs">
                    {p.teamCounts?.contractors ?? 0} Contractors • {p.teamCounts?.engineers ?? 0} Engineers
                  </TableCell>
                  <TableCell className="text-right">
                    <Link to={`/packages/${p.id}`}>
                      <Button variant="outline" size="sm">Open</Button>
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Active Package Team Editor */}
      <Card>
        <CardHeader>
          <CardTitle>
            Assigned Team — {activePkg?.code} ({activePkg?.name})
          </CardTitle>
          <CardDescription>
            Project Managers can assign or deactivate Contractor and Engineer accounts, but cannot change user roles or modify other Project Managers.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleAssign} className="flex flex-wrap gap-3">
            <Input
              type="email"
              value={memberEmail}
              onChange={(e) => setMemberEmail(e.target.value)}
              placeholder="Enter registered Contractor or Engineer email (e.g. contractor@rfi.local)"
              className="max-w-md"
              required
            />
            <Button type="submit" disabled={busy}>
              <UserPlus className="h-4 w-4" /> Assign to {activePkg?.code}
            </Button>
          </form>

          {loading ? (
            <div className="p-4 text-sm text-slate-500">Loading team...</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Access Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {assignments.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="font-medium">{a.user.name}</TableCell>
                    <TableCell className="text-xs text-slate-600">{a.user.email}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          a.role === 'PROJECT_MANAGER'
                            ? 'success'
                            : a.role === 'CONTRACTOR'
                            ? 'info'
                            : 'purple'
                        }
                      >
                        {a.role}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={a.isActive ? 'success' : 'destructive'}>
                        {a.isActive ? 'Active' : 'Removed'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      {a.role === 'PROJECT_MANAGER' ? (
                        <span className="text-xs text-slate-400">Managed by Admin</span>
                      ) : a.isActive ? (
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={busy}
                          onClick={() => handleToggle(a, false)}
                        >
                          <UserMinus className="h-3.5 w-3.5" /> Remove
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => handleToggle(a, true)}
                        >
                          <UserCheck className="h-3.5 w-3.5" /> Reactivate
                        </Button>
                      )}
                    </TableCell>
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
