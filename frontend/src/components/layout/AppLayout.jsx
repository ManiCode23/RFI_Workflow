import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ClipboardList,
  Construction,
  FileSpreadsheet,
  Home,
  LayoutDashboard,
  Layers,
  LogOut,
  Menu,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { useAppAuth } from '@/context/AuthContext';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';

const ROLE_LABELS = {
  CONTRACTOR: { label: 'Contractor', variant: 'info' },
  ENGINEER: { label: 'Engineer', variant: 'purple' },
  PROJECT_MANAGER: { label: 'Project Manager', variant: 'success' },
  ADMIN: { label: 'Admin', variant: 'warning' },
};

export function AppLayout({ packages, selectedPackageId, onSelectPackage }) {
  const { user, logout } = useAppAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();

  const navItems = [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/strip-view', label: 'Road Strip View', icon: Layers },
    { to: '/rfis', label: 'RFI Register', icon: ClipboardList },
    { to: '/plans', label: 'Monthly Plan', icon: FileSpreadsheet },
    { to: '/alerts', label: 'Stuck & SLA Alerts', icon: AlertTriangle },
  ];

  if (user?.role === 'PROJECT_MANAGER') {
    navItems.push({ to: '/team', label: 'Package Team', icon: Users });
  }

  if (user?.role === 'ADMIN') {
    navItems.push({ to: '/admin', label: 'Admin Console', icon: Settings });
  }

  const roleMeta = ROLE_LABELS[user?.role] || { label: user?.role || 'User', variant: 'outline' };

  const SidebarContent = () => (
    <div className="flex h-full flex-col bg-slate-950 text-slate-100">
      <Link
        to="/"
        onClick={() => setMobileOpen(false)}
        className="flex items-center gap-2.5 border-b border-slate-800 px-5 py-4 transition-colors hover:bg-slate-900"
      >
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white">
          <Construction className="h-5 w-5" />
        </div>
        <div>
          <div className="text-sm font-bold tracking-tight">RoadTrack RFI</div>
          <div className="text-[11px] text-slate-400">← Back to Home</div>
        </div>
      </Link>

      <div className="border-b border-slate-800 px-4 py-3">
        <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Active Package
        </label>
        <Select
          value={selectedPackageId || ''}
          onChange={(e) => onSelectPackage(e.target.value)}
          disabled={packages.length === 0}
          className="border-slate-700 bg-slate-900 text-slate-100 focus-visible:ring-blue-500"
        >
          {packages.length === 0 ? (
            <option value="">No assigned packages</option>
          ) : (
            packages.map((pkg) => (
              <option key={pkg.id} value={pkg.id}>
                {pkg.code} — {pkg.name}
              </option>
            ))
          )}
        </Select>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-4">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                )
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              {item.label}
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-slate-800 p-4 space-y-3">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-white">{user?.name || 'Loading...'}</div>
          <div className="truncate text-xs text-slate-400">{user?.email}</div>
        </div>
        <div className="flex items-center justify-between">
          <Badge variant={roleMeta.variant}>{roleMeta.label}</Badge>
        </div>

        <Button
          variant="ghost"
          size="sm"
          className="h-8 w-full justify-start gap-2 text-xs text-slate-300 hover:bg-slate-900 hover:text-white"
          onClick={() => {
            logout();
            navigate('/');
          }}
        >
          <LogOut className="h-3.5 w-3.5" /> Sign Out
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 lg:block">
        <div className="sticky top-0 h-screen">
          <SidebarContent />
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 w-64">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3 rounded-md p-1 text-slate-400 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
            <SidebarContent />
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-white/95 px-4 backdrop-blur lg:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="text-sm font-medium text-slate-600">
              {packages.find((p) => p.id === selectedPackageId)?.name || 'Select a package'}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link to="/">
              <Button variant="ghost" size="sm" className="gap-1.5 text-xs text-slate-600">
                <Home className="h-3.5 w-3.5" /> Home
              </Button>
            </Link>
            <Badge variant={roleMeta.variant}>{roleMeta.label} View</Badge>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
