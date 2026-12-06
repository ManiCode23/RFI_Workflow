import React from 'react';
import { cn } from '@/lib/utils';

export function Alert({ className, variant = 'default', ...props }) {
  const styles = {
    default: 'bg-slate-50 border-slate-200 text-slate-800',
    destructive: 'bg-red-50 border-red-200 text-red-900',
    warning: 'bg-amber-50 border-amber-200 text-amber-900',
    success: 'bg-emerald-50 border-emerald-200 text-emerald-900',
  };
  return (
    <div
      role="alert"
      className={cn('relative w-full rounded-lg border px-4 py-3 text-sm', styles[variant], className)}
      {...props}
    />
  );
}
