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
  headerBg: string;
  ringColor: string;
  items: InvestigationCaseSummary[];
}

/**
 * Visual-First AI Cases Board:
 * 4 Kanban Swimlanes (Tier 1 Urgent · Tier 2/3 Priority · No STR Memo · Signed Off)
 * with circular confidence rings, minimal pills, 1-click Approve, plus optional List view.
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

  // Group into 4 visual swimlanes
  const lanes: LaneDef[] = [
    {
      id: 'tier1',
      title: 'Tier 1 · Urgent STR',
      headerBg: 'bg-[#fce2e8]',
      ringColor: '#1f5757',
      items: shown.filter(
        (c) => !c.analyst_review && c.filing_decision === 'FILE_STR' && c.filing_tier === 'TIER_1_URGENT',
      ),
    },
    {
      id: 'tier23',
      title: 'Tier 2/3 · STR Queue',
      headerBg: 'bg-[#edcbf6]',
      ringColor: '#d8c7fa',
      items: shown.filter(
        (c) => !c.analyst_review && c.filing_decision === 'FILE_STR' && c.filing_tier !== 'TIER_1_URGENT',
      ),
    },
    {
      id: 'nofile',
      title: 'Auto-Close · No STR',
      headerBg: 'bg-[#d9f4cd]',
      ringColor: '#5cfbb0',
      items: shown.filter((c) => !c.analyst_review && c.filing_decision !== 'FILE_STR'),
    },
    {
      id: 'signed',
      title: 'Signed Off',
      headerBg: 'bg-[#c2ffe1]',
      ringColor: '#5cfbb0',
      items: shown.filter((c) => !!c.analyst_review),
    },
  ];

  const getConf = (c: InvestigationCaseSummary) =>
    c.ai_confidence !== undefined && c.ai_confidence !== null
      ? Math.round(c.ai_confidence * 100)
      : Math.round(c.final_risk_score);

  return (
    <div className="space-y-4">
      {/* Compact Visual Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b-2 border-dashed border-[#1f5757]">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-2xl font-bold uppercase tracking-tight">Cases</h1>
          <span className="px-3 py-0.5 rounded-full border-2 border-[#1f5757] bg-[#fce2e8] font-mono text-xs font-bold tabular-nums">
            {todo} TO REVIEW
          </span>
          <span className="px-3 py-0.5 rounded-full border-2 border-[#1f5757] bg-[#c2ffe1] font-mono text-xs font-bold tabular-nums">
            {cases.length - todo} DONE
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Board / List Toggle */}
          <div className="inline-flex rounded-full border-2 border-[#1f5757] bg-white p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('board')}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-full font-mono text-[11px] font-bold uppercase transition-colors ${
                viewMode === 'board' ? 'bg-[#1f5757] text-[#5cfbb0]' : 'text-[#1f5757]'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" /> Lanes
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-full font-mono text-[11px] font-bold uppercase transition-colors ${
                viewMode === 'list' ? 'bg-[#1f5757] text-[#5cfbb0]' : 'text-[#1f5757]'
              }`}
            >
              <List className="h-3.5 w-3.5" /> List
            </button>
          </div>

          <button
            type="button"
            onClick={handleAutoInvestigate}
            disabled={autoRunning || offline}
            className="px-4 py-1.5 bg-[#5cfbb0] text-[#1f5757] font-mono text-xs font-bold uppercase brutal-btn hover:bg-[#c2ffe1] disabled:opacity-40 inline-flex items-center gap-1.5"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {autoRunning ? 'Queueing…' : 'Auto-run AI'}
          </button>

          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="p-2 bg-white text-[#1f5757] brutal-btn hover:bg-[#c2f6ff]"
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
              className="px-4 py-1.5 bg-[#1f5757] text-[#5cfbb0] font-mono text-xs font-bold uppercase brutal-btn hover:bg-[#5cfbb0] hover:text-[#1f5757] inline-flex items-center gap-1.5"
            >
              <span>Review next</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Queue Pill Strip */}
      {queueStatus && (queueStatus.active_total > 0 || queueStatus.completed > 0 || queueStatus.failed > 0) && (
        <div className="px-4 py-2 rounded-full border-2 border-[#1f5757] bg-[#c2ffe1]/75 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
          <span className="font-bold uppercase">AI QUEUE</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="px-2.5 py-0.5 rounded-full border border-[#1f5757] bg-[#c2f6ff]">
              RUN {queueStatus.running}
            </span>
            <span className="px-2.5 py-0.5 rounded-full border border-[#1f5757] bg-[#d8c7fa]">
              WAIT {queueStatus.queued}
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-[#1f5757] text-[#5cfbb0] font-bold">
              DONE {queueStatus.completed}
            </span>
          </div>
        </div>
      )}

      {notice && (
        <div className="px-4 py-2 rounded-full border-2 border-[#1f5757] bg-[#c2f6ff]/70 font-mono text-xs">
          {notice}
        </div>
      )}

      {error && (
        <div className="px-4 py-2 rounded-full border-2 border-[#1f5757] bg-[#fce2e8] font-mono text-xs flex items-center justify-between gap-3">
          <span>[ERROR] {error}</span>
          <button type="button" onClick={load} className="px-3 py-0.5 rounded-full bg-[#1f5757] text-white font-bold uppercase">
            Retry
          </button>
        </div>
      )}

      {/* Slim Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-[200px] relative">
          <Search className="h-3.5 w-3.5 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search customer or case ID…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-4 py-2 rounded-full bg-white border-2 border-[#1f5757] font-mono text-xs focus:outline-none focus:shadow-brutal-sm"
          />
        </div>
        <select
          aria-label="Filter by recommendation"
          value={decisionFilter}
          onChange={(e) => setDecisionFilter(e.target.value)}
          className="px-3.5 py-2 rounded-full bg-white border-2 border-[#1f5757] font-mono text-xs font-bold uppercase"
        >
          <option value="">All decisions</option>
          <option value="FILE_STR">File STR</option>
          <option value="NO_FILE">No STR</option>
        </select>
        <select
          aria-label="Filter by risk band"
          value={riskFilter}
          onChange={(e) => setRiskFilter(e.target.value)}
          className="px-3.5 py-2 rounded-full bg-white border-2 border-[#1f5757] font-mono text-xs font-bold uppercase"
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
          className="px-3.5 py-2 rounded-full bg-white border-2 border-[#1f5757] font-mono text-xs font-bold uppercase"
        >
          <option value="">All states</option>
          <option value="todo">Needs sign-off</option>
          <option value="done">Signed off</option>
        </select>
      </div>

      {/* VIEW 1: 4-LANE KANBAN BOARD */}
      {loading ? (
        <div className="p-12 text-center font-mono text-xs brutal-card">LOADING LANES…</div>
      ) : viewMode === 'board' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
          {lanes.map((lane) => (
            <section
              key={lane.id}
              className="rounded-3xl border-2 border-[#1f5757] bg-white/75 shadow-brutal overflow-hidden flex flex-col max-h-[75vh]"
            >
              {/* Lane Header */}
              <div className={`px-4 py-3 border-b-2 border-[#1f5757] ${lane.headerBg} flex items-center justify-between gap-2`}>
                <h2 className="font-display text-xs font-bold uppercase tracking-wide">{lane.title}</h2>
                <span className="h-6 min-w-[24px] px-2 rounded-full bg-[#1f5757] text-[#5cfbb0] font-mono text-[11px] font-bold tabular-nums flex items-center justify-center">
                  {lane.items.length}
                </span>
              </div>

              {/* Lane Cards */}
              <div className="p-3 space-y-3 overflow-y-auto flex-1">
                {lane.items.length === 0 ? (
                  <div className="p-6 text-center font-mono text-[11px] opacity-60 border-2 border-dashed border-[#1f5757]/40 rounded-2xl">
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
                        className="p-3.5 rounded-2xl border-2 border-[#1f5757] bg-white hover:bg-[#c2f6ff]/30 hover:-translate-y-0.5 shadow-brutal-sm transition-all cursor-pointer space-y-2.5"
                      >
                        {/* Top: Confidence Ring + Name */}
                        <div className="flex items-center gap-3">
                          <ConfidenceRing percent={conf} size={46} strokeWidth={5} color={lane.ringColor} label="AI Confidence" />
                          <div className="min-w-0 flex-1">
                            <div className="font-display text-sm font-bold truncate">
                              {c.subject_name || c.alert_id}
                            </div>
                            <div className="font-mono text-[10px] opacity-75 truncate">{c.case_id}</div>
                          </div>
                        </div>

                        {/* Visual Risk Meter Bar */}
                        <div className="space-y-1">
                          <div className="flex justify-between font-mono text-[10px] font-bold uppercase">
                            <span>RISK {Math.round(c.final_risk_score)}</span>
                            <span>{c.final_risk_band}</span>
                          </div>
                          <div className="h-2 w-full rounded-full border border-[#1f5757] bg-[#f0f4ff] overflow-hidden">
                            <div
                              className={`h-full ${
                                riskPct >= 75
                                  ? 'bg-[#fce2e8]'
                                  : riskPct >= 50
                                    ? 'bg-[#edcbf6]'
                                    : 'bg-[#5cfbb0]'
                              }`}
                              style={{ width: `${riskPct}%` }}
                            />
                          </div>
                        </div>

                        {/* Compact Badges Row */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <AiSourceBadge mode={c.ai_mode} />
                          <span
                            className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded-full border border-[#1f5757] ${
                              blocked ? 'bg-[#fce2e8]' : 'bg-[#c2ffe1]'
                            }`}
                          >
                            {blocked ? '✕ BLOCKED' : `✓ ${c.verified_claims ?? 0}/${c.total_claims ?? 0}`}
                          </span>
                          {c.file_by_date && (
                            <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold px-2 py-0.5 rounded-full border border-[#1f5757] bg-[#fce2e8]">
                              <Clock className="h-2.5 w-2.5" />
                              {c.file_by_date.slice(5)}
                            </span>
                          )}
                        </div>

                        {/* Card Footer Action */}
                        <div className="flex items-center justify-between pt-1.5 border-t border-dashed border-[#1f5757]/50">
                          {c.analyst_review ? (
                            <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-[#d9f4cd] border border-[#1f5757]">
                              {REVIEW_LABEL[c.analyst_review] ?? c.analyst_review}
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={offline || blocked || approvingId === c.case_id}
                              onClick={(e) => quickApprove(e, c)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border-2 border-[#1f5757] bg-[#5cfbb0] hover:bg-[#1f5757] hover:text-[#5cfbb0] font-mono text-[10px] font-bold uppercase disabled:opacity-40 transition-colors"
                            >
                              <Check className="h-3 w-3" />
                              {approvingId === c.case_id ? '…' : 'Approve'}
                            </button>
                          )}
                          <span className="font-mono text-[10px] font-bold uppercase inline-flex items-center gap-0.5">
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
        /* VIEW 2: COMPACT LIST VIEW */
        <div className="brutal-card overflow-hidden">
          {shown.length === 0 ? (
            <div className="p-10 text-center font-mono text-xs">NO CASES MATCH FILTERS.</div>
          ) : (
            <ul className="divide-y-2 divide-[#1f5757]">
              {shown.map((c) => {
                const conf = getConf(c);
                const blocked = c.report_status === 'BLOCKED_UNVERIFIED_CLAIMS';
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => navigate(`/investigations/${c.case_id}`)}
                      className="w-full text-left px-5 py-3 bg-white/90 hover:bg-[#c2f6ff]/45 transition-colors flex items-center gap-4 group"
                    >
                      <ConfidenceRing percent={conf} size={40} strokeWidth={4} color="#5cfbb0" />
                      <div className="flex-1 min-w-0 flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-bold">{c.subject_name || c.alert_id}</span>
                        <span className="font-mono text-[11px] opacity-75">{c.case_id}</span>
                        <FilingBadge decision={c.filing_decision} tier={c.filing_tier} />
                        <AiSourceBadge mode={c.ai_mode} />
                        {c.analyst_review ? (
                          <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border border-[#1f5757] bg-[#d9f4cd]">
                            {REVIEW_LABEL[c.analyst_review] ?? c.analyst_review}
                          </span>
                        ) : (
                          <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border border-dashed border-[#1f5757] bg-[#e2cbf6]">
                            NEEDS SIGN-OFF
                          </span>
                        )}
                      </div>
                      <div className="hidden sm:flex items-center gap-2 font-mono text-[11px] shrink-0">
                        <span className={`px-2.5 py-0.5 rounded-full border border-[#1f5757] font-bold ${blocked ? 'bg-[#fce2e8]' : 'bg-[#c2ffe1]'}`}>
                          {blocked ? '✕ BLOCKED' : `✓ ${c.verified_claims ?? 0}/${c.total_claims ?? 0}`}
                        </span>
                        {c.file_by_date ? (
                          <span className="px-2.5 py-0.5 rounded-full border border-[#1f5757] bg-[#fce2e8] font-bold">
                            {c.file_by_date}
                          </span>
                        ) : (
                          <span className="opacity-75">{formatDateTime(c.created_at)}</span>
                        )}
                      </div>
                      <span className="h-7 w-7 rounded-full border-2 border-[#1f5757] bg-[#c2cdff] group-hover:bg-[#5cfbb0] flex items-center justify-center shrink-0">
                        <ChevronRight className="h-3.5 w-3.5" />
                      </span>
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
