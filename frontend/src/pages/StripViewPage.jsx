import React, { useEffect, useState, useCallback } from 'react';
import { Calendar } from 'lucide-react';
import { api, extractApiError } from '@/lib/api';
import { RoadStripView } from '@/components/strip/RoadStripView';
import { NoAssignedPackagesCard } from '@/components/packages/NoAssignedPackagesCard';
import { Input } from '@/components/ui/input';
import { Alert } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function StripViewPage({ selectedPackageId }) {
  const [stripData, setStripData] = useState(null);
  const [asOf, setAsOf] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadStrip = useCallback(async () => {
    if (!selectedPackageId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/progress/strip', {
        params: { packageId: selectedPackageId, ...(asOf ? { asOf } : {}) },
      });
      setStripData(res.data);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [selectedPackageId, asOf]);

  useEffect(() => {
    loadStrip();
  }, [loadStrip]);

  if (!selectedPackageId) {
    return <NoAssignedPackagesCard />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Interactive Road Strip View
          </h1>
          <p className="text-sm text-slate-500">
            Chainage runs horizontally; road layers stack vertically. Click any stretch to view its RFIs.
          </p>
        </div>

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
              Reset
            </button>
          )}
        </div>
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}

      {loading ? (
        <div className="h-96 animate-pulse rounded-xl bg-slate-200" />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>
              {stripData?.packageCode} — {stripData?.packageName}
            </CardTitle>
            <CardDescription>
              Physical corridor length: {((stripData?.totalPhysicalLengthM || 0) / 1000).toFixed(3)} km
              {stripData?.realignmentMarkers?.length > 0 &&
                ` • Includes ${stripData.realignmentMarkers.length} chainage equation(s)`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <RoadStripView stripData={stripData} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
