import React, { useEffect, useState } from 'react';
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
} from 'lucide-react';
import { apiClient, isOffline, subscribeOffline, isWaking, subscribeWaking } from '../api/client';
import { BANK_NAME, DemoSession } from '../auth/demoAuth';

interface LayoutProps {
  session: DemoSession;
  onLogout: () => void;
}

interface SidebarItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  count?: number | null;
  end?: boolean;
}

/**
 * AI-First Investigation Desk Layout.
 * Exact sidebar order:
 * Overview · Cases · Alerts · Search · Reports & FIU · Audit Trail · Evaluation · Demo controls (bottom)
 */
export const Layout: React.FC<LayoutProps> = ({ session, onLogout }) => {
  const location = useLocation();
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
  }, [location.pathname]);

  const primaryNav: SidebarItem[] = [
    { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
    { to: '/investigations', label: 'Cases', icon: FolderOpen, count: pendingReviewCount },
    { to: '/alerts', label: 'Alerts', icon: Bell, count: pendingAlertCount },
    { to: '/search', label: 'Search', icon: Search },
    { to: '/reports', label: 'Reports & FIU', icon: FileSpreadsheet },
    { to: '/audit', label: 'Audit Trail', icon: FileCheck2 },
    { to: '/evaluation', label: 'Evaluation', icon: BarChart2 },
  ];

  const isHealthy = !offline && health?.status === 'healthy';
  const llmProvider = (health?.llm_provider || '').toUpperCase();
  const statusText = offline
    ? 'OFFLINE SNAPSHOT'
    : !health
      ? 'CONNECTING…'
      : health.status === 'healthy'
        ? llmProvider && llmProvider !== 'MOCK'
          ? `LIVE · ${llmProvider}`
          : 'LIVE · FALLBACK/MOCK'
        : 'SERVER ERROR';

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full justify-between p-4 gap-4">
      <div className="space-y-4">
        {/* Brand */}
        <Link
          to="/"
          className="flex items-center gap-2.5 p-3 rounded-3xl border-2 border-black bg-black text-white shadow-brutal-sm hover:bg-white hover:text-black transition-colors"
        >
          <span className="h-9 w-9 rounded-full bg-white text-black border border-black flex items-center justify-center font-mono font-bold text-xs shrink-0">
            SB
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block font-display text-sm font-bold uppercase tracking-wide truncate">
              {BANK_NAME}
            </span>
            <span className="block font-mono text-[10px] uppercase tracking-wider opacity-85 truncate">
              SentinelGraph · AI Desk
            </span>
          </span>
        </Link>

        {/* Primary Navigation */}
        <nav className="space-y-1.5" aria-label="Primary navigation">
          {primaryNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex items-center justify-between gap-2 px-4 py-2.5 rounded-full border-2 font-mono text-xs font-bold uppercase tracking-wide transition-all ${
                    isActive
                      ? 'bg-black text-white border-black shadow-brutal-sm'
                      : 'bg-white text-black border-transparent hover:border-black hover:shadow-brutal-sm'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.count !== undefined && item.count !== null && item.count > 0 && (
                      <span
                        className={`font-mono text-[10px] font-bold tabular-nums px-2 py-0.5 rounded-full border ${
                          isActive
                            ? 'bg-white text-black border-white'
                            : 'bg-black text-white border-black'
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
      </div>

      {/* Bottom section: Demo controls + Analyst identity + Status */}
      <div className="space-y-3 pt-3 border-t-2 border-dashed border-black">
        <NavLink
          to="/admin"
          className={({ isActive }) =>
            `flex items-center gap-2.5 px-4 py-2.5 rounded-full border-2 font-mono text-xs font-bold uppercase tracking-wide transition-all ${
              isActive
                ? 'bg-black text-white border-black shadow-brutal-sm'
                : 'bg-white text-black border-black hover:bg-black hover:text-white'
            }`
          }
        >
          <SlidersHorizontal className="h-4 w-4 shrink-0" />
          <span>Demo controls</span>
        </NavLink>

        <div className="p-3 rounded-2xl border-2 border-black bg-white space-y-1">
          <div className="flex items-center justify-between gap-1.5">
            <span className="font-display text-xs font-bold uppercase truncate">{session.analystName}</span>
            <span className="font-mono text-[9px] font-bold px-2 py-0.5 rounded-full bg-black text-white shrink-0">
              {session.employeeId}
            </span>
          </div>
          <div className="font-mono text-[10px] uppercase opacity-80 truncate">{session.role}</div>
          <div className="font-mono text-[10px] opacity-75 truncate">{session.branch}</div>
        </div>

        <div className="flex items-center justify-between gap-2 px-1">
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase truncate">
            <span
              className={`h-2.5 w-2.5 rounded-full border border-black shrink-0 ${
                isHealthy ? 'bg-black' : 'bg-white'
              }`}
            />
            <span className="truncate">{statusText}</span>
          </span>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-full border-2 border-black bg-white hover:bg-black hover:text-white font-mono text-[10px] font-bold uppercase transition-colors shrink-0"
          >
            <LogOut className="h-3 w-3" />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-white text-black flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r-2 border-black z-40">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Header */}
      <div className="lg:hidden fixed top-0 inset-x-0 h-14 bg-white border-b-2 border-black z-40 px-4 flex items-center justify-between">
        <Link to="/" className="font-display text-sm font-bold uppercase tracking-wide">
          {BANK_NAME} · AI Desk
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          className="h-9 w-9 rounded-full border-2 border-black flex items-center justify-center"
          aria-label="Toggle navigation menu"
        >
          {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="w-72 max-w-[85vw] bg-white border-r-2 border-black h-full overflow-y-auto">
            {renderSidebarContent()}
          </div>
          <div className="flex-1 bg-black/50" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {waking && (
          <div className="bg-black text-white px-4 py-2 font-mono text-xs text-center">
            Waking up the SentinelGraph backend…
          </div>
        )}
        {offline && (
          <div className="bg-black text-white px-4 py-2 font-mono text-xs text-center">
            [OFFLINE SNAPSHOT] Backend unreachable — showing read-only snapshot. Write actions are disabled.
          </div>
        )}
        <main className="flex-1 pt-16 lg:pt-0">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};
