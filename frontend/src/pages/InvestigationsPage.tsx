import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, ChevronRight, RefreshCw, ArrowRight, Sparkles, Clock } from 'lucide-react';
import { apiClient, isOffline, subscribeOffline } from '../api/client';
import { AutoQueueStatus, InvestigationCaseSummary } from '../types';
import { FilingBadge } from '../components/FilingBadge';
import { AiSourceBadge } from '../components/AiSourceBadge';
import { REVIEW_LABEL, byReviewOrder, formatDateTime } from '../labels';

/**
 * AI-First Cases Inbox:
 * Shows ONLY AI-completed cases, sorted most urgent first, with recommendation, tier,
 * AI confidence, "X/Y facts verified", "file by" date (7 working days), and AI provenance.
 */
export const InvestigationsPage: React.FC = () => {
  const navigate = useNavigate();
  const [cases, setCases] = useState<InvestigationCaseSummary[]>([]);
  const [queueStatus, setQueueStatus] = useState<AutoQueueStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [autoRunning, setAutoRunning] = useState(false);
  const [offline, setOffline] = useState(isOffline());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [decisionFilter, setDecisionFilter] = useState('');
  const [reviewFilter, setReviewFilter] = useState('');
  const [riskFilter, setRiskFilter] = useState('');
  const [sortBy, setSortBy] = useState('urgency');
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

  // Poll queue status lightly while background AI jobs are running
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
          ? `Queued ${res.enqueued_count} pending alert(s) for background AI investigation (concurrency cap: ${res.queue.concurrency_limit}).`
          : 'No uninvestigated pending/triaged alerts waiting in the queue.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAutoRunning(false);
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
        [c.subject_name, c.case_id, c.alert_id, c.headline].some((v) =>
          (v || '').toLowerCase().includes(q),
        ),
    )
    .sort((a, b) =>
      sortBy === 'oldest'
        ? a.created_at.localeCompare(b.created_at)
        : sortBy === 'risk'
          ? b.final_risk_score - a.final_risk_score
          : sortBy === 'newest'
            ? b.created_at.localeCompare(a.created_at)
            : byReviewOrder(a, b),
    );

  const todo = cases.filter((c) => !c.analyst_review).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b-2 border-dashed border-black">
        <div>
          <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-3 py-0.5 rounded-full border-2 border-black bg-white mb-1.5">
            AI-COMPLETED REVIEW INBOX · HUMAN SIGN-OFF ONLY
          </span>
          <h1 className="font-display text-2xl font-bold uppercase tracking-tight">Cases</h1>
          <p className="font-mono text-xs mt-1">
            {todo} AI-COMPLETED CASE{todo === 1 ? '' : 'S'} AWAITING APPROVE / DISAGREE · MOST URGENT FIRST
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleAutoInvestigate}
            disabled={autoRunning || offline}
            title={offline ? 'Unavailable offline' : 'Queue pending alerts for background AI investigation'}
            className="px-4 py-2 bg-[#5cfbb0] text-[#1f5757] font-mono text-xs font-bold uppercase brutal-btn hover:bg-[#c2ffe1] disabled:opacity-40 inline-flex items-center gap-1.5"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {autoRunning ? 'Queueing…' : 'Auto-investigate alerts'}
          </button>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="px-4 py-2 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {todo > 0 && (
            <button
              type="button"
              onClick={() => {
                const first = [...cases].sort(byReviewOrder)[0];
                if (first) navigate(`/investigations/${first.case_id}`);
              }}
              className="px-5 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black inline-flex items-center gap-1.5"
            >
              <span>Start reviewing ({todo})</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Background Queue Strip */}
      {queueStatus && (queueStatus.active_total > 0 || queueStatus.completed > 0 || queueStatus.failed > 0) && (
        <div className="px-5 py-3 rounded-3xl border-2 border-[#1f5757] shadow-brutal-sm bg-[#c2ffe1]/70 flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
          <span className="font-bold uppercase">
            BACKGROUND AI QUEUE (MAX {queueStatus.concurrency_limit} CONCURRENT):
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full border border-[#1f5757] bg-[#c2f6ff]">
              RUNNING: {queueStatus.running}
            </span>
            <span className="px-2.5 py-0.5 rounded-full border border-[#1f5757] bg-[#d8c7fa]">
              QUEUED: {queueStatus.queued}
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-[#1f5757] text-[#5cfbb0] font-bold">
              COMPLETED: {queueStatus.completed}
            </span>
            {queueStatus.failed > 0 && (
              <span className="px-2.5 py-0.5 rounded-full border-2 border-dashed border-[#1f5757] bg-[#fce2e8]">
                FAILED: {queueStatus.failed}
              </span>
            )}
          </div>
        </div>
      )}

      {notice && (
        <div className="px-5 py-3 rounded-2xl border-2 border-black bg-white font-mono text-xs">
          [QUEUE] {notice}
        </div>
      )}

      {error && (
        <div className="px-5 py-3 rounded-full border-2 border-black bg-black text-white font-mono text-xs flex items-center justify-between gap-3">
          <span>[ERROR] Could not load cases: {error}</span>
          <button
            type="button"
            onClick={load}
            className="px-3.5 py-1 rounded-full border border-white bg-white text-black font-bold uppercase"
          >
            Retry
          </button>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex-1 min-w-[220px] relative">
          <Search className="h-4 w-4 text-black absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Filter by customer, case ID, alert ID, or finding…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs text-black focus:outline-none focus:shadow-brutal-sm"
          />
        </div>
        <select
          aria-label="Filter by recommendation"
          value={decisionFilter}
          onChange={(e) => setDecisionFilter(e.target.value)}
          className="px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs font-bold uppercase text-black"
        >
          <option value="">All recommendations</option>
          <option value="FILE_STR">File STR</option>
          <option value="NO_FILE">Do not file (memo)</option>
        </select>
        <select
          aria-label="Filter by risk band"
          value={riskFilter}
          onChange={(e) => setRiskFilter(e.target.value)}
          className="px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs font-bold uppercase"
        >
          <option value="">All risk bands</option>
          <option value="CRITICAL">Critical</option>
          <option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
        </select>
        <select
          aria-label="Sort cases"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          className="px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs font-bold uppercase"
        >
          <option value="urgency">Most urgent first</option>
          <option value="risk">Highest risk score</option>
          <option value="newest">Newest</option>
          <option value="oldest">Oldest</option>
        </select>
        <select
          aria-label="Filter by review status"
          value={reviewFilter}
          onChange={(e) => setReviewFilter(e.target.value)}
          className="px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs font-bold uppercase text-black"
        >
          <option value="">All review states</option>
          <option value="todo">Needs sign-off</option>
          <option value="done">Reviewed</option>
        </select>
      </div>

      {/* AI-Completed Cases List */}
      <div className="brutal-card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center font-mono text-xs">LOADING AI-COMPLETED CASES…</div>
        ) : shown.length === 0 ? (
          <div className="p-10 text-center font-mono text-xs space-y-3">
            <p>
              {cases.length === 0
                ? 'NO AI-COMPLETED CASES YET. CLICK "AUTO-INVESTIGATE ALERTS" OR START ONE FROM ALERTS.'
                : 'NO COMPLETED CASES MATCH THE ACTIVE FILTERS.'}
            </p>
          </div>
        ) : (
          <ul className="divide-y-2 divide-black">
            {shown.map((c) => {
              const blocked = c.report_status === 'BLOCKED_UNVERIFIED_CLAIMS';
              const confPct =
                c.ai_confidence !== undefined && c.ai_confidence !== null
                  ? `${Math.round(c.ai_confidence * 100)}%`
                  : `${Math.round(c.final_risk_score)}%`;
              const verifiedText =
                c.total_claims && c.total_claims > 0
                  ? `${c.verified_claims ?? 0}/${c.total_claims} facts verified`
                  : blocked
                    ? 'Unverified claims'
                    : 'Facts verified';

              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/investigations/${c.case_id}`)}
                    className="w-full text-left px-6 py-4 bg-white/90 hover:bg-[#c2f6ff]/45 transition-colors flex items-center gap-4 group"
                  >
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-bold">{c.subject_name || c.alert_id}</span>
                        <span className="font-mono text-[11px] opacity-80">{c.case_id}</span>
                        <FilingBadge decision={c.filing_decision} tier={c.filing_tier} />
                        <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border-2 border-[#1f5757] bg-[#c2dcff] text-[#1f5757] tabular-nums">
                          AI CONF {confPct}
                        </span>
                        <AiSourceBadge mode={c.ai_mode} />
                        {c.analyst_review ? (
                          <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border-2 border-[#1f5757] bg-[#d9f4cd] text-[#1f5757]">
                            {REVIEW_LABEL[c.analyst_review] ?? c.analyst_review}
                          </span>
                        ) : (
                          <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border-2 border-dashed border-[#1f5757] bg-[#e2cbf6] text-[#1f5757]">
                            NEEDS SIGN-OFF
                          </span>
                        )}
                      </div>
                      <p className="text-xs truncate opacity-90">
                        {c.headline || 'No summary headline recorded.'}
                      </p>
                    </div>

                    <div className="hidden sm:flex flex-col items-end gap-1.5 font-mono text-[11px] shrink-0">
                      <span
                        className={`font-bold uppercase px-2.5 py-0.5 rounded-full border border-[#1f5757] ${
                          blocked ? 'bg-[#fce2e8]' : 'bg-[#c2ffe1]'
                        }`}
                      >
                        {blocked ? `[!] ${verifiedText}` : `[✓] ${verifiedText}`}
                      </span>
                      {c.file_by_date ? (
                        <span className="inline-flex items-center gap-1 font-bold tabular-nums px-2.5 py-0.5 rounded-full border border-[#1f5757] bg-[#fce2e8]">
                          <Clock className="h-3 w-3" />
                          FILE BY {c.file_by_date}
                        </span>
                      ) : (
                        <span className="tabular-nums opacity-80">{formatDateTime(c.created_at)}</span>
                      )}
                    </div>
                    <span className="h-8 w-8 rounded-full border-2 border-[#1f5757] bg-[#c2cdff] group-hover:bg-[#5cfbb0] flex items-center justify-center shrink-0 transition-colors">
                      <ChevronRight className="h-4 w-4" />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};
