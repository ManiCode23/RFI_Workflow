import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Clock, Layers } from 'lucide-react';
import { api, extractApiError } from '@/lib/api';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert } from '@/components/ui/alert';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { StatusBadge } from '@/components/rfi/StatusBadge';
import { NoAssignedPackagesCard } from '@/components/packages/NoAssignedPackagesCard';

export function StuckAlertsPage({ selectedPackageId }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadStuck = useCallback(async () => {
    if (!selectedPackageId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/progress/stuck', { params: { packageId: selectedPackageId } });
      setData(res.data);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [selectedPackageId]);

  useEffect(() => {
    loadStuck();
  }, [loadStuck]);

  if (!selectedPackageId) return <NoAssignedPackagesCard />;
  if (loading) return <div className="p-8 text-sm text-slate-500">Analyzing stuck stretches...</div>;
  if (error) return <Alert variant="destructive">{error}</Alert>;
  if (!data) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Stuck Stretches & SLA Escalations
        </h1>
        <p className="text-sm text-slate-500">
          Identifies idle stretches (&gt;30 days without next layer), overdue inspections (&gt;48 hours), and revoked-dependency risks.
        </p>
      </div>

      <Tabs defaultValue="idle">
        <TabsList>
          <TabsTrigger value="idle" className="gap-1.5">
            <Layers className="h-4 w-4" />
            Idle Stretches &gt;30d ({data.idleApprovedStretches.length})
          </TabsTrigger>
          <TabsTrigger value="overdue" className="gap-1.5">
            <Clock className="h-4 w-4" />
            Inspections &gt;48h ({data.overdueInspections.length})
          </TabsTrigger>
          <TabsTrigger value="atRisk" className="gap-1.5">
            <AlertTriangle className="h-4 w-4" />
            At-Risk Upper RFIs ({data.atRiskRfis.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="idle">
          <Card>
            <CardHeader>
              <CardTitle>Approved Over 30 Days Ago — Next Layer Not Started</CardTitle>
              <CardDescription>
                Stretches where a lower layer was approved &gt;30 days ago with zero open or approved RFIs on the next layer.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.idleApprovedStretches.length === 0 ? (
                <p className="text-sm text-slate-500">No idle stretches exceeding 30 days.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Approved Layer → Missing Next Layer</TableHead>
                      <TableHead>Chainage Stretch</TableHead>
                      <TableHead>Length</TableHead>
                      <TableHead>Days Idle</TableHead>
                      <TableHead>Source RFI</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.idleApprovedStretches.map((s, idx) => (
                      <TableRow key={idx}>
                        <TableCell className="font-medium">
                          {s.approvedLayerName} → <span className="text-red-600">{s.nextLayerName}</span>
                        </TableCell>
                        <TableCell className="font-mono text-xs">{s.rangeLabel}</TableCell>
                        <TableCell>{s.lengthKm.toFixed(3)} km</TableCell>
                        <TableCell>
                          <Badge variant="warning">{s.daysSinceApproved} days</Badge>
                        </TableCell>
                        <TableCell>
                          <Link to={`/rfis/${s.rfiId}`} className="text-blue-600 hover:underline">
                            {s.rfiNumber}
                          </Link>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="overdue">
          <Card>
            <CardHeader>
              <CardTitle>RFIs Waiting &gt;48 Hours for Inspection</CardTitle>
            </CardHeader>
            <CardContent>
              {data.overdueInspections.length === 0 ? (
                <p className="text-sm text-slate-500">All pending inspections are within the 48-hour SLA.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>RFI Number</TableHead>
                      <TableHead>Layer</TableHead>
                      <TableHead>Chainage</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Hours Waiting</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.overdueInspections.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell>
                          <Link to={`/rfis/${r.id}`} className="font-semibold text-blue-600 hover:underline">
                            {r.rfiNumber}
                          </Link>
                        </TableCell>
                        <TableCell>{r.layerName}</TableCell>
                        <TableCell className="font-mono text-xs">{r.rangeLabel}</TableCell>
                        <TableCell>
                          <StatusBadge status={r.status} />
                        </TableCell>
                        <TableCell>
                          <Badge variant="destructive">{r.hoursWaiting} hours</Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="atRisk">
          <Card>
            <CardHeader>
              <CardTitle>Upper-Layer RFIs Flagged At Risk</CardTitle>
              <CardDescription>
                Automatically flagged when a lower-layer approval is revoked after lab test failure.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.atRiskRfis.length === 0 ? (
                <p className="text-sm text-slate-500">No RFIs are currently flagged at risk.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>RFI Number</TableHead>
                      <TableHead>Layer</TableHead>
                      <TableHead>Chainage</TableHead>
                      <TableHead>Reason</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.atRiskRfis.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell>
                          <Link to={`/rfis/${r.id}`} className="font-semibold text-blue-600 hover:underline">
                            {r.rfiNumber}
                          </Link>
                        </TableCell>
                        <TableCell>{r.layerName}</TableCell>
                        <TableCell className="font-mono text-xs">{r.rangeLabel}</TableCell>
                        <TableCell className="text-xs text-red-700">{r.atRiskReason}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
