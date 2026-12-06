import React, { useState, useEffect } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { formatChainage } from '@/lib/chainage';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Alert } from '@/components/ui/alert';

export function PartialApproveDialog({ open, onOpenChange, rfi, onConfirm, submitting, error }) {
  const [ranges, setRanges] = useState([]);
  const [rejectionReason, setRejectionReason] = useState(
    'Remaining stretch failed compaction/surface tolerance; requires rectification.'
  );
  const [remarks, setRemarks] = useState('');

  useEffect(() => {
    if (rfi) {
      const mid = Math.floor((rfi.startChainageM + rfi.endChainageM) / 2 / 100) * 100;
      const defaultEnd = mid > rfi.startChainageM ? mid : rfi.endChainageM - 100;
      setRanges([
        {
          startChainage: formatChainage(rfi.startChainageM),
          endChainage: formatChainage(Math.max(rfi.startChainageM + 100, defaultEnd)),
          startZone: rfi.startZone ?? 0,
          endZone: rfi.startZone ?? 0,
        },
      ]);
    }
  }, [rfi, open]);

  const addRange = () => {
    setRanges((prev) => [
      ...prev,
      {
        startChainage: formatChainage(rfi.startChainageM),
        endChainage: formatChainage(rfi.endChainageM),
        startZone: rfi.startZone ?? 0,
        endZone: rfi.endZone ?? 0,
      },
    ]);
  };

  const updateRange = (idx, field, val) => {
    setRanges((prev) => prev.map((r, i) => (i === idx ? { ...r, [field]: val } : r)));
  };

  const removeRange = (idx) => {
    setRanges((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    onConfirm({
      approvedRanges: ranges,
      rejectionReason,
      remarks,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Partial Approval & RFI Split</DialogTitle>
          <DialogDescription>
            Specify the approved chainage stretch(es) inside{' '}
            <strong>
              {rfi ? `${formatChainage(rfi.startChainageM)} to ${formatChainage(rfi.endChainageM)}` : ''}
            </strong>
            . Unapproved stretches automatically spawn a new revision (`R1`) for the contractor.
          </DialogDescription>
        </DialogHeader>

        {error && <Alert variant="destructive">{error}</Alert>}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Approved Stretch(es)
              </label>
              <Button type="button" size="sm" variant="outline" onClick={addRange}>
                <Plus className="h-3.5 w-3.5" /> Add Stretch
              </Button>
            </div>
            {ranges.map((rng, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <Input
                  value={rng.startChainage}
                  onChange={(e) => updateRange(idx, 'startChainage', e.target.value)}
                  placeholder="10+000"
                  required
                />
                <span className="text-xs text-slate-500">to</span>
                <Input
                  value={rng.endChainage}
                  onChange={(e) => updateRange(idx, 'endChainage', e.target.value)}
                  placeholder="10+300"
                  required
                />
                {ranges.length > 1 && (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    onClick={() => removeRange(idx)}
                  >
                    <Trash2 className="h-4 w-4 text-red-500" />
                  </Button>
                )}
              </div>
            ))}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Rejection Reason (for unapproved remainder)
            </label>
            <Textarea
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              required
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Engineer Remarks</label>
            <Input
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Optional remarks"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Splitting & Approving...' : 'Confirm Partial Approval'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
