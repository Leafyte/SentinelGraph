import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  FolderOpen,
  Bell,
  Search,
  FileSpreadsheet,
  FileCheck2,
  BarChart2,
  SlidersHorizontal,
  LogOut,
  Menu,
  X,
  ChevronDown,
} from 'lucide-react';
import { apiClient, isOffline, subscribeOffline, isWaking, subscribeWaking } from '../api/client';
import { BANK_NAME, DemoSession } from '../auth/demoAuth';

interface LayoutProps {
  session: DemoSession;
  onLogout: () => void;
}

interface NavItem {
  to: string;
  label: string;
  shortLabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  count?: number | null;
  end?: boolean;
}

/**
 * Full-width Top Navigation Bar Layout (Pastel + Deep Teal #1f5757 + Neo-Mint #5cfbb0).
 * Navigation order:
 * Overview · Cases · Alerts · Search · Reports & FIU · Audit Trail · Evaluation · Demo controls
 */
export const Layout: React.FC<LayoutProps> = ({ session, onLogout }) => {
  const location = useLocation();
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  const [health, setHealth] = useState<{
    status: string;
    llm_mode?: string;
    llm_provider?: string;
    llm_model?: string;
    groq_model?: string;
  } | null>(null);
  const [offline, setOffline] = useState(isOffline());
  const [waking, setWaking] = useState(isWaking());
  const [pendingReviewCount, setPendingReviewCount] = useState<number | null>(null);
  const [pendingAlertCount, setPendingAlertCount] = useState<number | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const unsubscribeWake = subscribeWaking(setWaking);
    const unsubscribe = subscribeOffline(setOffline);
    apiClient
      .getHealth()
      .then(setHealth)
      .catch(() => setHealth({ status: 'error', llm_mode: 'unknown' }));
    return () => {
      unsubscribe();
      unsubscribeWake();
    };
  }, []);

  useEffect(() => {
    apiClient
      .getInvestigations({ status: 'COMPLETED', limit: 200 })
      .then((cases) => setPendingReviewCount(cases.filter((c) => !c.analyst_review).length))
      .catch(() => setPendingReviewCount(null));
    apiClient
      .getAlertStats()
      .then((stats) => setPendingAlertCount(stats.pending_alerts))
      .catch(() => setPendingAlertCount(null));
  }, [location.pathname]);

  useEffect(() => {
    setMobileOpen(false);
    setAccountOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountOpen(false);
        setMobileOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const primaryNav: NavItem[] = [
    { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
    { to: '/investigations', label: 'Cases', icon: FolderOpen, count: pendingReviewCount },
    { to: '/alerts', label: 'Alerts', icon: Bell, count: pendingAlertCount },
    { to: '/search', label: 'Search', icon: Search },
    { to: '/reports', label: 'Reports & FIU', shortLabel: 'Reports', icon: FileSpreadsheet },
    { to: '/audit', label: 'Audit Trail', shortLabel: 'Audit', icon: FileCheck2 },
    { to: '/evaluation', label: 'Evaluation', shortLabel: 'Eval', icon: BarChart2 },
  ];

  const isHealthy = !offline && health?.status === 'healthy';
  const llmProvider = (health?.llm_provider || '').toUpperCase();
  const statusText = offline
    ? 'OFFLINE'
    : !health
      ? 'CONNECTING…'
      : health.status === 'healthy'
        ? llmProvider && llmProvider !== 'MOCK'
          ? `LIVE · ${llmProvider}`
          : 'LIVE · MOCK'
        : 'ERROR';

  const firstName = session.analystName.split(' ')[0] || session.analystName;

  return (
    <div className="min-h-screen text-[#1f5757] flex flex-col">
      {/* Sticky Full-Width Top Bar */}
      <header className="sticky top-0 z-50 bg-gradient-to-r from-[#f5f7ff] via-[#faf4ff] to-[#f0fff7] border-b-2 border-[#1f5757] backdrop-blur-sm">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-5 h-16 flex items-center justify-between gap-2">
          {/* Left: Brand Pill */}
          <Link
            to="/"
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-full border-2 border-[#1f5757] bg-[#1f5757] text-white shadow-brutal-sm hover:bg-[#5cfbb0] hover:text-[#1f5757] transition-colors shrink-0"
            title={`${BANK_NAME} — SentinelGraph AI Desk`}
          >
            <span className="h-7 w-7 rounded-full bg-[#5cfbb0] text-[#1f5757] border border-[#1f5757] flex items-center justify-center font-mono font-bold text-xs shrink-0">
              SB
            </span>
            <span className="pr-1 leading-tight">
              <span className="block font-display text-xs font-bold uppercase tracking-wide whitespace-nowrap">
                {BANK_NAME}
              </span>
              <span className="hidden xl:block font-mono text-[9px] uppercase tracking-wider opacity-90 whitespace-nowrap">
                SentinelGraph · AI Desk
              </span>
            </span>
          </Link>

          {/* Center: Desktop Nav Pills */}
          <nav className="hidden lg:flex items-center gap-1 min-w-0 overflow-x-auto py-1" aria-label="Primary navigation">
            {primaryNav.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  title={item.label}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border-2 font-mono text-[11px] font-bold uppercase tracking-wide whitespace-nowrap transition-all shrink-0 ${
                      isActive
                        ? 'bg-[#1f5757] text-[#5cfbb0] border-[#1f5757] shadow-brutal-sm'
                        : 'bg-white/80 text-[#1f5757] border-transparent hover:bg-[#c2f6ff] hover:border-[#1f5757] hover:shadow-brutal-sm'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="hidden 2xl:inline">{item.label}</span>
                      <span className="2xl:hidden">{item.shortLabel || item.label}</span>
                      {item.count !== undefined && item.count !== null && item.count > 0 && (
                        <span
                          className={`font-mono text-[10px] font-bold tabular-nums px-1.5 py-0 rounded-full border border-[#1f5757] ${
                            isActive
                              ? 'bg-[#5cfbb0] text-[#1f5757]'
                              : 'bg-[#fce2e8] text-[#1f5757]'
                          }`}
                        >
                          {item.count}
                        </span>
                      )}
                    </>
                  )}
                </NavLink>
              );
            })}
          </nav>

          {/* Right: Demo controls + Status/Account popover + Mobile toggle */}
          <div className="flex items-center gap-2 shrink-0">
            <NavLink
              to="/admin"
              title="Demo controls"
              className={({ isActive }) =>
                `hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border-2 border-[#1f5757] font-mono text-[11px] font-bold uppercase tracking-wide whitespace-nowrap transition-all ${
                  isActive
                    ? 'bg-[#1f5757] text-[#5cfbb0] shadow-brutal-sm'
                    : 'bg-[#e2cbf6] text-[#1f5757] hover:bg-[#d8c7fa] hover:shadow-brutal-sm'
                }`
              }
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden xl:inline">Demo controls</span>
              <span className="xl:hidden">Demo</span>
            </NavLink>

            {/* Account & Live Status Dropdown */}
            <div className="relative" ref={accountMenuRef}>
              <button
                type="button"
                onClick={() => setAccountOpen((v) => !v)}
                aria-expanded={accountOpen}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border-2 border-[#1f5757] bg-[#c2dcff]/75 hover:bg-[#c2ffe1] font-mono text-[11px] font-bold uppercase transition-colors"
              >
                <span
                  className={`h-2.5 w-2.5 rounded-full border border-[#1f5757] shrink-0 ${
                    isHealthy ? 'bg-[#5cfbb0]' : 'bg-[#fce2e8]'
                  }`}
                  title={statusText}
                />
                <span className="hidden md:inline max-w-[90px] truncate">{firstName}</span>
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${accountOpen ? 'rotate-180' : ''}`} />
              </button>

              {accountOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-3xl border-2 border-[#1f5757] bg-white shadow-brutal-lg p-4 space-y-3 z-50">
                  <div className="p-3 rounded-2xl border-2 border-[#1f5757] bg-[#c2dcff]/50 space-y-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-display text-xs font-bold uppercase truncate">
                        {session.analystName}
                      </span>
                      <span className="font-mono text-[9px] font-bold px-2 py-0.5 rounded-full bg-[#1f5757] text-[#5cfbb0] shrink-0">
                        {session.employeeId}
                      </span>
                    </div>
                    <div className="font-mono text-[10px] uppercase opacity-85 truncate">{session.role}</div>
                    <div className="font-mono text-[10px] opacity-80 truncate">{session.branch}</div>
                  </div>

                  <div className="flex items-center justify-between px-2 py-1.5 rounded-full border border-[#1f5757] bg-[#c2ffe1]/60 font-mono text-[10px] font-bold uppercase">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className={`h-2.5 w-2.5 rounded-full border border-[#1f5757] ${
                          isHealthy ? 'bg-[#5cfbb0]' : 'bg-[#fce2e8]'
                        }`}
                      />
                      {statusText}
                    </span>
                    {health?.llm_model && (
                      <span className="opacity-80 truncate max-w-[110px]" title={health.llm_model}>
                        {health.llm_model.split('/').pop()}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={onLogout}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full border-2 border-[#1f5757] bg-[#fce2e8] text-[#1f5757] hover:bg-[#1f5757] hover:text-white font-mono text-xs font-bold uppercase transition-colors"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign out
                  </button>
                </div>
              )}
            </div>

            {/* Mobile Hamburger */}
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              className="lg:hidden h-9 w-9 rounded-full border-2 border-[#1f5757] bg-[#c2ffe1] flex items-center justify-center"
              aria-label="Toggle navigation menu"
            >
              {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Navigation */}
        {mobileOpen && (
          <div className="lg:hidden border-t-2 border-[#1f5757] bg-white/95 px-4 py-3 space-y-1.5 shadow-brutal">
            {primaryNav.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `flex items-center justify-between gap-2 px-4 py-2 rounded-full border-2 font-mono text-xs font-bold uppercase ${
                      isActive
                        ? 'bg-[#1f5757] text-[#5cfbb0] border-[#1f5757]'
                        : 'bg-white text-[#1f5757] border-transparent hover:bg-[#c2f6ff] hover:border-[#1f5757]'
                    }`
                  }
                >
                  <span className="flex items-center gap-2">
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </span>
                  {item.count !== undefined && item.count !== null && item.count > 0 && (
                    <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full border border-[#1f5757] bg-[#fce2e8] text-[#1f5757]">
                      {item.count}
                    </span>
                  )}
                </NavLink>
              );
            })}
            <NavLink
              to="/admin"
              className={({ isActive }) =>
                `flex items-center gap-2 px-4 py-2 rounded-full border-2 border-[#1f5757] font-mono text-xs font-bold uppercase ${
                  isActive ? 'bg-[#1f5757] text-[#5cfbb0]' : 'bg-[#e2cbf6] text-[#1f5757]'
                }`
              }
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span>Demo controls</span>
            </NavLink>
          </div>
        )}
      </header>

      {/* Banners */}
      {waking && (
        <div className="bg-[#1f5757] text-[#5cfbb0] px-4 py-2 font-mono text-xs text-center">
          Waking up the SentinelGraph backend…
        </div>
      )}
      {offline && (
        <div className="bg-[#fce2e8] text-[#1f5757] border-b-2 border-[#1f5757] px-4 py-2 font-mono text-xs font-bold text-center">
          [OFFLINE SNAPSHOT] Backend unreachable — showing read-only snapshot. Write actions are disabled.
        </div>
      )}

      {/* Full-Width Main Workspace */}
      <main className="flex-1">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <Outlet />
        </div>
      </main>
    </div>
  );
};
