import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, ChevronRight, RefreshCw, ArrowRight, Sparkles, Clock, LayoutGrid, List, Check } from 'lucide-react';
import { apiClient, isOffline, subscribeOffline } from '../api/client';
import { getAnalystAuditId } from '../auth/demoAuth';
import { AutoQueueStatus, InvestigationCaseSummary } from '../types';
import { FilingBadge } from '../components/FilingBadge';
import { AiSourceBadge } from '../components/AiSourceBadge';
import { ConfidenceRing } from '../components/VisualWidgets';
import { REVIEW_LABEL, byReviewOrder, formatDateTime } from '../labels';

interface LaneDef {
  id: string;
  title: string;
  accentBar: string;
  badgeBg: string;
  ringColor: string;
  items: InvestigationCaseSummary[];
}

/**
 * Unit21 Woblo AI Cases Board:
 * 4 crisp Kanban swimlanes with top accent bars (#e74a44, #f59e0b, #15be74, #009bbe),
 * confidence rings, minimal pills, 1-click Approve, plus List view toggle.
 */
export const InvestigationsPage: React.FC = () => {
  const navigate = useNavigate();
  const [cases, setCases] = useState<InvestigationCaseSummary[]>([]);
  const [queueStatus, setQueueStatus] = useState<AutoQueueStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [autoRunning, setAutoRunning] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'board' | 'list'>('board');
  const [offline, setOffline] = useState(isOffline());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [decisionFilter, setDecisionFilter] = useState('');
  const [reviewFilter, setReviewFilter] = useState('');
  const [riskFilter, setRiskFilter] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => subscribeOffline(setOffline), []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [caseList, qStatus] = await Promise.all([
        apiClient.getInvestigations({ status: 'COMPLETED', sort_by: 'urgency', limit: 200 }),
        apiClient.getAutoQueueStatus().catch(() => null),
      ]);
      setCases(caseList.filter((c) => c.status === 'COMPLETED'));
      setQueueStatus(qStatus);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!queueStatus || queueStatus.active_total === 0) return;
    const timer = setInterval(() => {
      load();
    }, 4000);
    return () => clearInterval(timer);
  }, [queueStatus, load]);

  const handleAutoInvestigate = async () => {
    setAutoRunning(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.triggerAutoInvestigations(5, 'adaptive');
      setQueueStatus(res.queue);
      setNotice(
        res.enqueued_count > 0
          ? `Queued ${res.enqueued_count} alerts (max ${res.queue.concurrency_limit} concurrent).`
          : 'No pending alerts waiting.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAutoRunning(false);
    }
  };

  const quickApprove = async (e: React.MouseEvent, c: InvestigationCaseSummary) => {
    e.stopPropagation();
    if (offline || c.report_status === 'BLOCKED_UNVERIFIED_CLAIMS') return;
    setApprovingId(c.case_id);
    setError(null);
    try {
      await apiClient.submitFeedback(c.case_id, {
        feedback_type: 'AGREE',
        notes: 'Quick-approved from Kanban board after verified ledger check.',
        investigator_id: getAnalystAuditId(),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setApprovingId(null);
    }
  };

  const q = search.trim().toLowerCase();
  const shown = cases
    .filter((c) => !decisionFilter || c.filing_decision === decisionFilter)
    .filter((c) => !reviewFilter || (reviewFilter === 'todo' ? !c.analyst_review : !!c.analyst_review))
    .filter((c) => !riskFilter || c.final_risk_band === riskFilter)
    .filter(
      (c) =>
        !q ||
        [c.subject_name, c.case_id, c.alert_id].some((v) => (v || '').toLowerCase().includes(q)),
    )
    .sort(byReviewOrder);

  const todo = cases.filter((c) => !c.analyst_review).length;

  const lanes: LaneDef[] = [
    {
      id: 'tier1',
      title: 'Tier 1 · Urgent STR',
      accentBar: 'bg-[#e74a44]',
      badgeBg: 'bg-[#e74a44] text-white',
      ringColor: '#e74a44',
      items: shown.filter(
        (c) => !c.analyst_review && c.filing_decision === 'FILE_STR' && c.filing_tier === 'TIER_1_URGENT',
      ),
    },
    {
      id: 'tier23',
      title: 'Tier 2/3 · STR Queue',
      accentBar: 'bg-[#f59e0b]',
      badgeBg: 'bg-[#f59e0b] text-white',
      ringColor: '#f59e0b',
      items: shown.filter(
        (c) => !c.analyst_review && c.filing_decision === 'FILE_STR' && c.filing_tier !== 'TIER_1_URGENT',
      ),
    },
    {
      id: 'nofile',
      title: 'Auto-Close · No STR',
      accentBar: 'bg-[#15be74]',
      badgeBg: 'bg-[#15be74] text-white',
      ringColor: '#15be74',
      items: shown.filter((c) => !c.analyst_review && c.filing_decision !== 'FILE_STR'),
    },
    {
      id: 'signed',
      title: 'Signed Off',
      accentBar: 'bg-[#009bbe]',
      badgeBg: 'bg-[#009bbe] text-white',
      ringColor: '#009bbe',
      items: shown.filter((c) => !!c.analyst_review),
    },
  ];

  const getConf = (c: InvestigationCaseSummary) =>
    c.ai_confidence !== undefined && c.ai_confidence !== null
      ? Math.round(c.ai_confidence * 100)
      : Math.round(c.final_risk_score);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#dedede]">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#070707]">Cases</h1>
          <span className="px-2.5 py-0.5 rounded-[5px] bg-[#ffece8] border border-[#ffccc4] text-[#ba2c2a] font-mono text-xs font-bold tabular-nums">
            {todo} TO REVIEW
          </span>
          <span className="px-2.5 py-0.5 rounded-[5px] bg-[#15be74]/15 border border-[#15be74]/30 text-[#0d7a4a] font-mono text-xs font-bold tabular-nums">
            {cases.length - todo} DONE
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[6px] border border-[#dedede] bg-white p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('board')}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-[4px] font-mono text-[11px] font-bold uppercase transition-colors ${
                viewMode === 'board' ? 'bg-[#070707] text-white' : 'text-[#696969] hover:text-[#070707]'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" /> Lanes
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-[4px] font-mono text-[11px] font-bold uppercase transition-colors ${
                viewMode === 'list' ? 'bg-[#070707] text-white' : 'text-[#696969] hover:text-[#070707]'
              }`}
            >
              <List className="h-3.5 w-3.5" /> List
            </button>
          </div>

          <button
            type="button"
            onClick={handleAutoInvestigate}
            disabled={autoRunning || offline}
            className="px-3.5 py-1.5 rounded-[6px] bg-[#009bbe] text-white font-mono text-xs font-bold uppercase hover:bg-[#007795] disabled:opacity-40 inline-flex items-center gap-1.5 shadow-sm transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {autoRunning ? 'Queueing…' : 'Auto-run AI'}
          </button>

          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="p-2 rounded-[6px] bg-white border border-[#dedede] text-[#4d4d4d] hover:text-[#070707] hover:border-[#ababab] transition-colors"
            title="Refresh"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {todo > 0 && (
            <button
              type="button"
              onClick={() => {
                const first = [...cases].sort(byReviewOrder)[0];
                if (first) navigate(`/investigations/${first.case_id}`);
              }}
              className="px-4 py-1.5 rounded-[6px] bg-[#e74a44] text-white font-mono text-xs font-bold uppercase hover:bg-[#ba2c2a] inline-flex items-center gap-1.5 shadow-sm transition-colors"
            >
              <span>Review next</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Queue Strip */}
      {queueStatus && (queueStatus.active_total > 0 || queueStatus.completed > 0 || queueStatus.failed > 0) && (
        <div className="px-4 py-2 rounded-lg border border-[#b1f8ff] bg-[#f0fbfe] flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
          <span className="font-bold uppercase text-[#005870]">AI QUEUE</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="px-2 py-0.5 rounded bg-[#009bbe] text-white font-bold">RUN {queueStatus.running}</span>
            <span className="px-2 py-0.5 rounded bg-[#fff4ce] text-[#854d0e] font-bold">WAIT {queueStatus.queued}</span>
            <span className="px-2 py-0.5 rounded bg-[#15be74] text-white font-bold">DONE {queueStatus.completed}</span>
          </div>
        </div>
      )}

      {notice && (
        <div className="px-4 py-2 rounded-lg border border-[#b1f8ff] bg-[#f0fbfe] text-[#005870] font-mono text-xs">
          {notice}
        </div>
      )}

      {error && (
        <div className="px-4 py-2 rounded-lg border border-[#ffccc4] bg-[#ffece8] text-[#ba2c2a] font-mono text-xs flex items-center justify-between gap-3">
          <span>[ERROR] {error}</span>
          <button type="button" onClick={load} className="px-3 py-0.5 rounded bg-[#e74a44] text-white font-bold uppercase">
            Retry
          </button>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-[200px] relative">
          <Search className="h-3.5 w-3.5 text-[#898989] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search customer or case ID…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 rounded-[6px] bg-white border border-[#dedede] font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#009bbe]/30 focus:border-[#009bbe]"
          />
        </div>
        <select
          aria-label="Filter by recommendation"
          value={decisionFilter}
          onChange={(e) => setDecisionFilter(e.target.value)}
          className="px-3 py-2 rounded-[6px] bg-white border border-[#dedede] font-mono text-xs font-bold uppercase text-[#333333]"
        >
          <option value="">All decisions</option>
          <option value="FILE_STR">File STR</option>
          <option value="NO_FILE">No STR</option>
        </select>
        <select
          aria-label="Filter by risk band"
          value={riskFilter}
          onChange={(e) => setRiskFilter(e.target.value)}
          className="px-3 py-2 rounded-[6px] bg-white border border-[#dedede] font-mono text-xs font-bold uppercase text-[#333333]"
        >
          <option value="">All risks</option>
          <option value="CRITICAL">Critical</option>
          <option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
        </select>
        <select
          aria-label="Filter by review status"
          value={reviewFilter}
          onChange={(e) => setReviewFilter(e.target.value)}
          className="px-3 py-2 rounded-[6px] bg-white border border-[#dedede] font-mono text-xs font-bold uppercase text-[#333333]"
        >
          <option value="">All states</option>
          <option value="todo">Needs sign-off</option>
          <option value="done">Signed off</option>
        </select>
      </div>

      {/* VIEW 1: 4-LANE KANBAN BOARD */}
      {loading ? (
        <div className="p-12 text-center font-mono text-xs text-[#898989] brutal-card">LOADING LANES…</div>
      ) : viewMode === 'board' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
          {lanes.map((lane) => (
            <section
              key={lane.id}
              className="rounded-xl border border-[#dedede] bg-[#ebebeb]/60 overflow-hidden flex flex-col max-h-[75vh]"
            >
              {/* Top Accent Bar */}
              <div className={`h-1 w-full ${lane.accentBar}`} />

              {/* Lane Header */}
              <div className="px-4 py-3 border-b border-[#dedede] bg-white flex items-center justify-between gap-2">
                <h2 className="font-display text-xs font-bold uppercase tracking-wide text-[#070707]">{lane.title}</h2>
                <span className={`h-5 min-w-[22px] px-1.5 rounded-[4px] font-mono text-[10px] font-bold tabular-nums flex items-center justify-center ${lane.badgeBg}`}>
                  {lane.items.length}
                </span>
              </div>

              {/* Lane Cards */}
              <div className="p-3 space-y-2.5 overflow-y-auto flex-1">
                {lane.items.length === 0 ? (
                  <div className="p-6 text-center font-mono text-[11px] text-[#898989] border border-dashed border-[#c7c7c7] rounded-lg bg-white/50">
                    EMPTY LANE
                  </div>
                ) : (
                  lane.items.map((c) => {
                    const conf = getConf(c);
                    const blocked = c.report_status === 'BLOCKED_UNVERIFIED_CLAIMS';
                    const riskPct = Math.max(4, Math.min(100, Math.round(c.final_risk_score)));

                    return (
                      <div
                        key={c.case_id}
                        role="button"
                        tabIndex={0}
                        onClick={() => navigate(`/investigations/${c.case_id}`)}
                        onKeyDown={(e) => e.key === 'Enter' && navigate(`/investigations/${c.case_id}`)}
                        className="p-3.5 rounded-xl border border-[#dedede] bg-white hover:border-[#009bbe] hover:shadow-md transition-all cursor-pointer space-y-2.5"
                      >
                        <div className="flex items-center gap-3">
                          <ConfidenceRing percent={conf} size={44} strokeWidth={4.5} color={lane.ringColor} label="AI Confidence" />
                          <div className="min-w-0 flex-1">
                            <div className="font-display text-sm font-bold text-[#070707] truncate">
                              {c.subject_name || c.alert_id}
                            </div>
                            <div className="font-mono text-[10px] text-[#898989] truncate">{c.case_id}</div>
                          </div>
                        </div>

                        {/* Risk Bar */}
                        <div className="space-y-1">
                          <div className="flex justify-between font-mono text-[10px] font-bold uppercase text-[#696969]">
                            <span>RISK {Math.round(c.final_risk_score)}</span>
                            <span>{c.final_risk_band}</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-[#ebebeb] overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                riskPct >= 75 ? 'bg-[#e74a44]' : riskPct >= 50 ? 'bg-[#f59e0b]' : 'bg-[#15be74]'
                              }`}
                              style={{ width: `${riskPct}%` }}
                            />
                          </div>
                        </div>

                        {/* Badges */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <AiSourceBadge mode={c.ai_mode} />
                          <span
                            className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded-[5px] border ${
                              blocked
                                ? 'bg-[#ffece8] text-[#ba2c2a] border-[#ffccc4]'
                                : 'bg-[#15be74]/10 text-[#0d7a4a] border-[#15be74]/30'
                            }`}
                          >
                            {blocked ? '✕ BLOCKED' : `✓ ${c.verified_claims ?? 0}/${c.total_claims ?? 0}`}
                          </span>
                          {c.file_by_date && (
                            <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold px-2 py-0.5 rounded-[5px] bg-[#ffece8] text-[#ba2c2a] border border-[#ffccc4]">
                              <Clock className="h-2.5 w-2.5" />
                              {c.file_by_date.slice(5)}
                            </span>
                          )}
                        </div>

                        {/* Footer */}
                        <div className="flex items-center justify-between pt-2 border-t border-[#ebebeb]">
                          {c.analyst_review ? (
                            <span className="font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#15be74]/15 text-[#0d7a4a]">
                              {REVIEW_LABEL[c.analyst_review] ?? c.analyst_review}
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={offline || blocked || approvingId === c.case_id}
                              onClick={(e) => quickApprove(e, c)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[5px] bg-[#070707] text-white hover:bg-[#15be74] font-mono text-[10px] font-bold uppercase disabled:opacity-40 transition-colors"
                            >
                              <Check className="h-3 w-3" />
                              {approvingId === c.case_id ? '…' : 'Approve'}
                            </button>
                          )}
                          <span className="font-mono text-[10px] font-bold uppercase text-[#009bbe] inline-flex items-center gap-0.5">
                            Open <ChevronRight className="h-3 w-3" />
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          ))}
        </div>
      ) : (
        /* VIEW 2: COMPACT LIST */
        <div className="brutal-card overflow-hidden">
          {shown.length === 0 ? (
            <div className="p-10 text-center font-mono text-xs text-[#898989]">NO CASES MATCH FILTERS.</div>
          ) : (
            <ul className="divide-y divide-[#ebebeb]">
              {shown.map((c) => {
                const conf = getConf(c);
                const blocked = c.report_status === 'BLOCKED_UNVERIFIED_CLAIMS';
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => navigate(`/investigations/${c.case_id}`)}
                      className="w-full text-left px-5 py-3 bg-white hover:bg-[#f5f5f5] transition-colors flex items-center gap-4 group"
                    >
                      <ConfidenceRing percent={conf} size={38} strokeWidth={4} color="#009bbe" />
                      <div className="flex-1 min-w-0 flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-bold text-[#070707]">{c.subject_name || c.alert_id}</span>
                        <span className="font-mono text-[11px] text-[#898989]">{c.case_id}</span>
                        <FilingBadge decision={c.filing_decision} tier={c.filing_tier} />
                        <AiSourceBadge mode={c.ai_mode} />
                        {c.analyst_review ? (
                          <span className="font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#15be74]/15 text-[#0d7a4a]">
                            {REVIEW_LABEL[c.analyst_review] ?? c.analyst_review}
                          </span>
                        ) : (
                          <span className="font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#fff4ce] text-[#854d0e]">
                            NEEDS SIGN-OFF
                          </span>
                        )}
                      </div>
                      <div className="hidden sm:flex items-center gap-2 font-mono text-[11px] shrink-0">
                        <span className={`px-2 py-0.5 rounded font-bold ${blocked ? 'bg-[#ffece8] text-[#ba2c2a]' : 'bg-[#15be74]/15 text-[#0d7a4a]'}`}>
                          {blocked ? '✕ BLOCKED' : `✓ ${c.verified_claims ?? 0}/${c.total_claims ?? 0}`}
                        </span>
                        {c.file_by_date ? (
                          <span className="px-2 py-0.5 rounded bg-[#ffece8] text-[#ba2c2a] font-bold">{c.file_by_date}</span>
                        ) : (
                          <span className="text-[#898989]">{formatDateTime(c.created_at)}</span>
                        )}
                      </div>
                      <ChevronRight className="h-4 w-4 text-[#898989] group-hover:text-[#009bbe] shrink-0" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
