import React from 'react';
import { Badge } from '@/components/ui/badge';

const STATUS_META = {
  NOT_STARTED: { label: 'Not Started', variant: 'outline' },
  IN_PROGRESS: { label: 'In Progress', variant: 'info' },
  ON_HOLD: { label: 'On Hold', variant: 'warning' },
  COMPLETED: { label: 'Completed', variant: 'success' },
};

export function PackageStatusBadge({ status, statusLabel }) {
  const meta = STATUS_META[status] || { label: statusLabel || status || 'Unknown', variant: 'outline' };
  return <Badge variant={meta.variant}>{statusLabel || meta.label}</Badge>;
}
