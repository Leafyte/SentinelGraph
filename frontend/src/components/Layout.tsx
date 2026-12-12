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
 * Unit21 Woblo Enterprise Top Navigation Layout.
 * Executive dark bar (#070707 -> #1b1b1b), Coral-Red (#e74a44) signal mark,
 * Cyan (#009bbe / #46daff) active accent, and crisp #f5f5f5 workspace canvas.
 */
export const Layout: React.FC<LayoutProps> = ({ session, onLogout }) => {
  const location = useLocation();
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const lastBadgeSyncRef = useRef<number>(0);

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
    const now = Date.now();
    if (now - lastBadgeSyncRef.current < 15000) return;
    lastBadgeSyncRef.current = now;
    apiClient
      .getInvestigations({ status: 'COMPLETED', limit: 100 })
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
    <div className="min-h-screen bg-[#f5f5f5] text-[#070707] flex flex-col">
      {/* Executive Dark Top Bar (Unit21 --gradient-brand-5) */}
      <header className="sticky top-0 z-50 u21-dark-surface border-b border-[#333333] shadow-sm">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* Left: Brand Identity */}
          <Link
            to="/"
            className="flex items-center gap-2.5 group shrink-0"
            title={`${BANK_NAME} — SentinelGraph AML Operations`}
          >
            <span className="h-8 w-8 rounded-[6px] bg-[#e74a44] text-white flex items-center justify-center font-mono font-bold text-xs tracking-tight shadow-sm group-hover:bg-[#ff6158] transition-colors">
              SB
            </span>
            <span className="leading-tight">
              <span className="block font-display text-sm font-bold tracking-tight text-white whitespace-nowrap">
                {BANK_NAME}
              </span>
              <span className="hidden xl:block font-mono text-[10px] uppercase tracking-wider text-[#898989] whitespace-nowrap">
                SentinelGraph · AML AI
              </span>
            </span>
          </Link>

          {/* Center: Clean Enterprise Nav Links */}
          <nav className="hidden lg:flex items-center gap-1 min-w-0 overflow-x-auto" aria-label="Primary navigation">
            {primaryNav.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  title={item.label}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] text-xs font-medium whitespace-nowrap transition-all shrink-0 ${
                      isActive
                        ? 'bg-[#1b1b1b] text-white ring-1 ring-[#009bbe]'
                        : 'text-[#c7c7c7] hover:text-white hover:bg-[#1b1b1b]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-[#46daff]' : 'text-[#898989]'}`} />
                      <span className="hidden 2xl:inline">{item.label}</span>
                      <span className="2xl:hidden">{item.shortLabel || item.label}</span>
                      {item.count !== undefined && item.count !== null && item.count > 0 && (
                        <span
                          className={`font-mono text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded-[4px] ${
                            isActive
                              ? 'bg-[#e74a44] text-white'
                              : 'bg-[#333333] text-[#ebebeb]'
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

          {/* Right: Demo controls + Account/LLM Status + Mobile */}
          <div className="flex items-center gap-2 shrink-0">
            <NavLink
              to="/admin"
              title="Demo controls"
              className={({ isActive }) =>
                `hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border text-xs font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? 'bg-[#e74a44] text-white border-[#e74a44]'
                    : 'bg-[#1b1b1b] text-[#ebebeb] border-[#333333] hover:border-[#009bbe] hover:text-white'
                }`
              }
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden xl:inline">Demo controls</span>
              <span className="xl:hidden">Demo</span>
            </NavLink>

            <div className="relative" ref={accountMenuRef}>
              <button
                type="button"
                onClick={() => setAccountOpen((v) => !v)}
                aria-expanded={accountOpen}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[6px] border border-[#333333] bg-[#1b1b1b] hover:border-[#46daff] text-white text-xs font-medium transition-colors"
              >
                <span
                  className={`h-2 w-2 rounded-full shrink-0 ${
                    isHealthy ? 'bg-[#15be74]' : 'bg-[#ef4444]'
                  }`}
                  title={statusText}
                />
                <span className="hidden md:inline max-w-[96px] truncate">{firstName}</span>
                <ChevronDown className={`h-3.5 w-3.5 text-[#898989] transition-transform ${accountOpen ? 'rotate-180' : ''}`} />
              </button>

              {accountOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-xl border border-[#dedede] bg-white text-[#070707] shadow-xl p-4 space-y-3 z-50">
                  <div className="p-3 rounded-lg border border-[#dedede] bg-[#f5f5f5] space-y-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-display text-xs font-bold truncate">{session.analystName}</span>
                      <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-[#070707] text-white shrink-0">
                        {session.employeeId}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#4d4d4d] truncate">{session.role}</div>
                    <div className="font-mono text-[10px] text-[#898989] truncate">{session.branch}</div>
                  </div>

                  <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-[#dedede] bg-[#f0fbfe] font-mono text-[10px] font-bold">
                    <span className="inline-flex items-center gap-1.5 text-[#005870]">
                      <span
                        className={`h-2 w-2 rounded-full ${isHealthy ? 'bg-[#15be74]' : 'bg-[#ef4444]'}`}
                      />
                      {statusText}
                    </span>
                    {health?.llm_model && (
                      <span className="text-[#4d4d4d] truncate max-w-[115px]" title={health.llm_model}>
                        {health.llm_model.split('/').pop()}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={onLogout}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[6px] border border-[#ffccc4] bg-[#ffece8] text-[#ba2c2a] hover:bg-[#e74a44] hover:text-white text-xs font-semibold transition-colors"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign out
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              className="lg:hidden h-9 w-9 rounded-[6px] border border-[#333333] bg-[#1b1b1b] text-white flex items-center justify-center"
              aria-label="Toggle navigation menu"
            >
              {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Menu */}
        {mobileOpen && (
          <div className="lg:hidden border-t border-[#333333] bg-[#070707] px-4 py-3 space-y-1">
            {primaryNav.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `flex items-center justify-between gap-2 px-3 py-2 rounded-[6px] text-xs font-medium ${
                      isActive ? 'bg-[#1b1b1b] text-white ring-1 ring-[#009bbe]' : 'text-[#c7c7c7] hover:bg-[#1b1b1b]'
                    }`
                  }
                >
                  <span className="flex items-center gap-2">
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </span>
                  {item.count !== undefined && item.count !== null && item.count > 0 && (
                    <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-[#e74a44] text-white">
                      {item.count}
                    </span>
                  )}
                </NavLink>
              );
            })}
            <NavLink
              to="/admin"
              className="flex items-center gap-2 px-3 py-2 rounded-[6px] text-xs font-medium text-[#46daff] hover:bg-[#1b1b1b]"
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span>Demo controls</span>
            </NavLink>
          </div>
        )}
      </header>

      {waking && (
        <div className="bg-[#102e44] text-[#46daff] px-4 py-2 font-mono text-xs text-center">
          Waking up the SentinelGraph backend…
        </div>
      )}
      {offline && (
        <div className="bg-[#ffece8] text-[#ba2c2a] border-b border-[#ffccc4] px-4 py-2 font-mono text-xs font-bold text-center">
          [OFFLINE SNAPSHOT] Backend unreachable — showing read-only snapshot. Write actions are disabled.
        </div>
      )}

      {/* Full-Width Workspace */}
      <main className="flex-1">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <Outlet />
        </div>
      </main>
    </div>
  );
};
