import React, { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  RefreshCw,
  RotateCcw,
  Scissors,
  Send,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { api, extractApiError } from '@/lib/api';
import { useAppAuth } from '@/context/AuthContext';
import { formatChainage, formatLengthKm, formatRfiRange } from '@/lib/chainage';
import { StatusBadge } from '@/components/rfi/StatusBadge';
import { PartialApproveDialog } from '@/components/rfi/PartialApproveDialog';
import { RevokeDialog } from '@/components/rfi/RevokeDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert } from '@/components/ui/alert';
import { Input, Textarea } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const FLOW_STEPS = ['DRAFT', 'SUBMITTED', 'SCHEDULED', 'INSPECTED'];

export function RfiDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAppAuth();

  const [rfi, setRfi] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [busy, setBusy] = useState(false);

  // Dialog states
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduledFor, setScheduledFor] = useState('');
  const [inspectOpen, setInspectOpen] = useState(false);
  const [inspectionNotes, setInspectionNotes] = useState(
    'Layer thickness, moisture, and field dry density verified on site.'
  );
  const [approveOpen, setApproveOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [partialOpen, setPartialOpen] = useState(false);
  const [revokeOpen, setRevokeOpen] = useState(false);

  const loadRfi = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/rfis/${id}`);
      setRfi(res.data.rfi);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadRfi();
  }, [loadRfi]);

  const runAction = async (fn, closeModal) => {
    setBusy(true);
    setActionError(null);
    try {
      await fn();
      closeModal?.();
      await loadRfi();
    } catch (err) {
      setActionError(extractApiError(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <div className="p-8 text-center text-sm text-slate-500">Loading RFI...</div>;
  if (error) return <Alert variant="destructive">{error}</Alert>;
  if (!rfi) return null;

  const isContractor = user?.role === 'CONTRACTOR';
  const isEngineer = user?.role === 'ENGINEER';
  const hasActiveApproved = rfi.approvedSegments?.some((s) => s.status === 'ACTIVE');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link to="/rfis">
            <Button variant="outline" size="icon">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">{rfi.rfiNumber}</h1>
              <StatusBadge status={rfi.status} atRisk={rfi.atRisk} />
              <Badge variant="outline">v{rfi.version}</Badge>
            </div>
            <p className="text-sm text-slate-500">
              {rfi.package?.code} • {rfi.layer?.name} • {formatRfiRange(rfi)} (
              {formatLengthKm(rfi.physStartM, rfi.physEndM)})
            </p>
          </div>
        </div>

        <Button variant="outline" size="sm" onClick={loadRfi}>
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </Button>
      </div>

      {rfi.atRisk && (
        <Alert variant="destructive" className="flex items-start gap-2">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <div className="font-semibold">Flagged At Risk (Lower-Layer Approval Revoked)</div>
            <div>{rfi.atRiskReason}</div>
          </div>
        </Alert>
      )}

      {actionError && (
        <Alert variant="destructive" className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <div className="font-semibold">Action Blocked</div>
              <div>{actionError}</div>
            </div>
          </div>
          <Button size="sm" variant="outline" onClick={loadRfi}>
            Reload Latest
          </Button>
        </Alert>
      )}

      {/* Lifecycle Stepper */}
      <Card>
        <CardContent className="p-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[...FLOW_STEPS, rfi.status === 'REJECTED' || rfi.status === 'PARTLY_APPROVED' ? rfi.status : 'APPROVED'].map(
              (step, idx) => {
                const order = [...FLOW_STEPS, 'APPROVED', 'REJECTED', 'PARTLY_APPROVED'];
                const currentIdx = order.indexOf(rfi.status);
                const stepIdx = order.indexOf(step);
                const reached =
                  rfi.status === step ||
                  (idx < 4 && currentIdx >= idx) ||
                  (idx === 4 && ['APPROVED', 'REJECTED', 'PARTLY_APPROVED'].includes(rfi.status));

                return (
                  <div
                    key={step}
                    className={`rounded-lg border p-3 text-center text-xs font-semibold ${
                      rfi.status === step
                        ? 'border-blue-600 bg-blue-50 text-blue-900'
                        : reached
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-slate-50 text-slate-400'
                    }`}
                  >
                    {idx + 1}. {step.replace('_', ' ')}
                  </div>
                );
              }
            )}
          </div>
        </CardContent>
      </Card>

      {/* Role-Specific Action Bar */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm uppercase tracking-wider text-slate-500">
            Workflow Actions ({user?.role})
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2.5">
          {isContractor && rfi.status === 'DRAFT' && (
            <Button
              disabled={busy}
              onClick={() =>
                runAction(() => api.post(`/rfis/${rfi.id}/submit`, { version: rfi.version }))
              }
            >
              <Send className="h-4 w-4" /> Submit RFI for Inspection
            </Button>
          )}

          {isContractor && rfi.status === 'REJECTED' && (
            <Button
              disabled={busy}
              onClick={() =>
                runAction(async () => {
                  const res = await api.post(`/rfis/${rfi.id}/revise`, { submitNow: false });
                  navigate(`/rfis/${res.data.rfi.id}`);
                })
              }
            >
              <RotateCcw className="h-4 w-4" /> Create Revision ({rfi.baseNumber}/R{rfi.revision + 1})
            </Button>
          )}

          {isEngineer && rfi.status === 'SUBMITTED' && (
            <Button onClick={() => setScheduleOpen(true)}>
              Schedule Inspection
            </Button>
          )}

          {isEngineer && rfi.status === 'SCHEDULED' && (
            <Button onClick={() => setInspectOpen(true)}>
              <ClipboardCheck className="h-4 w-4" /> Record Site Inspection
            </Button>
          )}

          {isEngineer && rfi.status === 'INSPECTED' && (
            <>
              <Button className="bg-emerald-600 hover:bg-emerald-700" onClick={() => setApproveOpen(true)}>
                <CheckCircle2 className="h-4 w-4" /> Approve Full Stretch
              </Button>
              <Button variant="outline" onClick={() => setPartialOpen(true)}>
                <Scissors className="h-4 w-4" /> Partial Approve & Split
              </Button>
              <Button variant="destructive" onClick={() => setRejectOpen(true)}>
                <XCircle className="h-4 w-4" /> Reject RFI
              </Button>
            </>
          )}

          {isEngineer && hasActiveApproved && (
            <Button variant="destructive" onClick={() => setRevokeOpen(true)}>
              <AlertTriangle className="h-4 w-4" /> Revoke Approval (Lab Failure)
            </Button>
          )}

          {!isContractor && !isEngineer && (
            <span className="text-sm text-slate-500">
              Read-only view for {user?.role}. State transitions are restricted to Contractors and Engineers.
            </span>
          )}
        </CardContent>
      </Card>

      {/* Details & Revisions */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Inspection & Technical Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div>
              <span className="font-semibold text-slate-600">Work Description: </span>
              <span>{rfi.workDescription || '—'}</span>
            </div>
            <div>
              <span className="font-semibold text-slate-600">Inspection Notes: </span>
              <span>{rfi.inspectionNotes || '—'}</span>
            </div>
            <div>
              <span className="font-semibold text-slate-600">Decision Remarks: </span>
              <span>{rfi.decisionRemarks || '—'}</span>
            </div>
            {rfi.rejectionReason && (
              <div className="rounded-md bg-red-50 p-3 text-red-900">
                <span className="font-semibold">Rejection Reason: </span>
                {rfi.rejectionReason}
              </div>
            )}
            {rfi.parentRfi && (
              <div>
                <span className="font-semibold text-slate-600">Parent RFI: </span>
                <Link to={`/rfis/${rfi.parentRfi.id}`} className="text-blue-600 hover:underline">
                  {rfi.parentRfi.rfiNumber}
                </Link>
              </div>
            )}
            {rfi.revisions?.length > 0 && (
              <div>
                <span className="font-semibold text-slate-600">Spawned Revisions: </span>
                <div className="mt-1 flex flex-wrap gap-2">
                  {rfi.revisions.map((rev) => (
                    <Link
                      key={rev.id}
                      to={`/rfis/${rev.id}`}
                      className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium text-blue-600 hover:bg-slate-50"
                    >
                      {rev.rfiNumber} ({formatChainage(rev.startChainageM)}–{formatChainage(rev.endChainageM)})
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Approved Segments (Progress Source)</CardTitle>
            <CardDescription>Only ACTIVE segments contribute to layer km done.</CardDescription>
          </CardHeader>
          <CardContent>
            {rfi.approvedSegments?.length === 0 ? (
              <p className="text-sm text-slate-500">No approved segments recorded on this RFI.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Chainage</TableHead>
                    <TableHead>Length</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Approved At</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rfi.approvedSegments.map((seg) => (
                    <TableRow key={seg.id}>
                      <TableCell className="font-mono text-xs">
                        {formatChainage(seg.startChainageM)} to {formatChainage(seg.endChainageM)}
                      </TableCell>
                      <TableCell className="text-xs">
                        {((seg.physEndM - seg.physStartM) / 1000).toFixed(3)} km
                      </TableCell>
                      <TableCell>
                        <Badge variant={seg.status === 'ACTIVE' ? 'success' : 'destructive'}>
                          {seg.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-slate-500">
                        {new Date(seg.approvedAt).toLocaleString()}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Audit Trail */}
      <Card>
        <CardHeader>
          <CardTitle>Complete Audit Trail</CardTitle>
          <CardDescription>Immutable log of who changed what, old/new values, and timestamps.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Timestamp</TableHead>
                <TableHead>Actor</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Old → New</TableHead>
                <TableHead>Reason / Notes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rfi.auditLogs?.map((log) => (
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
        </CardContent>
      </Card>

      {/* Schedule Modal */}
      <Dialog open={scheduleOpen} onOpenChange={setScheduleOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Schedule Site Inspection</DialogTitle>
            <DialogDescription>Transition {rfi.rfiNumber} from SUBMITTED to SCHEDULED.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Inspection Date & Time (optional, defaults to now)
              </label>
              <Input
                type="datetime-local"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setScheduleOpen(false)}>Cancel</Button>
              <Button
                disabled={busy}
                onClick={() =>
                  runAction(
                    () =>
                      api.post(`/rfis/${rfi.id}/schedule`, {
                        version: rfi.version,
                        ...(scheduledFor ? { scheduledFor: new Date(scheduledFor).toISOString() } : {}),
                      }),
                    () => setScheduleOpen(false)
                  )
                }
              >
                Confirm Schedule
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Inspect Modal */}
      <Dialog open={inspectOpen} onOpenChange={setInspectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Site Inspection</DialogTitle>
            <DialogDescription>Transition {rfi.rfiNumber} from SCHEDULED to INSPECTED.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Textarea
              value={inspectionNotes}
              onChange={(e) => setInspectionNotes(e.target.value)}
              placeholder="Field test observations..."
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setInspectOpen(false)}>Cancel</Button>
              <Button
                disabled={busy}
                onClick={() =>
                  runAction(
                    () =>
                      api.post(`/rfis/${rfi.id}/inspect`, {
                        version: rfi.version,
                        inspectionNotes,
                      }),
                    () => setInspectOpen(false)
                  )
                }
              >
                Save Inspection
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Full Approval Confirmation Modal */}
      <Dialog open={approveOpen} onOpenChange={setApproveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Full Approval</DialogTitle>
            <DialogDescription>
              Approve the full stretch ({formatRfiRange(rfi)}) for {rfi.rfiNumber}? This updates layer progress immediately.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setApproveOpen(false)}>Cancel</Button>
            <Button
              className="bg-emerald-600 hover:bg-emerald-700"
              disabled={busy}
              onClick={() =>
                runAction(
                  () =>
                    api.post(`/rfis/${rfi.id}/decide`, {
                      version: rfi.version,
                      decision: 'APPROVE',
                      remarks: 'Approved after inspection',
                    }),
                  () => setApproveOpen(false)
                )
              }
            >
              Confirm Approval
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Reject Modal */}
      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject RFI</DialogTitle>
            <DialogDescription>
              Contractor will be able to remediate and resubmit as {rfi.baseNumber}/R{rfi.revision + 1}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Textarea
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder="Specify non-conformance details..."
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRejectOpen(false)}>Cancel</Button>
              <Button
                variant="destructive"
                disabled={busy || !rejectionReason.trim()}
                onClick={() =>
                  runAction(
                    () =>
                      api.post(`/rfis/${rfi.id}/decide`, {
                        version: rfi.version,
                        decision: 'REJECT',
                        rejectionReason,
                      }),
                    () => setRejectOpen(false)
                  )
                }
              >
                Confirm Rejection
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Partial Approve Dialog */}
      <PartialApproveDialog
        open={partialOpen}
        onOpenChange={setPartialOpen}
        rfi={rfi}
        submitting={busy}
        error={actionError}
        onConfirm={(data) =>
          runAction(
            () =>
              api.post(`/rfis/${rfi.id}/decide`, {
                version: rfi.version,
                decision: 'PARTLY_APPROVE',
                ...data,
              }),
            () => setPartialOpen(false)
          )
        }
      />

      {/* Revoke Dialog (Variant B) */}
      <RevokeDialog
        open={revokeOpen}
        onOpenChange={setRevokeOpen}
        rfi={rfi}
        submitting={busy}
        error={actionError}
        onConfirm={(data) =>
          runAction(
            () =>
              api.post(`/rfis/${rfi.id}/revoke`, {
                version: rfi.version,
                ...data,
              }),
            () => setRevokeOpen(false)
          )
        }
      />
    </div>
  );
}
