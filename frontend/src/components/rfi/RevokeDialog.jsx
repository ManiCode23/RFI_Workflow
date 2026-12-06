import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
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

export function RevokeDialog({ open, onOpenChange, rfi, onConfirm, submitting, error }) {
  const [reason, setReason] = useState('Core/Cube lab test failed below specified MORTH strength.');
  const [partialOnly, setPartialOnly] = useState(false);
  const [startChainage, setStartChainage] = useState(
    rfi ? formatChainage(rfi.startChainageM) : ''
  );
  const [endChainage, setEndChainage] = useState(rfi ? formatChainage(rfi.endChainageM) : '');

  const handleSubmit = (e) => {
    e.preventDefault();
    onConfirm({
      reason,
      ...(partialOnly ? { startChainage, endChainage } : {}),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-red-700">
            <AlertTriangle className="h-5 w-5" /> Revoke Approved Stretch
          </DialogTitle>
          <DialogDescription>
            Revoking an approval immediately reduces layer km done and flags all overlapping upper-layer RFIs as <strong>At Risk</strong>.
          </DialogDescription>
        </DialogHeader>

        {error && <Alert variant="destructive">{error}</Alert>}

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={partialOnly}
              onChange={(e) => setPartialOnly(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            Revoke only a specific sub-stretch of this RFI
          </label>

          {partialOnly && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Start</label>
                <Input value={startChainage} onChange={(e) => setStartChainage(e.target.value)} required />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">End</label>
                <Input value={endChainage} onChange={(e) => setEndChainage(e.target.value)} required />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Lab Test Failure / Revocation Reason
            </label>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} required />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={submitting}>
              {submitting ? 'Revoking...' : 'Confirm Revocation'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
