import React from 'react';
import { FolderLock } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';

export function NoAssignedPackagesCard({ title = 'No Packages Assigned' }) {
  return (
    <Card className="mx-auto mt-8 max-w-xl">
      <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">
          <FolderLock className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
        <p className="max-w-md text-sm text-slate-500">
          You currently do not have active access to any road packages. Ask your Project Manager or Administrator to assign your registered email to a package.
        </p>
      </CardContent>
    </Card>
  );
}
