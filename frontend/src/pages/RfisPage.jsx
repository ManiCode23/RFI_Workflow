import React, { useEffect, useState, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { api, extractApiError } from '@/lib/api';
import { useAppAuth } from '@/context/AuthContext';
import { formatLengthKm, formatRfiRange } from '@/lib/chainage';
import { StatusBadge } from '@/components/rfi/StatusBadge';
import { RaiseRfiDialog } from '@/components/rfi/RaiseRfiDialog';
import { NoAssignedPackagesCard } from '@/components/packages/NoAssignedPackagesCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import { Alert } from '@/components/ui/alert';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export function RfisPage({ packages, layers, selectedPackageId }) {
  const { user } = useAppAuth();
  const [searchParams] = useSearchParams();

  const [rfis, setRfis] = useState([]);
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || '');
  const [layerFilter, setLayerFilter] = useState('');
  const [atRiskOnly, setAtRiskOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [raiseOpen, setRaiseOpen] = useState(false);

  const loadRfis = useCallback(async () => {
    if (!selectedPackageId) {
      setRfis([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = {};
      if (selectedPackageId) params.packageId = selectedPackageId;
      if (statusFilter) params.status = statusFilter;
      if (layerFilter) params.layerId = layerFilter;
      if (atRiskOnly) params.atRisk = 'true';
      if (search.trim()) params.search = search.trim();

      const res = await api.get('/rfis', { params });
      setRfis(res.data.rfis || []);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [selectedPackageId, statusFilter, layerFilter, atRiskOnly, search]);

  useEffect(() => {
    loadRfis();
  }, [loadRfis]);

  if (!selectedPackageId || packages.length === 0) {
    return <NoAssignedPackagesCard />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">RFI Register</h1>
          <p className="text-sm text-slate-500">
            Track Requests for Inspection across layers, chainage stretches, and revisions.
          </p>
        </div>

        {user?.role === 'CONTRACTOR' && (
          <Button onClick={() => setRaiseOpen(true)}>
            <Plus className="h-4 w-4" /> Raise RFI
          </Button>
        )}
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search RFI number or notes..."
              className="pl-8"
            />
          </div>

          <Select value={layerFilter} onChange={(e) => setLayerFilter(e.target.value)}>
            <option value="">All Layers</option>
            {layers.map((l) => (
              <option key={l.id} value={l.id}>
                {l.sequenceOrder}. {l.name}
              </option>
            ))}
          </Select>

          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="SUBMITTED">Submitted</option>
            <option value="SCHEDULED">Scheduled</option>
            <option value="INSPECTED">Inspected</option>
            <option value="APPROVED">Approved</option>
            <option value="PARTLY_APPROVED">Partly Approved</option>
            <option value="REJECTED">Rejected</option>
          </Select>

          <label className="flex items-center gap-2 rounded-md border bg-white px-3 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={atRiskOnly}
              onChange={(e) => setAtRiskOnly(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            Show At-Risk Only
          </label>
        </CardContent>
      </Card>

      {error && <Alert variant="destructive">{error}</Alert>}

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading RFIs...</div>
          ) : rfis.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No RFIs match the selected filters.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>RFI Number</TableHead>
                  <TableHead>Layer</TableHead>
                  <TableHead>Chainage Range</TableHead>
                  <TableHead>Length</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Raised By</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rfis.map((rfi) => (
                  <TableRow key={rfi.id}>
                    <TableCell className="font-semibold text-slate-900">
                      <Link to={`/rfis/${rfi.id}`} className="text-blue-600 hover:underline">
                        {rfi.rfiNumber}
                      </Link>
                    </TableCell>
                    <TableCell>{rfi.layer?.name}</TableCell>
                    <TableCell className="font-mono text-xs">{formatRfiRange(rfi)}</TableCell>
                    <TableCell className="text-xs text-slate-600">
                      {formatLengthKm(rfi.physStartM, rfi.physEndM)}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={rfi.status} atRisk={rfi.atRisk} />
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">{rfi.createdBy?.name}</TableCell>
                    <TableCell className="text-right">
                      <Link to={`/rfis/${rfi.id}`}>
                        <Button variant="outline" size="sm">
                          Open
                        </Button>
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <RaiseRfiDialog
        open={raiseOpen}
        onOpenChange={setRaiseOpen}
        packages={packages}
        layers={layers}
        defaultPackageId={selectedPackageId}
        onSuccess={loadRfis}
      />
    </div>
  );
}
