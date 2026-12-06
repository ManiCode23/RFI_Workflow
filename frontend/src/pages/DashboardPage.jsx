import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  FileDown,
  Layers,
  TrendingDown,
} from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  BarChart,
  Bar,
} from 'recharts';
import { api, extractApiError } from '@/lib/api';
import { useAppAuth } from '@/context/AuthContext';
import { NoAssignedPackagesCard } from '@/components/packages/NoAssignedPackagesCard';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Alert } from '@/components/ui/alert';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export function DashboardPage({ selectedPackageId }) {
  const { user } = useAppAuth();
  const [asOf, setAsOf] = useState('');
  const [summary, setSummary] = useState(null);
  const [planData, setPlanData] = useState(null);
  const [stuck, setStuck] = useState(null);
  const [selectedLayerCode, setSelectedLayerCode] = useState('GSB');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const loadData = useCallback(async () => {
    if (!selectedPackageId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [sumRes, planRes, stuckRes] = await Promise.all([
        api.get('/progress/summary', {
          params: { packageId: selectedPackageId, ...(asOf ? { asOf } : {}) },
        }),
        api.get('/plans', { params: { packageId: selectedPackageId } }),
        api.get('/progress/stuck', { params: { packageId: selectedPackageId } }),
      ]);
      setSummary(sumRes.data);
      setPlanData(planRes.data);
      setStuck(stuckRes.data);
      if (sumRes.data.layers?.length && !sumRes.data.layers.some((l) => l.code === selectedLayerCode)) {
        setSelectedLayerCode(sumRes.data.layers[0].code);
      }
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [selectedPackageId, asOf]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleDownloadPdf = async () => {
    if (!selectedPackageId) return;
    setDownloadingPdf(true);
    try {
      const res = await api.get('/reports/weekly-pdf', {
        params: { packageId: selectedPackageId },
        responseType: 'blob',
      });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `weekly-progress-${summary?.package?.code || 'package'}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setDownloadingPdf(false);
    }
  };

  if (!selectedPackageId) {
    return <NoAssignedPackagesCard />;
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-64 animate-pulse rounded bg-slate-200" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl bg-slate-200" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return <Alert variant="destructive">{error}</Alert>;
  }

  if (!summary) return null;

  const totalLayerKmDone = summary.layers.reduce((acc, l) => acc + l.kmDone, 0);
  const idleCount = stuck?.idleApprovedStretches?.length || 0;
  const overdueCount = stuck?.overdueInspections?.length || 0;
  const atRiskCount = stuck?.atRiskRfis?.length || 0;

  return (
    <div className="space-y-6">
      {/* Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Layer-Wise Progress Dashboard
          </h1>
          <p className="text-sm text-slate-500">
            Progress is computed strictly from approved RFI segments ({summary.package.code}:{' '}
            {summary.package.startChainage} to {summary.package.endChainage}, {summary.package.totalKm} km).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 rounded-lg border bg-white px-3 py-1.5 shadow-sm">
            <Calendar className="h-4 w-4 text-slate-500" />
            <span className="text-xs font-medium text-slate-600">As of Date:</span>
            <Input
              type="date"
              value={asOf}
              onChange={(e) => setAsOf(e.target.value)}
              className="h-7 w-36 border-0 p-0 text-xs shadow-none focus-visible:ring-0"
            />
            {asOf && (
              <button
                onClick={() => setAsOf('')}
                className="text-xs font-semibold text-blue-600 hover:underline"
              >
                Live
              </button>
            )}
          </div>

          <Button variant="outline" size="sm" onClick={handleDownloadPdf} disabled={downloadingPdf}>
            <FileDown className="h-4 w-4" />
            {downloadingPdf ? 'Generating PDF...' : 'Weekly Progress PDF'}
          </Button>

          {user?.role === 'CONTRACTOR' && (
            <Link to="/rfis">
              <Button size="sm">Manage & Raise RFIs</Button>
            </Link>
          )}
          {user?.role === 'ENGINEER' && (
            <Link to="/rfis?status=SUBMITTED">
              <Button size="sm">Inspection Queue</Button>
            </Link>
          )}
          {user?.role === 'PROJECT_MANAGER' && (
            <Link to="/plans">
              <Button size="sm">Update Monthly Plan</Button>
            </Link>
          )}
        </div>
      </div>

      {asOf && (
        <Alert variant="warning">
          Viewing historical snapshot as of <strong>{asOf}</strong>. Clear the date filter to return to live progress.
        </Alert>
      )}

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-slate-600">Overall Completion</CardTitle>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{summary.overallPercent}%</div>
            <p className="text-xs text-slate-500">
              {totalLayerKmDone.toFixed(2)} cumulative layer-km approved
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-slate-600">Stuck Stretches (&gt;30d)</CardTitle>
            <Layers className="h-4 w-4 text-amber-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{idleCount}</div>
            <Link to="/alerts" className="text-xs text-blue-600 hover:underline">
              Approved lower layers waiting next layer
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-slate-600">Overdue Inspections (&gt;48h)</CardTitle>
            <Clock className="h-4 w-4 text-orange-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{overdueCount}</div>
            <Link to="/alerts" className="text-xs text-blue-600 hover:underline">
              Submitted/Scheduled RFIs breaching SLA
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-slate-600">At-Risk Upper RFIs</CardTitle>
            <AlertTriangle className="h-4 w-4 text-red-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{atRiskCount}</div>
            <Link to="/alerts" className="text-xs text-blue-600 hover:underline">
              Impacted by revoked lower-layer lab tests
            </Link>
          </CardContent>
        </Card>
      </div>

      {/* Layer Progress Bars + Bar Chart */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Layer-Wise Approved Length (Bottom to Top)</CardTitle>
            <CardDescription>Overlaps counted once; reflects active approved segments only.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {summary.layers.map((layer) => (
              <div key={layer.layerId} className="space-y-1.5">
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2 font-medium text-slate-800">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: layer.colorHex }}
                    />
                    {layer.sequenceOrder}. {layer.name}
                    {layer.curingHours > 0 && (
                      <Badge variant="outline" className="text-[10px]">
                        {layer.curingHours}h curing
                      </Badge>
                    )}
                  </div>
                  <div className="text-xs font-semibold text-slate-700">
                    {layer.kmDone.toFixed(3)} / {layer.totalKm} km ({layer.percentComplete}%)
                  </div>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.min(100, layer.percentComplete)}%`,
                      backgroundColor: layer.colorHex,
                    }}
                  />
                </div>
                <div className="flex gap-3 text-[11px] text-slate-500">
                  <span>Open RFIs: {layer.openCount}</span>
                  <span>Rejected: {layer.rejectedCount}</span>
                  {layer.atRiskCount > 0 && (
                    <span className="font-semibold text-red-600">At Risk: {layer.atRiskCount}</span>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Planned vs Actual Cumulative km</CardTitle>
              <CardDescription>Monthly trajectory comparison for selected layer</CardDescription>
            </div>
            <Select
              value={selectedLayerCode}
              onChange={(e) => setSelectedLayerCode(e.target.value)}
              className="w-36"
            >
              {summary.layers.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </Select>
          </CardHeader>
          <CardContent className="h-72">
            {planData?.timeSeries?.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={planData.timeSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="month" fontSize={12} />
                  <YAxis fontSize={12} unit=" km" />
                  <Tooltip />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey={`${selectedLayerCode}_planned`}
                    name="Planned Cum. km"
                    stroke="#64748b"
                    strokeDasharray="5 5"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey={`${selectedLayerCode}_actual`}
                    name="Actual Approved km"
                    stroke="#2563eb"
                    strokeWidth={2.5}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-slate-500">
                No monthly plan uploaded for this package yet.
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Planned vs Actual Schedule Status Table */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <TrendingDown className="h-4 w-4 text-slate-600" />
              Schedule Performance & Days Behind by Layer
            </CardTitle>
            <CardDescription>
              Compares actual approved km against interpolated monthly baseline to date.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Layer</TableHead>
                <TableHead>Planned to Date (km)</TableHead>
                <TableHead>Actual Approved (km)</TableHead>
                <TableHead>Variance (km)</TableHead>
                <TableHead>Schedule Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {planData?.layerStatus?.map((row) => (
                <TableRow key={row.layerId}>
                  <TableCell className="font-medium">{row.name}</TableCell>
                  <TableCell>{row.plannedToDateKm.toFixed(3)}</TableCell>
                  <TableCell className="font-semibold">{row.actualKm.toFixed(3)}</TableCell>
                  <TableCell
                    className={
                      row.varianceKm >= 0 ? 'font-medium text-emerald-700' : 'font-medium text-red-600'
                    }
                  >
                    {row.varianceKm >= 0 ? `+${row.varianceKm.toFixed(3)}` : row.varianceKm.toFixed(3)}
                  </TableCell>
                  <TableCell>
                    {row.daysBehind > 0 ? (
                      <Badge variant="destructive">{row.daysBehind} days behind</Badge>
                    ) : (
                      <Badge variant="success">On / Ahead of Schedule</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
