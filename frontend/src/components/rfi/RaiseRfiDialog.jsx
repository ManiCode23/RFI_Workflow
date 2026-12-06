import React, { useState, useEffect } from 'react';
import { AlertCircle } from 'lucide-react';
import { api, extractApiError } from '@/lib/api';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Alert } from '@/components/ui/alert';

export function RaiseRfiDialog({ open, onOpenChange, packages, layers, defaultPackageId, onSuccess }) {
  const [packageId, setPackageId] = useState(defaultPackageId || '');
  const [layerId, setLayerId] = useState('');
  const [startChainage, setStartChainage] = useState('10+000');
  const [endChainage, setEndChainage] = useState('10+500');
  const [startZone, setStartZone] = useState('');
  const [endZone, setEndZone] = useState('');
  const [workDescription, setWorkDescription] = useState('');
  const [submitNow, setSubmitNow] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (defaultPackageId) setPackageId(defaultPackageId);
    if (!layerId && layers.length > 0) setLayerId(layers[0].id);
  }, [defaultPackageId, layers, layerId]);

  const selectedPkg = packages.find((p) => p.id === packageId);
  const hasRealignment = (selectedPkg?.chainageEquations?.length || 0) > 0;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        packageId,
        layerId,
        startChainage: startChainage.trim(),
        endChainage: endChainage.trim(),
        workDescription: workDescription.trim() || null,
        submitNow,
      };
      if (hasRealignment && startZone !== '') payload.startZone = Number(startZone);
      if (hasRealignment && endZone !== '') payload.endZone = Number(endZone);

      await api.post('/rfis', payload);
      onOpenChange(false);
      onSuccess?.();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Raise New RFI</DialogTitle>
          <DialogDescription>
            Server enforces lower-layer approvals, curing periods, non-overlap, and minimum stretch length.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <Alert variant="destructive" className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <div className="font-semibold">RFI Rejected by Validation Rules</div>
              <div className="mt-0.5">{error}</div>
            </div>
          </Alert>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Package</label>
              <Select value={packageId} onChange={(e) => setPackageId(e.target.value)} required>
                {packages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Layer</label>
              <Select value={layerId} onChange={(e) => setLayerId(e.target.value)} required>
                {layers.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.sequenceOrder}. {l.name}
                    {l.curingHours > 0 ? ` (${l.curingHours}h curing)` : ''}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Start Chainage (e.g. 10+000)
              </label>
              <Input
                value={startChainage}
                onChange={(e) => setStartChainage(e.target.value)}
                placeholder="10+000"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                End Chainage (e.g. 10+500)
              </label>
              <Input
                value={endChainage}
                onChange={(e) => setEndChainage(e.target.value)}
                placeholder="10+500"
                required
              />
            </div>
          </div>

          {hasRealignment && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2">
              <div className="text-xs font-semibold text-amber-900">
                Realignment Package Detected — Optional Zone Disambiguation
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[11px] text-amber-800">Start Zone</label>
                  <Select value={startZone} onChange={(e) => setStartZone(e.target.value)}>
                    <option value="">Auto-detect</option>
                    <option value="0">Zone 1 (Pre-Equation)</option>
                    <option value="1">Zone 2 (Post-Equation)</option>
                  </Select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-amber-800">End Zone</label>
                  <Select value={endZone} onChange={(e) => setEndZone(e.target.value)}>
                    <option value="">Auto-detect</option>
                    <option value="0">Zone 1 (Pre-Equation)</option>
                    <option value="1">Zone 2 (Post-Equation)</option>
                  </Select>
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Work Description</label>
            <Textarea
              value={workDescription}
              onChange={(e) => setWorkDescription(e.target.value)}
              placeholder="Compaction check, thickness & moisture test..."
            />
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={submitNow}
              onChange={(e) => setSubmitNow(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            Submit immediately for inspection (uncheck to save as Draft)
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Validating & Saving...' : submitNow ? 'Raise & Submit RFI' : 'Save Draft'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
