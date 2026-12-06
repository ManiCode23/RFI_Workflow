import React, { useEffect, useState, useCallback } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { Construction } from 'lucide-react';
import { api } from '@/lib/api';
import { AuthStateProvider, getRoleDestination, useAppAuth } from '@/context/AuthContext';
import { AppLayout } from '@/components/layout/AppLayout';
import { AuthFormCard } from '@/components/auth/LoginDialog';
import { HomePage } from '@/pages/HomePage';
import { DashboardPage } from '@/pages/DashboardPage';
import { StripViewPage } from '@/pages/StripViewPage';
import { RfisPage } from '@/pages/RfisPage';
import { RfiDetailPage } from '@/pages/RfiDetailPage';
import { PlansPage } from '@/pages/PlansPage';
import { StuckAlertsPage } from '@/pages/StuckAlertsPage';
import { AdminPage } from '@/pages/AdminPage';
import { TeamPage } from '@/pages/TeamPage';
import { PackageDetailPage } from '@/pages/PackageDetailPage';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

function LoginPage() {
  const navigate = useNavigate();
  const { user, isAuthenticated, loading } = useAppAuth();

  if (!loading && isAuthenticated && user) {
    return <Navigate to={getRoleDestination(user.role).path} replace />;
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-100 p-4">
      <Card className="w-full max-w-md shadow-lg">
        <CardHeader className="text-center">
          <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-blue-600 text-white">
            <Construction className="h-6 w-6" />
          </div>
          <CardTitle className="text-xl">RoadTrack RFI</CardTitle>
          <CardDescription>
            Access for Contractors, Engineers, PMs, and Admins.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <AuthFormCard onLoggedIn={(path) => navigate(path, { replace: true })} />
          <div className="text-center">
            <Link to="/" className="text-xs font-medium text-slate-500 hover:text-slate-900 hover:underline">
              ← Return to Home Page
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function ProtectedWorkspace({
  packages,
  selectedPackageId,
  onSelectPackage,
}) {
  const { user, isAuthenticated, loading } = useAppAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
        Verifying session...
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <AppLayout
      packages={packages}
      selectedPackageId={selectedPackageId}
      onSelectPackage={onSelectPackage}
    />
  );
}

function AppRoutes() {
  const { user } = useAppAuth();
  const [packages, setPackages] = useState([]);
  const [layers, setLayers] = useState([]);
  const [selectedPackageId, setSelectedPackageId] = useState('');

  const loadGlobals = useCallback(async () => {
    if (!user) {
      setPackages([]);
      setLayers([]);
      setSelectedPackageId('');
      return;
    }
    try {
      const [pkgRes, layerRes] = await Promise.all([api.get('/packages'), api.get('/layers')]);
      const pkgs = pkgRes.data.packages || [];
      setPackages(pkgs);
      setLayers(layerRes.data.layers || []);
      setSelectedPackageId((prev) => {
        if (pkgs.length === 0) return '';
        if (prev && pkgs.some((p) => p.id === prev)) return prev;
        return pkgs[0].id;
      });
    } catch {
      // Handled per-page
    }
  }, [user]);

  useEffect(() => {
    loadGlobals();
  }, [loadGlobals]);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/login" element={<LoginPage />} />

        <Route
          element={
            <ProtectedWorkspace
              packages={packages}
              selectedPackageId={selectedPackageId}
              onSelectPackage={setSelectedPackageId}
            />
          }
        >
          <Route path="dashboard" element={<DashboardPage selectedPackageId={selectedPackageId} />} />
          <Route path="strip-view" element={<StripViewPage selectedPackageId={selectedPackageId} />} />
          <Route
            path="rfis"
            element={
              <RfisPage
                packages={packages}
                layers={layers}
                selectedPackageId={selectedPackageId}
              />
            }
          />
          <Route path="rfis/:id" element={<RfiDetailPage />} />
          <Route path="plans" element={<PlansPage selectedPackageId={selectedPackageId} />} />
          <Route path="alerts" element={<StuckAlertsPage selectedPackageId={selectedPackageId} />} />
          <Route
            path="team"
            element={
              user?.role === 'PROJECT_MANAGER' || user?.role === 'ADMIN' ? (
                <TeamPage packages={packages} selectedPackageId={selectedPackageId} />
              ) : (
                <Navigate to="/dashboard" replace />
              )
            }
          />
          <Route
            path="packages/:id"
            element={<PackageDetailPage onRefreshGlobals={loadGlobals} />}
          />
          <Route
            path="admin"
            element={
              user?.role === 'ADMIN' ? (
                <AdminPage onRefreshGlobals={loadGlobals} />
              ) : (
                <Navigate to="/dashboard" replace />
              )
            }
          />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default function App() {
  return (
    <AuthStateProvider>
      <AppRoutes />
    </AuthStateProvider>
  );
}
