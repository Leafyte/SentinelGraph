import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RefreshCw, Search, ArrowRight, ShieldCheck, Database } from 'lucide-react';
import { apiClient } from '../api/client';
import { getDemoSession } from '../auth/demoAuth';
import { VerificationReviewSummary } from '../types';
import { DetectPriorityBadge, VerifyAssessmentBadge } from '../components/DetectPriorityBadge';

export const VerifyPage: React.FC = () => {
  const navigate = useNavigate();
  const session = getDemoSession();
  const isReadOnly = session?.role === 'Compliance Auditor';

  const [reviews, setReviews] = useState<VerificationReviewSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState('');
  const [assessmentFilter, setAssessmentFilter] = useState('');
  const [scopeFilter, setScopeFilter] = useState('');
  const [search, setSearch] = useState('');

  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.listVerificationReviews({
        workflow_status: statusFilter || undefined,
        assessment: assessmentFilter || undefined,
        dataset_scope: scopeFilter || undefined,
        limit: 100,
      });
      setReviews(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setReviews([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, assessmentFilter, scopeFilter]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const handleLoadDemo = async () => {
    setSeeding(true);
    setError(null);
    try {
      await apiClient.seedDetectValidationFixtures();
      await loadQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSeeding(false);
    }
  };

  const filtered = reviews.filter((r) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      r.verification_id.toLowerCase().includes(q) ||
      r.account_id.toLowerCase().includes(q) ||
      (r.assigned_investigator || '').toLowerCase().includes(q) ||
      (r.assessment || '').toLowerCase().includes(q) ||
      (r.case_id || '').toLowerCase().includes(q)
    );
  });

  const openCount = reviews.filter((r) => r.workflow_status !== 'REVIEW_COMPLETED').length;
  const completedCount = reviews.filter((r) => r.workflow_status === 'REVIEW_COMPLETED').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-[#dedede]">
        <div>
          <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-2.5 py-0.5 rounded-[5px] bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff] mb-1.5">
            SENTINELGRAPH VERIFY · EVIDENCE-BASED INVESTIGATION SUPPORT
          </span>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#070707]">SentinelGraph VERIFY</h1>
          <p className="font-mono text-xs text-[#696969] mt-0.5">
            Contextual evidence review queue · Original DETECT scores remain immutable for auditability
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/detect')}
            className="px-4 py-2 bg-[#e74a44] text-white rounded-[6px] font-mono text-xs font-bold uppercase hover:bg-[#ba2c2a] transition-colors inline-flex items-center gap-1.5"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Open DETECT Queue
          </button>
          {!isReadOnly && (
            <button
              type="button"
              onClick={handleLoadDemo}
              disabled={seeding}
              className="px-4 py-2 bg-[#009bbe] text-white rounded-[6px] font-mono text-xs font-bold uppercase hover:bg-[#007795] transition-colors inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              <Database className="h-3.5 w-3.5" />
              {seeding ? 'Loading…' : 'Load Synthetic Demo Reviews'}
            </button>
          )}
          <button
            type="button"
            onClick={loadQueue}
            disabled={loading}
            className="px-3.5 py-2 bg-white text-[#070707] border border-[#dedede] rounded-[6px] font-mono text-xs font-bold uppercase hover:border-[#009bbe] hover:text-[#007795] transition-colors inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-xl border border-[#ffccc4] bg-[#ffece8] text-[#920d13] font-mono text-xs flex items-center justify-between gap-3">
          <span>
            <strong>[UNAVAILABLE / ERROR]</strong> {error} (VERIFY never displays fabricated offline reviews.)
          </span>
          <button type="button" onClick={loadQueue} className="underline uppercase font-bold">
            Retry
          </button>
        </div>
      )}

      {/* Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="brutal-card p-4 border-t-4 border-t-[#102e44]">
          <div className="font-mono text-[10px] font-bold uppercase text-[#898989]">Total VERIFY Reviews</div>
          <div className="font-display text-2xl font-bold tabular-nums text-[#070707] mt-1">{total}</div>
        </div>
        <div className="brutal-card p-4 border-t-4 border-t-[#f59e0b]">
          <div className="font-mono text-[10px] font-bold uppercase text-[#898989]">In Progress / Open</div>
          <div className="font-display text-2xl font-bold tabular-nums text-[#b45309] mt-1">{openCount}</div>
        </div>
        <div className="rounded-2xl u21-dark-surface text-white p-4 shadow-md border-t-4 border-t-[#15be74]">
          <div className="font-mono text-[10px] font-bold uppercase text-white/70">Completed Assessments</div>
          <div className="font-display text-2xl font-bold tabular-nums text-[#15be74] mt-1">{completedCount}</div>
        </div>
      </section>

      {/* Queue Table */}
      <section className="brutal-card overflow-hidden">
        <div className="p-4 border-b border-[#ebebeb] bg-[#f5f5f5]/50 flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-[6px] border border-[#dedede] bg-white flex-1 min-w-[200px] focus-within:border-[#009bbe]">
            <Search className="h-3.5 w-3.5 text-[#898989] shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Verification ID, Account ID, Investigator, Case ID…"
              className="w-full bg-transparent font-mono text-xs text-[#070707] outline-none"
            />
          </div>
          <select
            aria-label="Filter by workflow status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs font-bold uppercase text-[#070707]"
          >
            <option value="">All Workflow Statuses</option>
            <option value="OPEN">OPEN</option>
            <option value="EVIDENCE_COLLECTION">EVIDENCE COLLECTION</option>
            <option value="UNDER_REVIEW">UNDER REVIEW</option>
            <option value="PENDING_INFORMATION">PENDING INFORMATION</option>
            <option value="REVIEW_COMPLETED">REVIEW COMPLETED</option>
          </select>
          <select
            aria-label="Filter by assessment"
            value={assessmentFilter}
            onChange={(e) => setAssessmentFilter(e.target.value)}
            className="px-3 py-1.5 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs font-bold uppercase text-[#070707]"
          >
            <option value="">All Assessments</option>
            <option value="LEGITIMATE_ACTIVITY_SUPPORTED">Legitimate Activity Supported</option>
            <option value="SUSPECTED_KNOWING_MULE_ACTIVITY">Suspected Knowing Mule</option>
            <option value="SUSPECTED_UNWITTING_MULE_ACTIVITY">Suspected Unwitting Mule</option>
            <option value="SUSPECTED_ACCOUNT_COMPROMISE">Suspected Account Compromise</option>
            <option value="INSUFFICIENT_EVIDENCE">Insufficient Evidence</option>
          </select>
          <select
            aria-label="Filter by dataset scope"
            value={scopeFilter}
            onChange={(e) => setScopeFilter(e.target.value)}
            className="px-3 py-1.5 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs font-bold uppercase text-[#070707]"
          >
            <option value="">All Scopes</option>
            <option value="ACTIVE_LEDGER">ACTIVE_LEDGER</option>
            <option value="DETECT_VALIDATION_V1">DETECT_VALIDATION_V1 [SYNTHETIC]</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="u21-dark-surface text-white font-mono text-[10px] uppercase tracking-wider">
              <tr>
                <th className="py-3 px-3">Account ID</th>
                <th className="py-3 px-2 text-right">Original DETECT Score</th>
                <th className="py-3 px-2">Investigation Priority</th>
                <th className="py-3 px-2">Review Status</th>
                <th className="py-3 px-2">Assigned Investigator</th>
                <th className="py-3 px-2">Available Evidence</th>
                <th className="py-3 px-2">Latest Assessment</th>
                <th className="py-3 px-3 text-right">Workspace</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ebebeb] font-mono text-xs">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-[#898989]">
                    Loading verification queue…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center space-y-2 text-[#696969]">
                    <div className="font-bold text-[#070707]">No VERIFY reviews found yet.</div>
                    <div className="text-[11px]">
                      Select an account in <strong>SentinelGraph DETECT</strong> and click <strong>Start Verification</strong>, or load the isolated synthetic demo reviews.
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr
                    key={r.verification_id}
                    onClick={() => navigate(`/verify/${r.verification_id}`)}
                    className="cursor-pointer hover:bg-[#f0fbfe]/60 transition-colors"
                  >
                    <td className="py-3 px-3">
                      <div className="font-bold text-[#070707]">{r.account_id}</div>
                      <div className="text-[10px] text-[#898989] flex items-center gap-1.5 mt-0.5">
                        <span>{r.verification_id}</span>
                        {r.is_synthetic && (
                          <span className="px-1.5 py-0.5 rounded-[5px] bg-[#fff4ce] text-[#854d0e] border border-[#fde68a] text-[9px] font-bold">
                            SYNTHETIC
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-2 text-right font-bold tabular-nums text-sm text-[#070707]">
                      {r.original_detect_score}
                    </td>
                    <td className="py-3 px-2">
                      <DetectPriorityBadge priority={r.original_detect_priority} size="sm" />
                    </td>
                    <td className="py-3 px-2">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-[5px] text-[10px] font-bold uppercase ${
                          r.workflow_status === 'REVIEW_COMPLETED'
                            ? 'bg-[#15be74]/15 text-[#0d7a4a]'
                            : 'bg-[#f5f5f5] text-[#4d4d4d] border border-[#dedede]'
                        }`}
                      >
                        {r.workflow_status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-2 text-[11px] text-[#4d4d4d]">{r.assigned_investigator || 'Unassigned'}</td>
                    <td className="py-3 px-2 text-[11px] text-[#070707]">
                      <div>{r.linked_evidence_count} vault file(s)</div>
                      <div className="text-[10px] text-[#898989]">
                        {r.checks_reviewed_count}/{r.total_checks_count} checks reviewed
                      </div>
                    </td>
                    <td className="py-3 px-2">
                      <VerifyAssessmentBadge assessment={r.assessment} />
                    </td>
                    <td className="py-3 px-3 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/verify/${r.verification_id}`);
                        }}
                        className="px-3 py-1.5 bg-[#070707] text-white rounded-[6px] text-[10px] font-bold uppercase hover:bg-[#009bbe] transition-colors inline-flex items-center gap-1"
                      >
                        Open <ArrowRight className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
