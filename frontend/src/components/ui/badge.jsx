import React from 'react';
import { cva } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground',
        secondary: 'border-transparent bg-secondary text-secondary-foreground',
        destructive: 'border-transparent bg-red-100 text-red-800 border-red-200',
        success: 'border-transparent bg-emerald-100 text-emerald-800 border-emerald-200',
        warning: 'border-transparent bg-amber-100 text-amber-800 border-amber-200',
        info: 'border-transparent bg-sky-100 text-sky-800 border-sky-200',
        purple: 'border-transparent bg-indigo-100 text-indigo-800 border-indigo-200',
        outline: 'text-foreground border-slate-300',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export function Badge({ className, variant, ...props }) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
