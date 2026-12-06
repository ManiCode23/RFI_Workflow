import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Construction,
  FileDown,
  GitBranch,
  HardHat,
  Layers,
  Lock,
  LogIn,
  LogOut,
  Route,
  Scissors,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { getRoleDestination, useAppAuth } from '@/context/AuthContext';
import { LoginDialog } from '@/components/auth/LoginDialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const WORKFLOW_STAGES = [
  {
    key: 'DRAFT',
    title: '1. Draft',
    owner: 'Contractor',
    summary: 'Contractor creates RFI for package, layer & chainage range (e.g. 10+000 to 10+500).',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
  },
  {
    key: 'SUBMITTED',
    title: '2. Submitted',
    owner: 'Contractor',
    summary: 'Server checks lower-layer approval, curing hours, overlap & 100 m min length.',
    badgeClass: 'bg-sky-100 text-sky-800 border-sky-200',
  },
  {
    key: 'SCHEDULED',
    title: '3. Scheduled',
    owner: 'Engineer',
    summary: 'Site engineer schedules inspection date & locks concurrent edits.',
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  },
  {
    key: 'INSPECTED',
    title: '4. Inspected',
    owner: 'Engineer',
    summary: 'Field measurements, compaction & thickness notes logged on site.',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  {
    key: 'DECISION',
    title: '5. Approved / Split / Rejected',
    owner: 'Engineer',
    summary: 'Approved segments drive km done; rejected stretches spawn revision R1.',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
];

const ROAD_LAYERS = [
  { order: 6, code: 'BC', name: 'Bituminous Concrete (Wearing Course)', curing: 'Top surface', color: '#0f172a', pct: 18 },
  { order: 5, code: 'DBM', name: 'Dense Bituminous Macadam', curing: '72h curing before BC', color: '#4f46e5', pct: 28 },
  { order: 4, code: 'WMM', name: 'Wet Mix Macadam', curing: '24h curing before DBM', color: '#0284c7', pct: 44 },
  { order: 3, code: 'GSB', name: 'Granular Sub-Base', curing: '24h curing before WMM', color: '#ea580c', pct: 62 },
  { order: 2, code: 'SUBGRADE', name: 'Subgrade Layer', curing: 'Requires Embankment', color: '#ca8a04', pct: 78 },
  { order: 1, code: 'EMB', name: 'Embankment', curing: 'Foundation layer', color: '#78716c', pct: 92 },
];

const PREVIEW_STRIP = [
  {
    layer: 'WMM',
    segments: [
      { label: '10+000–10+300', width: '30%', status: 'APPROVED', text: '0.3 km Approved' },
      { label: '10+300–10+500', width: '20%', status: 'REJECTED', text: 'R1 Split' },
      { label: '10+500–11+000', width: '50%', status: 'NOT_STARTED', text: 'Blocked (GSB gap)' },
    ],
  },
  {
    layer: 'GSB',
    segments: [
      { label: '10+000–10+500', width: '50%', status: 'APPROVED', text: 'Approved' },
      { label: '10+500–10+700', width: '20%', status: 'NOT_STARTED', text: 'Gap 200 m' },
      { label: '10+700–11+000', width: '30%', status: 'APPROVED', text: 'Approved' },
    ],
  },
  {
    layer: 'Subgrade',
    segments: [{ label: '10+000–11+000', width: '100%', status: 'APPROVED', text: '1.0 km Approved' }],
  },
];

const ROLE_CARDS = [
  {
    role: 'CONTRACTOR',
    title: 'Contractor',
    icon: HardHat,
    accent: 'text-sky-700 bg-sky-50 border-sky-200',
    permissions: [
      'Raise Draft RFIs by package, layer & chainage',
      'Submit RFIs once lower layer & curing checks pass',
      'Rectify rejected stretches & resubmit as R1/R2 revisions',
    ],
  },
  {
    role: 'ENGINEER',
    title: 'Engineer',
    icon: UserCheck,
    accent: 'text-indigo-700 bg-indigo-50 border-indigo-200',
    permissions: [
      'Schedule & record field inspection observations',
      'Approve, reject, or partly approve & split ranges',
      'Revoke failed lab-test stretches & flag upper layers',
    ],
  },
  {
    role: 'PROJECT_MANAGER',
    title: 'Project Manager',
    icon: BarChart3,
    accent: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    permissions: [
      'Import monthly baseline planned km per layer',
      'Monitor planned vs actual cumulative charts & days behind',
      'Track >30d stuck stretches, >48h SLAs & export PDF/PNG',
    ],
  },
  {
    role: 'ADMIN',
    title: 'Administrator',
    icon: ShieldCheck,
    accent: 'text-amber-700 bg-amber-50 border-amber-200',
    permissions: [
      'Create 20 km road packages & realignment equations',
      'Configure bottom-to-top layer order, curing & min lengths',
      'Provision users, assign RBAC roles & inspect audit logs',
    ],
  },
];

export function HomePage() {
  const navigate = useNavigate();
  const { user, isAuthenticated, logout } = useAppAuth();
  const [loginOpen, setLoginOpen] = useState(false);
  const [activeStage, setActiveStage] = useState('SUBMITTED');
  const [simulatedCheck, setSimulatedCheck] = useState('blocked');

  const roleDest = getRoleDestination(user?.role);

  const renderTopRightAuth = () => {
    if (isAuthenticated && user) {
      return (
        <div className="flex items-center gap-2.5">
          <Badge variant="outline" className="hidden sm:inline-flex">
            {user.role.replace('_', ' ')}
          </Badge>
          <Link to={roleDest.path}>
            <Button size="sm" className="gap-1.5">
              {roleDest.label}
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
          <Button variant="ghost" size="sm" onClick={logout} title="Sign Out">
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      );
    }

    return (
      <Button size="sm" className="gap-1.5" onClick={() => setLoginOpen(true)}>
        <LogIn className="h-4 w-4" /> Login
      </Button>
    );
  };

  const selectedStageObj = WORKFLOW_STAGES.find((s) => s.key === activeStage) || WORKFLOW_STAGES[0];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Sticky Navbar */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm">
              <Construction className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-slate-900">RoadTrack RFI</div>
              <div className="text-[11px] text-slate-500">Layer-Wise Highway Progress</div>
            </div>
          </Link>

          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex">
            <a href="#overview" className="hover:text-slate-900">Overview</a>
            <a href="#workflow" className="hover:text-slate-900">RFI Workflow</a>
            <a href="#layers" className="hover:text-slate-900">Road Layers</a>
            <a href="#controls" className="hover:text-slate-900">Controls</a>
            <a href="#roles" className="hover:text-slate-900">Roles</a>
          </nav>

          {/* Top-Right Auth / Role Access Button */}
          <div>{renderTopRightAuth()}</div>
        </div>
      </header>

      {/* Hero Section */}
      <section id="overview" className="relative overflow-hidden border-b border-slate-200 bg-gradient-to-b from-slate-950 via-slate-900 to-slate-900 py-16 text-white sm:py-20">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
          <div className="space-y-6 lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-blue-400/30 bg-blue-500/10 px-3 py-1 text-xs font-medium text-blue-300">
              <Route className="h-3.5 w-3.5" />
              Single Source of Truth for Highway Construction Progress
            </div>

            <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl lg:text-5xl">
              Progress Calculated Strictly From{' '}
              <span className="text-blue-400">Approved RFIs</span>
            </h1>

            <p className="text-base leading-relaxed text-slate-300">
              RoadTrack RFI eliminates manual progress spreadsheet drift on multi-package highway projects.
              Every Request for Inspection is validated on the server against bottom-to-top structural layer
              prerequisites, curing windows, chainage equations, and role-gated approvals.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              {isAuthenticated && user ? (
                <>
                  <Link to={roleDest.path}>
                    <Button size="lg" className="bg-blue-600 hover:bg-blue-500">
                      Go to {roleDest.label}
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  </Link>
                  <Link to="/strip-view">
                    <Button size="lg" variant="outline" className="border-slate-700 bg-slate-800/70 text-white hover:bg-slate-800">
                      Open Strip View
                    </Button>
                  </Link>
                </>
              ) : (
                <>
                  <Button size="lg" className="bg-blue-600 hover:bg-blue-500" onClick={() => setLoginOpen(true)}>
                    <LogIn className="h-4 w-4" /> Sign In to Workspace
                  </Button>
                  <a href="#workflow">
                    <Button size="lg" variant="outline" className="border-slate-700 bg-slate-800/70 text-white hover:bg-slate-800">
                      Explore RFI Workflow
                    </Button>
                  </a>
                </>
              )}
            </div>

            <div className="grid grid-cols-3 gap-4 border-t border-slate-800 pt-6 text-left">
              <div>
                <div className="text-2xl font-bold text-white">6 Layers</div>
                <div className="text-xs text-slate-400">Embankment to BC</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-white">20 km</div>
                <div className="text-xs text-slate-400">0+000 to 20+000 packages</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-white">100% Audit</div>
                <div className="text-xs text-slate-400">Field-level change trail</div>
              </div>
            </div>
          </div>

          {/* Interactive Chainage & Strip View Preview Card */}
          <div className="lg:col-span-6">
            <div className="rounded-2xl border border-slate-700/80 bg-slate-900/90 p-5 shadow-2xl">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <div className="text-sm font-semibold text-white">
                    Live Rule & Strip View Simulator
                  </div>
                  <div className="text-xs text-slate-400">
                    Corridor 10+000 to 11+000 • PKG1
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSimulatedCheck('blocked')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                      simulatedCheck === 'blocked'
                        ? 'bg-red-500/20 text-red-300 ring-1 ring-red-500/50'
                        : 'bg-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    Test 10+000–11+000
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimulatedCheck('partial')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                      simulatedCheck === 'partial'
                        ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50'
                        : 'bg-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    Test Partial Split
                  </button>
                </div>
              </div>

              <div className="mt-4 space-y-3">
                {PREVIEW_STRIP.map((row) => (
                  <div key={row.layer} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-200">{row.layer}</span>
                      <span className="font-mono text-[11px] text-slate-400">10+000 → 11+000</span>
                    </div>
                    <div className="flex h-7 w-full overflow-hidden rounded-md border border-slate-700 bg-slate-800">
                      {row.segments.map((seg, i) => {
                        const bg =
                          seg.status === 'APPROVED'
                            ? 'bg-emerald-500 text-slate-950'
                            : seg.status === 'REJECTED'
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-slate-700 text-slate-300';
                        return (
                          <div
                            key={i}
                            style={{ width: seg.width }}
                            className={`flex items-center justify-center border-r border-slate-900/40 px-1 text-[10px] font-semibold last:border-r-0 ${bg}`}
                            title={`${seg.label}: ${seg.text}`}
                          >
                            <span className="truncate">{seg.text}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 rounded-xl border border-slate-700 bg-slate-950/80 p-3.5 text-xs">
                {simulatedCheck === 'blocked' ? (
                  <div className="flex items-start gap-2.5 text-red-300">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                    <div>
                      <div className="font-semibold text-red-200">
                        422 Validation Error — WMM 10+000 to 11+000 Refused
                      </div>
                      <div className="mt-0.5 font-mono text-[11px]">
                        &quot;GSB not approved on 10+500 to 10+700&quot;
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-2.5 text-emerald-300">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    <div>
                      <div className="font-semibold text-emerald-200">
                        Partial Approval Applied — WMM km done = 0.300 km
                      </div>
                      <div className="mt-0.5 text-slate-300">
                        10+000 to 10+300 approved; 10+300 to 10+500 split into revision{' '}
                        <span className="font-mono text-amber-300">PKG1/WMM/0014/R1</span>.
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Common Component 1: RFI Workflow & State Machine */}
      <section id="workflow" className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="mb-8 max-w-2xl">
          <Badge variant="info" className="mb-2">Server-Enforced State Machine</Badge>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            End-to-End RFI Inspection Lifecycle
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Every transition is guarded on the backend by role permissions and optimistic + row-level locks. Click any stage below to inspect its rules.
          </p>
        </div>

        <div className="grid gap-3 md:grid-cols-5">
          {WORKFLOW_STAGES.map((stage) => {
            const active = stage.key === activeStage;
            return (
              <button
                key={stage.key}
                type="button"
                onClick={() => setActiveStage(stage.key)}
                className={`rounded-xl border p-4 text-left transition-all ${
                  active
                    ? 'border-blue-600 bg-white shadow-md ring-2 ring-blue-600/20'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900">{stage.title}</span>
                </div>
                <div className="mt-2">
                  <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${stage.badgeClass}`}>
                    {stage.owner}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">{stage.summary}</p>
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-sm">
          <div className="flex items-center gap-2.5">
            <GitBranch className="h-4 w-4 text-blue-600" />
            <span className="font-semibold text-slate-800">{selectedStageObj.title}:</span>
            <span className="text-slate-600">{selectedStageObj.summary}</span>
          </div>
          <span className="text-xs font-medium text-slate-500">
            Revision Flow: Rejected / Partial remainder → <code className="rounded bg-slate-100 px-1.5 py-0.5">PKG1/GSB/0042/R1</code>
          </span>
        </div>
      </section>

      {/* Common Component 2: Road Layer Stack & Prerequisites */}
      <section id="layers" className="border-y border-slate-200 bg-white py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
            <div className="space-y-4 lg:col-span-5">
              <Badge variant="warning">Structural Layer Order</Badge>
              <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                Bottom-to-Top Pavement Sequencing
              </h2>
              <p className="text-sm leading-relaxed text-slate-600">
                An RFI for layer <em>N</em> is only accepted when layer <em>N − 1</em> holds active approvals
                across 100% of the requested chainage range and required curing hours have elapsed.
              </p>
              <ul className="space-y-2.5 text-sm text-slate-700">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span><strong>Minimum 100 m Rule:</strong> Short stretches are blocked unless filling an exact &lt;100 m gap between two approved stretches.</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span><strong>Zero Double Counting:</strong> Overlapping approved segments are merged into a single union length per layer.</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span><strong>Realignment Ready:</strong> Chainage jumps like <code className="rounded bg-slate-100 px-1">14+600 → 14+450</code> map to exact physical meters.</span>
                </li>
              </ul>
            </div>

            <div className="space-y-2.5 lg:col-span-7">
              {ROAD_LAYERS.map((layer) => (
                <div
                  key={layer.code}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 transition hover:bg-white hover:shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="flex h-7 w-7 items-center justify-center rounded-md text-xs font-bold text-white"
                        style={{ backgroundColor: layer.color }}
                      >
                        L{layer.order}
                      </span>
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{layer.name}</div>
                        <div className="text-xs text-slate-500">{layer.code}</div>
                      </div>
                    </div>
                    <Badge variant="outline" className="bg-white text-[11px]">
                      {layer.curing}
                    </Badge>
                  </div>
                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${layer.pct}%`, backgroundColor: layer.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Common Component 3: Core Platform Capabilities */}
      <section id="controls" className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="mb-8 max-w-2xl">
          <Badge variant="purple" className="mb-2">Built-In Engineering Safeguards</Badge>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Important Workflow Components & Variants
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Designed around real highway construction failure modes, concurrent site teams, and audit compliance.
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <Layers className="mb-1 h-6 w-6 text-blue-600" />
              <CardTitle>Interactive Road Strip View</CardTitle>
              <CardDescription>
                Chainage across, layers down—color-coded by Approved, Under Inspection, Rejected, Revoked, and Not Started with clickable RFI drawers & PNG export.
              </CardDescription>
            </CardHeader>
          </Card>

          <Card>
            <CardHeader>
              <Scissors className="mb-1 h-6 w-6 text-amber-600" />
              <CardTitle>Partial Approval & Auto-Split</CardTitle>
              <CardDescription>
                Approve conforming sub-stretches immediately while the server splits unapproved sections into contractor revisions (<code className="text-xs">R1</code>).
              </CardDescription>
            </CardHeader>
          </Card>

          <Card>
            <CardHeader>
              <Lock className="mb-1 h-6 w-6 text-indigo-600" />
              <CardTitle>Dual-Engineer Concurrency Guard</CardTitle>
              <CardDescription>
                PostgreSQL <code className="text-xs">FOR UPDATE</code> row locking + optimistic version checks guarantee two simultaneous approvals never double-apply.
              </CardDescription>
            </CardHeader>
          </Card>

          <Card>
            <CardHeader>
              <Clock className="mb-1 h-6 w-6 text-orange-600" />
              <CardTitle>Stuck Stretches & SLA Escalation</CardTitle>
              <CardDescription>
                Automatically surfaces stretches approved &gt;30 days ago with no next layer started, plus RFIs waiting &gt;48 hours for inspection.
              </CardDescription>
            </CardHeader>
          </Card>

          <Card>
            <CardHeader>
              <ShieldAlert className="mb-1 h-6 w-6 text-red-600" />
              <CardTitle>Lab Revocation & At-Risk Flagging</CardTitle>
              <CardDescription>
                When a failed lab test revokes a lower-layer stretch, progress drops immediately and overlapping upper-layer RFIs are flagged At Risk.
              </CardDescription>
            </CardHeader>
          </Card>

          <Card>
            <CardHeader>
              <FileDown className="mb-1 h-6 w-6 text-emerald-600" />
              <CardTitle>As-Of History & Weekly PDF</CardTitle>
              <CardDescription>
                Reconstruct exact km done on any past date, compare planned vs actual cumulative curves with days behind, and download weekly package PDFs.
              </CardDescription>
            </CardHeader>
          </Card>
        </div>
      </section>

      {/* Common Component 4: Role-Based Access Cards */}
      <section id="roles" className="border-t border-slate-200 bg-white py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <Badge variant="success" className="mb-2">Role-Based Access Control</Badge>
              <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                Four Project Roles, Strict Server Permissions
              </h2>
            </div>
            {isAuthenticated && user && (
              <Link to={roleDest.path}>
                <Button>
                  Enter {roleDest.label} <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            )}
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {ROLE_CARDS.map((card) => {
              const Icon = card.icon;
              const isCurrentRole = user?.role === card.role;
              const cardDest = getRoleDestination(card.role);
              return (
                <Card
                  key={card.role}
                  className={isCurrentRole ? 'border-blue-600 ring-2 ring-blue-600/20' : ''}
                >
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <div className={`flex h-10 w-10 items-center justify-center rounded-lg border ${card.accent}`}>
                        <Icon className="h-5 w-5" />
                      </div>
                      {isCurrentRole && <Badge variant="default">Your Role</Badge>}
                    </div>
                    <CardTitle className="pt-2 text-base">{card.title}</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <ul className="space-y-2 text-xs leading-relaxed text-slate-600">
                      {card.permissions.map((perm, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <ClipboardCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <span>{perm}</span>
                        </li>
                      ))}
                    </ul>

                    {isCurrentRole && (
                      <Link to={cardDest.path} className="block">
                        <Button size="sm" className="w-full">
                          {cardDest.label} <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      </Link>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-slate-950 py-8 text-slate-400">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 text-xs sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 text-slate-200 font-semibold">
            <Construction className="h-4 w-4 text-blue-400" />
            RoadTrack RFI — Highway Layer-Wise Progress Monitoring
          </div>
          <div>
            Approved RFIs Only • Server State Machine • PostgreSQL Row-Lock Concurrency • Complete Audit Trail
          </div>
        </div>
      </footer>

      <LoginDialog
        open={loginOpen}
        onOpenChange={setLoginOpen}
        onLoggedIn={(path) => navigate(path)}
      />
    </div>
  );
}
