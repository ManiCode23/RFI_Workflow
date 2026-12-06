import React, { useState } from 'react';
import { CheckCircle2, Lock, LogIn, UserPlus } from 'lucide-react';
import { extractApiError } from '@/lib/api';
import { getRoleDestination, useAppAuth } from '@/context/AuthContext';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert } from '@/components/ui/alert';

const DEMO_ACCOUNTS = [
  { label: 'Contractor', email: 'contractor@rfi.local' },
  { label: 'Engineer 1', email: 'engineer1@rfi.local' },
  { label: 'Engineer 2', email: 'engineer2@rfi.local' },
  { label: 'Project Mgr', email: 'pm@rfi.local' },
  { label: 'Admin', email: 'admin@rfi.local' },
];

export function AuthFormCard({ onLoggedIn }) {
  const { login, register } = useAppAuth();
  const [tab, setTab] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [pendingNotice, setPendingNotice] = useState(null);

  const handleLogin = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setPendingNotice(null);
    try {
      const u = await login(email, password);
      onLoggedIn?.(getRoleDestination(u.role).path);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setPendingNotice(null);
    try {
      const result = await register({ name, email, password });
      if (result?.pendingApproval) {
        setPendingNotice(
          result.message ||
          'Registration submitted with PENDING_APPROVAL status. An Administrator must approve your account before you can sign in.'
        );
        setName('');
        setPassword('');
        setTab('login');
      } else if (result?.user) {
        onLoggedIn?.(getRoleDestination(result.user.role).path);
      }
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const fillDemo = (demoEmail) => {
    setEmail(demoEmail);
    setPassword('Password@123');
    setError(null);
    setPendingNotice(null);
  };

  return (
    <div className="space-y-4">
      {error && <Alert variant="destructive">{error}</Alert>}
      {pendingNotice && (
        <Alert variant="success" className="flex items-start gap-2">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-semibold">Registration Pending Admin Approval</div>
            <div className="mt-0.5 text-xs">{pendingNotice}</div>
          </div>
        </Alert>
      )}

      <Tabs
        value={tab}
        onValueChange={(v) => {
          setTab(v);
          setError(null);
        }}
      >
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="login">Sign In</TabsTrigger>
          <TabsTrigger value="register">Register Contractor</TabsTrigger>
        </TabsList>

        <TabsContent value="login" className="space-y-4 pt-2">
          <form onSubmit={handleLogin} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Email</label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Password</label>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                required
              />
            </div>
            <Button type="submit" className="w-full" disabled={submitting}>
              <LogIn className="h-4 w-4" />
              {submitting ? 'Signing in...' : 'Sign In'}
            </Button>
          </form>

          {import.meta.env.DEV && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <Lock className="h-3 w-3" /> Seeded Demo Accounts (Password@123)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    onClick={() => fillDemo(acc.email)}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-blue-500 hover:text-blue-600"
                  >
                    {acc.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="register" className="space-y-4 pt-2">
          <form onSubmit={handleRegister} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Full Name</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ravi Kumar"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Email</label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="contractor@company.com"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Password (min 6 chars)
              </label>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create a password"
                minLength={6}
                required
              />
            </div>
            <p className="text-[11px] text-slate-500">
              Self-registration creates a Contractor account in <strong>PENDING_APPROVAL</strong> status. An Administrator must approve your registration before you can log in.
            </p>
            <Button type="submit" className="w-full" disabled={submitting}>
              <UserPlus className="h-4 w-4" />
              {submitting ? 'Submitting Registration...' : 'Submit Contractor Registration'}
            </Button>
          </form>
        </TabsContent>
      </Tabs>
    </div>
  );
}

export function LoginDialog({ open, onOpenChange, onLoggedIn }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Sign In to RoadTrack RFI</DialogTitle>
          <DialogDescription>
            Authenticate with your project email and password to access your role workspace.
          </DialogDescription>
        </DialogHeader>
        <AuthFormCard
          onLoggedIn={(path) => {
            onOpenChange(false);
            onLoggedIn?.(path);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
