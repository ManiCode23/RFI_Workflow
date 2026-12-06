import React, { useEffect, useState, useCallback } from 'react';
import { Upload } from 'lucide-react';
import { api, extractApiError } from '@/lib/api';
import { useAppAuth } from '@/context/AuthContext';
import { NoAssignedPackagesCard } from '@/components/packages/NoAssignedPackagesCard';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Alert } from '@/components/ui/alert';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const SAMPLE_CSV = `layerCode,month,plannedKm
GSB,2026-07,1.5
GSB,2026-08,2.0
WMM,2026-08,1.0
WMM,2026-09,2.0`;

export function PlansPage({ selectedPackageId }) {
  const { user } = useAppAuth();
  const [planData, setPlanData] = useState(null);
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  const loadPlans = useCallback(async () => {
    if (!selectedPackageId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/plans', { params: { packageId: selectedPackageId } });
      setPlanData(res.data);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [selectedPackageId]);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  const handleImport = async (e) => {
    e.preventDefault();
    setImporting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const lines = csvText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const entries = [];
      for (let i = 0; i < lines.length; i += 1) {
        const cols = lines[i].split(',').map((c) => c.trim());
        if (i === 0 && cols[0].toLowerCase() === 'layercode') continue;
        if (cols.length < 3) throw new Error(`Invalid CSV line ${i + 1}: "${lines[i]}"`);
        entries.push({
          layerCode: cols[0],
          month: cols[1],
          plannedKm: Number(cols[2]),
        });
      }
      const res = await api.post('/plans/import', {
        packageId: selectedPackageId,
        entries,
      });
      setSuccessMsg(`Imported ${res.data.importedCount} monthly plan rows successfully.`);
      await loadPlans();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setImporting(false);
    }
  };

  const canImport = user?.role === 'PROJECT_MANAGER';

  if (!selectedPackageId) {
    return <NoAssignedPackagesCard />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Monthly Plan vs Actual
        </h1>
        <p className="text-sm text-slate-500">
          Project Managers load monthly layer targets; actuals come strictly from approved RFIs.
        </p>
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}
      {successMsg && <Alert variant="success">{successMsg}</Alert>}

      {canImport && (
        <Card>
          <CardHeader>
            <CardTitle>Upload / Import Monthly Plan (CSV)</CardTitle>
            <CardDescription>
              Format: <code>layerCode,month (YYYY-MM),plannedKm</code>. Existing month/layer entries are updated and cumulative totals recalculated.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleImport} className="space-y-3">
              <Textarea
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                rows={6}
                className="font-mono text-xs"
              />
              <Button type="submit" disabled={importing}>
                <Upload className="h-4 w-4" />
                {importing ? 'Updating Plan...' : 'Update Monthly Plan'}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Layer Schedule Variance Summary</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="p-6 text-sm text-slate-500">Loading plans...</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Layer</TableHead>
                  <TableHead>Planned to Date (km)</TableHead>
                  <TableHead>Actual Done (km)</TableHead>
                  <TableHead>Variance (km)</TableHead>
                  <TableHead>Days Behind</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {planData?.layerStatus?.map((row) => (
                  <TableRow key={row.layerId}>
                    <TableCell className="font-medium">{row.name}</TableCell>
                    <TableCell>{row.plannedToDateKm.toFixed(3)}</TableCell>
                    <TableCell className="font-semibold">{row.actualKm.toFixed(3)}</TableCell>
                    <TableCell className={row.varianceKm >= 0 ? 'text-emerald-700' : 'text-red-600'}>
                      {row.varianceKm >= 0 ? `+${row.varianceKm.toFixed(3)}` : row.varianceKm.toFixed(3)}
                    </TableCell>
                    <TableCell>
                      {row.daysBehind > 0 ? (
                        <Badge variant="destructive">{row.daysBehind} days behind</Badge>
                      ) : (
                        <Badge variant="success">On Track</Badge>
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
