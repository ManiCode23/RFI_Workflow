import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

const STATUS_MAP = {
  DRAFT: { label: 'Draft', variant: 'outline' },
  SUBMITTED: { label: 'Submitted', variant: 'info' },
  SCHEDULED: { label: 'Scheduled', variant: 'purple' },
  INSPECTED: { label: 'Inspected', variant: 'warning' },
  APPROVED: { label: 'Approved', variant: 'success' },
  REJECTED: { label: 'Rejected', variant: 'destructive' },
  PARTLY_APPROVED: { label: 'Partly Approved', variant: 'warning' },
};

export function StatusBadge({ status, atRisk = false }) {
  const meta = STATUS_MAP[status] || { label: status, variant: 'outline' };
  return (
    <span className="inline-flex items-center gap-1.5">
      <Badge variant={meta.variant}>{meta.label}</Badge>
      {atRisk && (
        <Badge variant="destructive" className="gap-1">
          <AlertTriangle className="h-3 w-3" /> At Risk
        </Badge>
      )}
    </span>
  );
}
