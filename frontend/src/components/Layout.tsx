import React, { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Bell,
  FolderOpen,
  FileCheck2,
  BarChart2,
  SlidersHorizontal,
  LogOut,
  Search,
  X,
  ArrowUpRight,
  Activity,
  Network,
  ArrowLeftRight,
  GitBranch,
  Radar,
  Share2,
  MessageSquare,
  Paperclip,
  Landmark,
  FileSpreadsheet,
} from 'lucide-react';
import { apiClient, isOffline, subscribeOffline, isWaking, subscribeWaking } from '../api/client';
import { BANK_NAME, DemoSession } from '../auth/demoAuth';
import { InvestigationCaseSummary, Alert } from '../types';

interface LayoutProps {
  session: DemoSession;
  onLogout: () => void;
}

export const Layout: React.FC<LayoutProps> = ({ session, onLogout }) => {
  const location = useLocation();
  const [health, setHealth] = useState<{ status: string; llm_mode: string; groq_model: string; timestamp?: string } | null>(null);
  const [offline, setOffline] = useState(isOffline());
  const [waking, setWaking] = useState(isWaking());
  const [pendingReviewCount, setPendingReviewCount] = useState<number | null>(null);
  const [pendingAlertCount, setPendingAlertCount] = useState<number | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelQuery, setPanelQuery] = useState('');
  const [panelCases, setPanelCases] = useState<InvestigationCaseSummary[]>([]);
  const [panelAlerts, setPanelAlerts] = useState<Alert[]>([]);
  const [panelLoading, setPanelLoading] = useState(false);

  useEffect(() => {
    const unsubscribeWake = subscribeWaking(setWaking);
    const unsubscribe = subscribeOffline(setOffline);
    apiClient
      .getHealth()
      .then(setHealth)
      .catch(() => setHealth({ status: 'error', llm_mode: 'unknown', groq_model: 'unknown' }));
    return () => {
      unsubscribe();
      unsubscribeWake();
    };
  }, []);

  useEffect(() => {
    apiClient
      .getInvestigations({ limit: 200 })
      .then((cases) => setPendingReviewCount(cases.filter((c) => !c.analyst_review).length))
      .catch(() => setPendingReviewCount(null));
    apiClient.getAlertStats().then((stats) => setPendingAlertCount(stats.pending_alerts)).catch(() => setPendingAlertCount(null));
  }, [location.pathname]);

  useEffect(() => {
    if (!panelOpen) return;
    setPanelLoading(true);
    Promise.all([apiClient.getInvestigations({ limit: 100 }), apiClient.getAlerts({ limit: 100 })])
      .then(([cases, alerts]) => { setPanelCases(cases); setPanelAlerts(alerts); })
      .catch(() => { setPanelCases([]); setPanelAlerts([]); })
      .finally(() => setPanelLoading(false));
  }, [panelOpen]);

  useEffect(() => { setPanelOpen(false); }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault(); setPanelOpen(true);
      }
      if (event.key === 'Escape') setPanelOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const query = panelQuery.trim().toLowerCase();
  const panelResults = useMemo(() => {
    if (!query) return [];
    const cases = panelCases.filter((c) => `${c.case_id} ${c.alert_id} ${c.subject_name ?? ''} ${c.headline ?? ''} ${c.final_decision}`.toLowerCase().includes(query))
      .slice(0, 5).map((c) => ({ key: `case-${c.case_id}`, title: c.subject_name || c.case_id, detail: `${c.case_id} · ${c.final_decision}`, href: `/investigations/${c.case_id}`, kind: 'CASE' }));
    const alerts = panelAlerts.filter((a) => `${a.alert_id} ${a.entity_id} ${a.alert_type} ${a.severity}`.toLowerCase().includes(query))
      .slice(0, 5).map((a) => ({ key: `alert-${a.alert_id}`, title: a.entity_id, detail: `${a.alert_id} · ${a.severity} · ${a.alert_type}`, href: `/alerts`, kind: 'ALERT' }));
    return [...cases, ...alerts].slice(0, 8);
  }, [panelCases, panelAlerts, query]);

  const statusText = offline
    ? 'OFFLINE SNAPSHOT'
    : !health
      ? 'CONNECTING…'
      : health.status === 'healthy'
        ? health.llm_mode === 'live_groq'
          ? 'LIVE · GROQ'
          : 'LIVE · DETERMINISTIC'
        : 'SERVER ERROR';

  const navItems = [
    { to: '/', label: 'Overview', icon: LayoutDashboard },
    { to: '/investigations', label: 'Investigations', icon: FolderOpen, count: pendingReviewCount },
    { to: '/alerts', label: 'Alerts', icon: Bell, count: pendingAlertCount },
    { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
    { to: '/fund-flow', label: 'Fund Flow', icon: GitBranch },
    { to: '/network', label: 'Network Intel', icon: Network },
    { to: '/risk-anomalies', label: 'Risk & ML', icon: Radar },
    { to: '/cross-case', label: 'Cross-Case', icon: Share2 },
    { to: '/assistant', label: 'AI Assistant', icon: MessageSquare },
    { to: '/evidence', label: 'Evidence Vault', icon: Paperclip },
    { to: '/recovery', label: 'Fund Recovery', icon: Landmark },
    { to: '/reports', label: 'Reports & FIU', icon: FileSpreadsheet },
    { to: '/entities', label: 'Entity Explorer', icon: Search },
    { to: '/audit', label: 'Audit Trail', icon: FileCheck2 },
    { to: '/evaluation', label: 'Evaluation', icon: BarChart2 },
    { to: '/admin', label: 'Administration', icon: SlidersHorizontal },
  ];

  return (
    <div className="min-h-screen bg-white text-black flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col w-64 shrink-0 bg-white border-r-2 border-black sticky top-0 h-screen p-3.5 gap-4">
        {/* Bank Identity Pill Card */}
        <div className="px-3.5 py-3 rounded-2xl border-2 border-black bg-black text-white shadow-brutal-sm">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-full bg-white text-black border-2 border-white flex items-center justify-center font-mono font-bold text-sm shrink-0">
              SB
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm font-bold uppercase tracking-wide leading-none truncate">
                {BANK_NAME}
              </div>
              <div className="font-mono text-[10px] uppercase tracking-wider mt-1 opacity-85 truncate">
                SentinelGraph · FIU-IND
              </div>
            </div>
          </div>
        </div>

        {/* Pill Navigation */}
        <nav className="flex-1 space-y-1.5 overflow-y-auto" aria-label="Primary navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex items-center justify-between px-4 py-2.5 rounded-full border-2 text-xs font-mono font-bold uppercase tracking-wide transition-all ${
                    isActive
                      ? 'bg-black text-white border-black shadow-brutal-sm'
                      : 'bg-white text-black border-transparent hover:border-black hover:shadow-brutal-sm'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {typeof item.count === 'number' && item.count > 0 && (
                      <span
                        className={`text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-full border ${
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

        <button type="button" onClick={() => setPanelOpen(true)} className="w-full flex items-center justify-between px-4 py-3 rounded-2xl border-2 border-black bg-white hover:bg-black hover:text-white transition-colors text-left">
          <span className="flex items-center gap-2.5"><Search className="h-4 w-4"/><span className="font-mono text-xs font-bold uppercase">Quick find</span></span>
          <span className="font-mono text-[10px] border border-current rounded px-1.5 py-0.5">⌘ K</span>
        </button>

        {/* Signed-in Officer + Engine Status */}
        <div className="space-y-3 pt-2 border-t-2 border-dashed border-black">
          <div className="rounded-2xl border-2 border-black p-3 space-y-1 bg-white">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display font-bold text-xs uppercase truncate">{session.analystName}</span>
              <span className="font-mono text-[10px] font-bold bg-black text-white px-2 py-0.5 rounded-full shrink-0">
                {session.employeeId}
              </span>
            </div>
            <div className="font-mono text-[10px] uppercase">{session.role}</div>
            <div className="font-mono text-[10px] truncate">{session.branch}</div>
          </div>

          <div className="flex items-center justify-between gap-2 px-1">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase">
              <span
                className={`h-2.5 w-2.5 rounded-full border-2 border-black ${
                  !offline && health?.status === 'healthy' ? 'bg-black' : 'bg-white'
                }`}
              />
              {statusText}
            </span>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-full border-2 border-black bg-white hover:bg-black hover:text-white font-mono text-[10px] font-bold uppercase transition-colors"
              title="Sign out of Susheva Bank demo session"
            >
              <LogOut className="h-3 w-3" />
              Sign out
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Header + Pill Nav */}
      <div className="md:hidden bg-white border-b-2 border-black sticky top-0 z-40">
        <div className="px-3.5 py-2.5 bg-black text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="h-7 w-7 rounded-full bg-white text-black flex items-center justify-center font-mono font-bold text-[11px] shrink-0">
              SB
            </div>
            <span className="font-display text-xs font-bold uppercase tracking-wide truncate">
              {BANK_NAME}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button type="button" onClick={() => setPanelOpen(true)} className="font-mono text-[10px] uppercase border border-white rounded-full px-2 py-1 inline-flex items-center gap-1"><Search className="h-3 w-3"/> Find</button>
            <span className="font-mono text-[10px] border border-white rounded-full px-2 py-0.5">
              {session.employeeId}
            </span>
            <button
              type="button"
              onClick={onLogout}
              className="font-mono text-[10px] uppercase underline"
            >
              Sign out
            </button>
          </div>
        </div>
        <nav className="flex gap-1.5 overflow-x-auto px-3 py-2 bg-white" aria-label="Mobile navigation">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `whitespace-nowrap px-3.5 py-1.5 rounded-full border-2 border-black font-mono text-[11px] font-bold uppercase ${
                  isActive ? 'bg-black text-white' : 'bg-white text-black'
                }`
              }
            >
              {item.label}
              {typeof item.count === 'number' && item.count > 0 ? ` (${item.count})` : ''}
            </NavLink>
          ))}
        </nav>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 bw-grid-bg">
        {offline && (
          <div className="mx-4 md:mx-8 mt-4 px-5 py-2.5 rounded-full bg-black text-white border-2 border-black text-xs font-mono">
            <strong>[OFFLINE SNAPSHOT]</strong> Backend unreachable — viewing read-only recorded run{health?.timestamp ? ` from ${new Date(health.timestamp).toLocaleString()}` : ''}. Write actions are disabled.
          </div>
        )}
        {(waking || (!health && !offline)) && (
          <div className="mx-4 md:mx-8 mt-4 px-5 py-2.5 rounded-full bg-white text-black border-2 border-black text-xs font-mono flex items-center gap-2 shadow-brutal-sm">
            <span className="h-3 w-3 rounded-full border-2 border-black border-t-transparent animate-spin shrink-0" />
            <span>CONNECTING TO SUSHEVA BANK AML BACKEND…</span>
          </div>
        )}

        <main className="flex-1 px-4 py-6 md:px-8 md:py-7 max-w-6xl w-full mx-auto">
          <Outlet />
        </main>
      </div>

      {panelOpen && (
        <div className="fixed inset-0 z-[70] flex justify-end" role="dialog" aria-modal="true" aria-label="Quick find and analyst queue">
          <button type="button" aria-label="Close quick find" onClick={() => setPanelOpen(false)} className="absolute inset-0 bg-black/40" />
          <section className="relative flex h-full w-full max-w-md flex-col border-l-2 border-black bg-white shadow-2xl">
            <header className="flex items-center justify-between border-b-2 border-black px-5 py-4">
              <div><div className="font-mono text-[10px] font-bold uppercase tracking-widest">Workspace tools</div><h2 className="font-display text-xl font-bold">Quick find</h2></div>
              <button type="button" onClick={() => setPanelOpen(false)} className="rounded-full border-2 border-black p-2 hover:bg-black hover:text-white" aria-label="Close panel"><X className="h-4 w-4"/></button>
            </header>
            <div className="p-5 space-y-5 overflow-y-auto">
              <label className="block">
                <span className="mb-2 block font-mono text-[10px] font-bold uppercase">Search cases and alerts</span>
                <span className="flex items-center gap-2 rounded-xl border-2 border-black px-3 py-2.5"><Search className="h-4 w-4 shrink-0"/><input autoFocus value={panelQuery} onChange={(e) => setPanelQuery(e.target.value)} placeholder="Customer, case, alert, severity…" className="w-full bg-transparent text-sm outline-none" /></span>
              </label>
              {panelQuery.trim() ? <div className="space-y-2">
                <div className="font-mono text-[10px] font-bold uppercase tracking-wider">Search results</div>
                {panelLoading ? <p className="text-sm">Loading records…</p> : panelResults.length ? panelResults.map((item) => <Link key={item.key} to={item.href} onClick={() => setPanelOpen(false)} className="flex items-center justify-between rounded-xl border-2 border-black p-3 hover:bg-black hover:text-white"><span className="min-w-0"><span className="block font-bold truncate">{item.title}</span><span className="block font-mono text-[10px] truncate">{item.detail}</span></span><span className="ml-2 flex items-center gap-1 font-mono text-[9px] font-bold">{item.kind}<ArrowUpRight className="h-3 w-3"/></span></Link>) : <p className="rounded-xl border-2 border-dashed border-black p-4 text-sm">No matching records in the loaded snapshot.</p>}
              </div> : <div className="rounded-xl border-2 border-dashed border-black p-4 text-sm">Search by customer ID, case ID, alert ID, decision, or severity.</div>}
              <div className="space-y-2">
                <div className="flex items-center gap-2 font-mono text-[10px] font-bold uppercase tracking-wider"><Activity className="h-3.5 w-3.5"/> Analyst queue</div>
                <Link to="/investigations" onClick={() => setPanelOpen(false)} className="flex items-center justify-between rounded-xl border-2 border-black p-3 hover:bg-black hover:text-white"><span><span className="block font-bold">Cases awaiting review</span><span className="font-mono text-[10px]">Open the investigation queue</span></span><span className="font-mono font-bold">{pendingReviewCount ?? '—'} <ArrowUpRight className="inline h-3.5 w-3.5"/></span></Link>
                <Link to="/alerts" onClick={() => setPanelOpen(false)} className="flex items-center justify-between rounded-xl border-2 border-black p-3 hover:bg-black hover:text-white"><span><span className="block font-bold">Alert inbox</span><span className="font-mono text-[10px]">Filter and start investigations</span></span><ArrowUpRight className="h-4 w-4"/></Link>
                <Link to="/entities" onClick={() => setPanelOpen(false)} className="flex items-center justify-between rounded-xl border-2 border-black p-3 hover:bg-black hover:text-white"><span><span className="block font-bold">Entity Explorer</span><span className="font-mono text-[10px]">Trace ledger and account relationships</span></span><ArrowUpRight className="h-4 w-4"/></Link>
              </div>
              <div className="rounded-xl border-2 border-black bg-black p-4 text-white"><div className="font-mono text-[10px] font-bold uppercase">Connection</div><div className="mt-1 font-bold">{statusText}</div><p className="mt-1 text-xs opacity-80">{offline ? 'Snapshot data is read only. Write actions are unavailable.' : waking ? 'The server is waking up. Reads will retry automatically.' : health?.status === 'healthy' ? `Engine: ${health.llm_mode}` : 'Checking backend health.'}</p></div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
