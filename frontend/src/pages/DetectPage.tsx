import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  AlertTriangle,
  Database,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { getDemoSession } from '../auth/demoAuth';
import { DetectAccountDetail, DetectAccountSummary, DetectSummary } from '../types';
import { DetectPriorityBadge, DetectRuleStatusPill, VerifyAssessmentBadge } from '../components/DetectPriorityBadge';

export const DetectPage: React.FC = () => {
  const navigate = useNavigate();
  const session = getDemoSession();
  const isReadOnly = session?.role === 'Compliance Auditor';

  const [datasetScope, setDatasetScope] = useState<string>('ACTIVE_LEDGER');
  const [summary, setSummary] = useState<DetectSummary | null>(null);
  const [accounts, setAccounts] = useState<DetectAccountSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<DetectAccountDetail | null>(null);
  const [timeline, setTimeline] = useState<any[]>([]);

  // Filters, sorting, pagination
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [sufficiencyFilter, setSufficiencyFilter] = useState('');
  const [ruleFilter, setRuleFilter] = useState('');
  const [sortBy, setSortBy] = useState('total_score');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(0);
  const pageSize = 15;

  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [startingVerify, setStartingVerify] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sumData, accData] = await Promise.all([
        apiClient.getDetectSummary(datasetScope),
        apiClient.getDetectAccounts({
          dataset_scope: datasetScope,
          search: search.trim() || undefined,
          priority: priorityFilter || undefined,
          data_sufficiency: sufficiencyFilter || undefined,
          rule_matched: ruleFilter || undefined,
          sort_by: sortBy,
          sort_dir: sortDir,
          limit: pageSize,
          offset: page * pageSize,
        }),
      ]);
      setSummary(sumData);
      setAccounts(accData.items);
      setTotal(accData.total);
      if (accData.items.length > 0 && (!selectedId || !accData.items.some((a) => a.account_id === selectedId))) {
        setSelectedId(accData.items[0].account_id);
      } else if (accData.items.length === 0) {
        setSelectedId(null);
        setDetail(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSummary(null);
      setAccounts([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [datasetScope, search, priorityFilter, sufficiencyFilter, ruleFilter, sortBy, sortDir, page]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setTimeline([]);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    Promise.all([
      apiClient.getDetectAccountDetail(selectedId, datasetScope),
      apiClient.getTimeline({ account_id: selectedId }).catch(() => ({ events: [] })),
    ])
      .then(([det, tl]) => {
        if (cancelled) return;
        setDetail(det);
        setTimeline((tl?.events || []).slice(0, 12));
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, datasetScope]);

  const handleReEvaluate = async () => {
    setRunning(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.runDetectEvaluation({ dataset_scope: datasetScope });
      setNotice(
        `Evaluated ${res.accounts_evaluated} accounts under ${res.rule_config_version} (${res.priority_counts.HIGH} HIGH, ${res.priority_counts.MEDIUM} MEDIUM, ${res.priority_counts.LOW} LOW).`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const handleSeedValidation = async () => {
    setSeeding(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.seedDetectValidationFixtures();
      setDatasetScope('DETECT_VALIDATION_V1');
      setPage(0);
      setNotice(
        `Loaded isolated synthetic validation dataset (${res.dataset_scope}): Scenarios A–H verified (${res.scenario_checks.filter((s: any) => s.matched).length}/8 exact matches) + ${res.seeded_verification_reviews.length} synthetic VERIFY demo reviews.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSeeding(false);
    }
  };

  const handleStartVerification = async (acc: DetectAccountSummary | DetectAccountDetail) => {
    if (acc.verification_id && acc.verification_status && acc.verification_status !== 'REVIEW_COMPLETED') {
      navigate(`/verify/${acc.verification_id}`);
      return;
    }
    if (isReadOnly) {
      if (acc.verification_id) {
        navigate(`/verify/${acc.verification_id}`);
      } else {
        setError('Read-only reviewers cannot create new verification reviews.');
      }
      return;
    }
    setStartingVerify(true);
    setError(null);
    try {
      const created = await apiClient.createVerificationReview({
        account_id: acc.account_id,
        detect_evaluation_id: acc.evaluation_id,
        dataset_scope: acc.dataset_scope,
        get_or_create: true,
      });
      navigate(`/verify/${created.verification_id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStartingVerify(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const scopes = summary?.available_scopes || ['ACTIVE_LEDGER', 'DETECT_VALIDATION_V1'];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-[#dedede]">
        <div>
          <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-2.5 py-0.5 rounded-[5px] bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff] mb-1.5">
            SENTINELGRAPH DETECT · DETERMINISTIC 4-RULE TRIAGE ({summary?.rule_config_version || 'DETECT_V1.0'})
          </span>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#070707]">SentinelGraph DETECT</h1>
          <p className="font-mono text-xs text-[#696969] mt-0.5">
            Investigation priority scoring (40 / 35 / 15 / 10) · Separate from AML Risk &amp; ML Anomaly scores
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Dataset scope"
            value={datasetScope}
            onChange={(e) => {
              setDatasetScope(e.target.value);
              setPage(0);
              setSelectedId(null);
            }}
            className="px-3.5 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs font-bold uppercase text-[#070707]"
          >
            {scopes.map((sc) => (
              <option key={sc} value={sc}>
                {sc === 'DETECT_VALIDATION_V1' ? `${sc} [SYNTHETIC VALIDATION]` : sc}
              </option>
            ))}
          </select>

          {!isReadOnly && (
            <>
              <button
                type="button"
                onClick={handleReEvaluate}
                disabled={running}
                className="px-4 py-2 bg-[#e74a44] text-white rounded-[6px] font-mono text-xs font-bold uppercase hover:bg-[#ba2c2a] transition-colors inline-flex items-center gap-1.5 disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5" />
                {running ? 'Evaluating…' : 'Run Evaluation'}
              </button>
              <button
                type="button"
                onClick={handleSeedValidation}
                disabled={seeding}
                className="px-4 py-2 bg-[#009bbe] text-white rounded-[6px] font-mono text-xs font-bold uppercase hover:bg-[#007795] transition-colors inline-flex items-center gap-1.5 disabled:opacity-40"
                title="Load isolated synthetic Scenarios A–H without modifying active ledger"
              >
                <Database className="h-3.5 w-3.5" />
                {seeding ? 'Loading…' : 'Load Validation Suite (A–H)'}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="px-3.5 py-2 bg-white text-[#070707] border border-[#dedede] rounded-[6px] font-mono text-xs font-bold uppercase hover:border-[#009bbe] hover:text-[#007795] transition-colors inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Synthetic Dataset Banner */}
      {summary?.is_synthetic && (
        <div className="px-4 py-3 rounded-xl border border-[#fde68a] bg-[#fff4ce] text-[#854d0e] font-mono text-xs flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            <strong>[SYNTHETIC DATASET — {summary.dataset_scope}]</strong> Demonstration/validation records only. DETECT scores identify investigation priority and are never proof of wrongdoing.
          </span>
        </div>
      )}

      {notice && (
        <div className="px-4 py-3 rounded-xl border border-[#15be74]/40 bg-[#15be74]/10 text-[#0d7a4a] font-mono text-xs">
          <strong>[OK]</strong> {notice}
        </div>
      )}

      {error && (
        <div className="px-4 py-3 rounded-xl border border-[#ffccc4] bg-[#ffece8] text-[#920d13] font-mono text-xs flex items-center justify-between gap-3">
          <span>
            <strong>[UNAVAILABLE / ERROR]</strong> {error} (DETECT never displays fabricated offline scores.)
          </span>
          <button type="button" onClick={loadData} className="underline uppercase font-bold shrink-0">
            Retry
          </button>
        </div>
      )}

      {/* A. OVERVIEW METRICS */}
      {summary && (
        <section className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
          <div className="brutal-card p-4 border-t-4 border-t-[#102e44]">
            <div className="font-mono text-[10px] font-bold uppercase text-[#898989]">Evaluated</div>
            <div className="font-display text-2xl font-bold tabular-nums text-[#070707] mt-1">
              {summary.accounts_evaluated}
            </div>
          </div>
          <div className="rounded-2xl u21-dark-surface text-white p-4 shadow-md border-t-4 border-t-[#e74a44]">
            <div className="font-mono text-[10px] font-bold uppercase text-white/70">High (65–100)</div>
            <div className="font-display text-2xl font-bold tabular-nums text-[#ff6158] mt-1">
              {summary.high_priority_accounts}
            </div>
          </div>
          <div className="brutal-card p-4 border-t-4 border-t-[#f59e0b]">
            <div className="font-mono text-[10px] font-bold uppercase text-[#898989]">Medium (35–64)</div>
            <div className="font-display text-2xl font-bold tabular-nums text-[#b45309] mt-1">
              {summary.medium_priority_accounts}
            </div>
          </div>
          <div className="brutal-card p-4 border-t-4 border-t-[#15be74]">
            <div className="font-mono text-[10px] font-bold uppercase text-[#898989]">Low (0–34)</div>
            <div className="font-display text-2xl font-bold tabular-nums text-[#0d7a4a] mt-1">
              {summary.low_priority_accounts}
            </div>
          </div>
          <div className="brutal-card p-4 border-t-4 border-t-[#d4d4d4]">
            <div className="font-mono text-[10px] font-bold uppercase text-[#898989]">Insuff. Evidence</div>
            <div className="font-display text-2xl font-bold tabular-nums text-[#4d4d4d] mt-1">
              {summary.accounts_with_insufficient_evidence}
            </div>
          </div>
          <div className="brutal-card p-4 border-t-4 border-t-[#d4d4d4]">
            <div className="font-mono text-[10px] font-bold uppercase text-[#898989]">Insuff. History</div>
            <div className="font-display text-2xl font-bold tabular-nums text-[#4d4d4d] mt-1">
              {summary.accounts_with_insufficient_history}
            </div>
          </div>
          <div className="brutal-card p-4 border-t-4 border-t-[#009bbe]">
            <div className="font-mono text-[10px] font-bold uppercase text-[#898989]">IST Coverage</div>
            <div className="font-display text-lg font-bold tabular-nums text-[#007795] mt-1">
              {summary.dataset_coverage.complete_covered_ist_days} day(s)
            </div>
            <div className="font-mono text-[10px] text-[#696969] mt-0.5 truncate" title={summary.evaluated_at || ''}>
              {summary.dataset_coverage.distinct_authoritative_complaints} auth complaint(s)
            </div>
          </div>
        </section>
      )}

      {/* Coverage & Score Separation Bar */}
      {summary && (
        <div className="px-4 py-2.5 rounded-xl border border-[#b1f8ff] bg-[#f0fbfe] text-[#005870] font-mono text-[11px] flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>SOURCE:</strong> {summary.score_source} · <strong>EVALUATED:</strong>{' '}
            {summary.evaluated_at ? new Date(summary.evaluated_at).toLocaleString() : 'Not evaluated'}
          </span>
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="px-2 py-0.5 rounded-[5px] bg-white border border-[#b1f8ff] font-bold">Complaint +40</span>
            <span className="px-2 py-0.5 rounded-[5px] bg-white border border-[#b1f8ff] font-bold">Rapid +35</span>
            <span className="px-2 py-0.5 rounded-[5px] bg-white border border-[#b1f8ff] font-bold">Freq +15</span>
            <span className="px-2 py-0.5 rounded-[5px] bg-white border border-[#b1f8ff] font-bold">Multi-Sender +10</span>
            <span className="text-[#696969]">Vol/Registry = 0</span>
          </span>
        </div>
      )}

      {/* B. ACCOUNT TABLE */}
      <section className="brutal-card overflow-hidden">
        <div className="p-4 border-b border-[#ebebeb] bg-[#f5f5f5]/50 flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-[6px] border border-[#dedede] bg-white flex-1 min-w-[200px] focus-within:border-[#009bbe]">
            <Search className="h-3.5 w-3.5 text-[#898989] shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              placeholder="Search Account ID, holder, customer ID…"
              className="w-full bg-transparent font-mono text-xs text-[#070707] outline-none"
            />
          </div>
          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => {
              setPriorityFilter(e.target.value);
              setPage(0);
            }}
            className="px-3 py-1.5 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs font-bold uppercase text-[#070707]"
          >
            <option value="">All Priorities</option>
            <option value="HIGH">HIGH (65–100)</option>
            <option value="MEDIUM">MEDIUM (35–64)</option>
            <option value="LOW">LOW (0–34)</option>
          </select>
          <select
            aria-label="Filter by rule matched"
            value={ruleFilter}
            onChange={(e) => {
              setRuleFilter(e.target.value);
              setPage(0);
            }}
            className="px-3 py-1.5 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs font-bold uppercase text-[#070707]"
          >
            <option value="">All Rules</option>
            <option value="COMPLAINT_CONVERGENCE">Complaint Convergence (+40)</option>
            <option value="RAPID_OUTFLOW">Rapid Outflow (+35)</option>
            <option value="FREQUENCY_SPIKE">Frequency Spike (+15)</option>
            <option value="MULTI_SENDER_OUTFLOW">Multi-Sender Outflow (+10)</option>
          </select>
          <select
            aria-label="Filter by data sufficiency"
            value={sufficiencyFilter}
            onChange={(e) => {
              setSufficiencyFilter(e.target.value);
              setPage(0);
            }}
            className="px-3 py-1.5 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs font-bold uppercase text-[#070707]"
          >
            <option value="">All Data Sufficiency</option>
            <option value="COMPLETE">Complete</option>
            <option value="INSUFFICIENT_EVIDENCE">Insufficient Evidence</option>
            <option value="INSUFFICIENT_HISTORY">Insufficient History</option>
            <option value="INSUFFICIENT_DATA">Insufficient Data</option>
          </select>
          <select
            aria-label="Sort by"
            value={`${sortBy}:${sortDir}`}
            onChange={(e) => {
              const [sb, sd] = e.target.value.split(':');
              setSortBy(sb);
              setSortDir(sd as 'asc' | 'desc');
            }}
            className="px-3 py-1.5 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs font-bold uppercase text-[#070707]"
          >
            <option value="total_score:desc">Score (High → Low)</option>
            <option value="total_score:asc">Score (Low → High)</option>
            <option value="account_id:asc">Account ID (A → Z)</option>
            <option value="priority_band:desc">Priority (High → Low)</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="u21-dark-surface text-white font-mono text-[10px] uppercase tracking-wider">
              <tr>
                <th className="py-3 px-3">Account ID</th>
                <th className="py-3 px-2">Type</th>
                <th className="py-3 px-2 text-right">DETECT Score</th>
                <th className="py-3 px-2">Priority</th>
                <th className="py-3 px-2">Complaint (+40)</th>
                <th className="py-3 px-2">Rapid Outflow (+35)</th>
                <th className="py-3 px-2">Freq. Spike (+15)</th>
                <th className="py-3 px-2">Multi-Sender (+10)</th>
                <th className="py-3 px-2">Data Sufficiency</th>
                <th className="py-3 px-2">Verification</th>
                <th className="py-3 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ebebeb] font-mono text-xs">
              {loading ? (
                <tr>
                  <td colSpan={11} className="py-10 text-center text-[#898989]">
                    Evaluating accounts…
                  </td>
                </tr>
              ) : accounts.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-10 text-center text-[#898989]">
                    No accounts match the active filter in scope <strong className="text-[#070707]">{datasetScope}</strong>.
                  </td>
                </tr>
              ) : (
                accounts.map((row) => {
                  const isSel = selectedId === row.account_id;
                  const barColor =
                    row.total_score >= 65 ? '#e74a44' : row.total_score >= 35 ? '#f59e0b' : '#15be74';
                  return (
                    <tr
                      key={row.evaluation_id}
                      onClick={() => setSelectedId(row.account_id)}
                      className={`cursor-pointer transition-colors ${
                        isSel ? 'bg-[#f0fbfe]' : 'hover:bg-[#f5f5f5]/70'
                      }`}
                    >
                      <td className="py-2.5 px-3 font-bold whitespace-nowrap text-[#070707]">
                        <div>{row.account_id}</div>
                        <div className="text-[10px] font-normal text-[#898989] truncate max-w-[180px]">
                          {row.holder_name}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-[11px] uppercase text-[#696969]">{row.account_type || '—'}</td>
                      <td className="py-2.5 px-2 text-right font-bold tabular-nums text-sm text-[#070707]">
                        <div className="inline-flex flex-col items-end gap-1">
                          <span>{row.total_score}</span>
                          <div className="w-12 h-1.5 rounded-full bg-[#ebebeb] overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${Math.min(100, row.total_score)}%`, backgroundColor: barColor }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-2">
                        <DetectPriorityBadge priority={row.priority_band} size="sm" />
                      </td>
                      <td className="py-2.5 px-2">
                        <DetectRuleStatusPill status={row.complaint_convergence_status} points={row.complaint_convergence_points} />
                      </td>
                      <td className="py-2.5 px-2">
                        <DetectRuleStatusPill status={row.rapid_outflow_status} points={row.rapid_outflow_points} />
                      </td>
                      <td className="py-2.5 px-2">
                        <DetectRuleStatusPill status={row.frequency_spike_status} points={row.frequency_spike_points} />
                      </td>
                      <td className="py-2.5 px-2">
                        <DetectRuleStatusPill status={row.multi_sender_outflow_status} points={row.multi_sender_outflow_points} />
                      </td>
                      <td className="py-2.5 px-2 text-[10px] uppercase font-bold text-[#696969]">
                        {row.data_sufficiency.replace(/_/g, ' ')}
                      </td>
                      <td className="py-2.5 px-2">
                        {row.verification_status ? (
                          <div className="space-y-1">
                            <span className="inline-block text-[10px] px-2 py-0.5 rounded-[5px] border border-[#dedede] bg-[#f5f5f5] text-[#070707] font-bold">
                              {row.verification_status.replace(/_/g, ' ')}
                            </span>
                            {row.verification_assessment && (
                              <div>
                                <VerifyAssessmentBadge assessment={row.verification_assessment} />
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[10px] text-[#898989]">Not started</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleStartVerification(row);
                          }}
                          disabled={startingVerify}
                          className={`px-3 py-1.5 rounded-[6px] text-[10px] font-bold uppercase transition-colors inline-flex items-center gap-1 ${
                            row.verification_id
                              ? 'bg-[#070707] text-white hover:bg-[#1b1b1b]'
                              : 'bg-[#009bbe] text-white hover:bg-[#007795]'
                          }`}
                        >
                          <ShieldCheck className="h-3 w-3" />
                          {row.verification_id ? 'Open Verify' : 'Start Verification'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-[#ebebeb] bg-[#f5f5f5]/50 flex items-center justify-between font-mono text-xs text-[#696969]">
          <span>
            Showing {accounts.length ? page * pageSize + 1 : 0}–{Math.min((page + 1) * pageSize, total)} of {total} accounts
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              className="px-3 py-1 rounded-[6px] border border-[#dedede] bg-white text-[#070707] hover:border-[#009bbe] disabled:opacity-40 inline-flex items-center gap-1"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Prev
            </button>
            <span className="font-bold text-[#070707]">
              Page {page + 1} / {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page + 1 >= totalPages}
              className="px-3 py-1 rounded-[6px] border border-[#dedede] bg-white text-[#070707] hover:border-[#009bbe] disabled:opacity-40 inline-flex items-center gap-1"
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* C. ACCOUNT DETAILS PANEL */}
      {selectedId && (
        <section className="brutal-card p-6 space-y-5">
          {detailLoading || !detail ? (
            <div className="py-8 text-center font-mono text-xs text-[#898989]">Loading account DETECT evidence…</div>
          ) : (
            <>
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 pb-4 border-b border-[#ebebeb]">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-[5px] bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff]">
                      DETECT EVALUATION · {detail.evaluation_id}
                    </span>
                    {detail.is_synthetic && (
                      <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-[5px] bg-[#fff4ce] text-[#854d0e] border border-[#fde68a]">
                        SYNTHETIC
                      </span>
                    )}
                  </div>
                  <h2 className="font-display text-xl font-bold text-[#070707]">
                    {detail.account_id} — {detail.holder_name}
                  </h2>
                  <p className="font-mono text-xs text-[#696969]">
                    Score Source: <strong className="text-[#070707]">{detail.score_source}</strong> · Config:{' '}
                    {detail.rule_config_version} · Data Sufficiency:{' '}
                    <strong className="text-[#070707]">{detail.data_sufficiency}</strong>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <DetectPriorityBadge priority={detail.priority_band} score={detail.total_score} />
                  <button
                    type="button"
                    onClick={() => handleStartVerification(detail)}
                    disabled={startingVerify}
                    className="px-4 py-2 bg-[#009bbe] text-white rounded-[6px] font-mono text-xs font-bold uppercase hover:bg-[#007795] transition-colors inline-flex items-center gap-1.5"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {detail.verification_id ? 'Open Verification' : 'Start Verification'}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Four Rule Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[
                  { key: 'complaint_convergence', data: detail.rule_results.complaint_convergence, accent: '#e74a44' },
                  { key: 'rapid_outflow', data: detail.rule_results.rapid_outflow, accent: '#f59e0b' },
                  { key: 'frequency_spike', data: detail.rule_results.frequency_spike, accent: '#009bbe' },
                  { key: 'multi_sender_outflow', data: detail.rule_results.multi_sender_outflow, accent: '#102e44' },
                ].map(({ key, data, accent }) => {
                  const matched = data?.status === 'MATCHED';
                  return (
                    <div
                      key={key}
                      className="rounded-xl border border-[#dedede] p-4 space-y-2.5 bg-white border-t-4"
                      style={{ borderTopColor: matched ? accent : '#dedede' }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-display text-sm font-bold uppercase text-[#070707]">
                            {data?.rule_name || key}
                          </div>
                          <div className="font-mono text-[10px] uppercase text-[#898989]">
                            Max Weight: {data?.weight ?? 0} pts
                          </div>
                        </div>
                        <DetectRuleStatusPill status={data?.status} points={data?.points} />
                      </div>
                      {/* Visual Weight Meter */}
                      <div className="h-1.5 rounded-full bg-[#ebebeb] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: matched ? '100%' : '0%',
                            backgroundColor: accent,
                          }}
                        />
                      </div>
                      <p className="text-xs text-[#4d4d4d] leading-relaxed">{data?.explanation}</p>

                      {/* Rule-specific evidence details */}
                      {key === 'complaint_convergence' && (data?.directed_paths?.length || 0) > 0 && (
                        <div className="p-2.5 rounded-lg border border-[#ffccc4] bg-[#ffece8]/50 font-mono text-[11px] text-[#070707] space-y-1">
                          <div className="font-bold uppercase text-[#920d13]">
                            Complaint Paths ({data.distinct_complaint_count} distinct):
                          </div>
                          {data.directed_paths.map((p: any, idx: number) => (
                            <div key={idx}>
                              <strong>{p.complaint_id}</strong>: {(p.path_accounts || []).join(' → ')} ({p.reported_txn_id}
                              {p.subsequent_txn_id ? ` → ${p.subsequent_txn_id}` : ''})
                            </div>
                          ))}
                        </div>
                      )}

                      {key === 'rapid_outflow' && data?.outgoing_txn_id && (
                        <div className="p-2.5 rounded-lg border border-[#dedede] bg-[#f5f5f5]/70 font-mono text-[11px] text-[#070707] space-y-0.5">
                          <div>
                            Strongest Ratio: <strong>{data.strongest_ratio}</strong> ({data.strongest_ratio_pct}) vs ≥ {data.threshold}
                          </div>
                          <div>
                            Out: <strong>{data.outgoing_txn_id}</strong> (INR {data.outgoing_amount}) / Preceding 30m In: INR {data.incoming_total}
                          </div>
                          <div className="text-[#696969]">
                            Supporting In Txns: {(data.supporting_incoming_txn_ids || []).join(', ') || 'None'}
                          </div>
                        </div>
                      )}

                      {key === 'frequency_spike' && (
                        <div className="p-2.5 rounded-lg border border-[#dedede] bg-[#f5f5f5]/70 font-mono text-[11px] text-[#070707] space-y-0.5">
                          <div>
                            Timezone: <strong>{data?.timezone || 'Asia/Kolkata'}</strong> · {data?.window_boundary_convention}
                          </div>
                          {data?.current_window_count !== null && data?.current_window_count !== undefined && (
                            <div>
                              Window Count: <strong>{data.current_window_count}</strong> · Median: <strong>{data.median}</strong> · Required:{' '}
                              <strong>{data.required_threshold}</strong> · Prior Days: {(data.historical_dates || []).length}
                            </div>
                          )}
                          {data?.coverage_limitations && (
                            <div className="font-bold text-[#854d0e]">Coverage limitation: {data.coverage_limitations}</div>
                          )}
                        </div>
                      )}

                      {key === 'multi_sender_outflow' && data?.outgoing_txn_id && (
                        <div className="p-2.5 rounded-lg border border-[#dedede] bg-[#f5f5f5]/70 font-mono text-[11px] text-[#070707] space-y-0.5">
                          <div>
                            Distinct Senders ({data.distinct_sender_count}):{' '}
                            <strong>{(data.supporting_sender_account_ids || []).join(', ')}</strong>
                          </div>
                          <div>
                            Out: <strong>{data.outgoing_txn_id}</strong> → {data.outgoing_counterparty} ({data.elapsed_minutes} min elapsed)
                          </div>
                        </div>
                      )}

                      {data?.attribution_disclaimer && (
                        <p className="font-mono text-[10px] italic text-[#898989]">{data.attribution_disclaimer}</p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Supplementary Context (0 Points) + Supporting IDs + Timeline */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-[#dedede] bg-[#f5f5f5]/50 p-4 space-y-2.5 font-mono text-xs">
                  <h3 className="font-display text-sm font-bold uppercase text-[#070707]">
                    Supplementary Context (0 DETECT Points)
                  </h3>
                  <div className="space-y-1.5 text-[#4d4d4d]">
                    <div>
                      <strong className="text-[#070707]">Transaction Volume Context (0 pts):</strong>{' '}
                      {detail.volume_context.total_completed_count} completed txns · In INR{' '}
                      {detail.volume_context.incoming_volume_inr} · Out INR {detail.volume_context.outgoing_volume_inr}
                    </div>
                    <div>
                      <strong className="text-[#070707]">Suspect Registry Context (0 pts):</strong>{' '}
                      {detail.registry_context.flagged
                        ? `${detail.registry_context.flag_count} flag(s): ${detail.registry_context.entries.map((e: any) => e.flag_label).join(', ')}`
                        : 'No registry flags'}
                    </div>
                    <div>
                      <strong className="text-[#070707]">Supporting Txn IDs ({detail.supporting_txn_ids.length}):</strong>{' '}
                      {detail.supporting_txn_ids.length ? detail.supporting_txn_ids.join(', ') : 'None'}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => navigate(`/search`)}
                      className="px-3 py-1 rounded-[6px] border border-[#dedede] bg-white text-[#070707] hover:border-[#009bbe] hover:text-[#007795] text-[10px] font-bold uppercase inline-flex items-center gap-1 transition-colors"
                    >
                      Transaction Search <ExternalLink className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate(`/entities/${encodeURIComponent(detail.account_id)}`)}
                      className="px-3 py-1 rounded-[6px] border border-[#dedede] bg-white text-[#070707] hover:border-[#009bbe] hover:text-[#007795] text-[10px] font-bold uppercase inline-flex items-center gap-1 transition-colors"
                    >
                      Entity Profile <ExternalLink className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-[#dedede] bg-white p-4 space-y-2 font-mono text-xs">
                  <h3 className="font-display text-sm font-bold uppercase text-[#070707]">Account Transaction Timeline</h3>
                  {timeline.length === 0 ? (
                    <p className="text-[11px] text-[#898989]">No timeline events returned for {detail.account_id}.</p>
                  ) : (
                    <div className="max-h-48 overflow-y-auto divide-y divide-[#ebebeb]">
                      {timeline.map((ev: any, idx: number) => (
                        <div key={idx} className="py-1.5 flex items-baseline justify-between gap-2 text-[11px]">
                          <div className="min-w-0 truncate text-[#4d4d4d]">
                            <strong className="text-[#070707]">{ev.event_type}</strong> · {ev.summary || ev.txn_id}
                          </div>
                          <span className="shrink-0 text-[#898989]">
                            {ev.timestamp ? new Date(ev.timestamp).toLocaleString() : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <p className="font-mono text-[11px] text-[#898989] border-t border-[#ebebeb] pt-3">
                {detail.disclaimer}
              </p>
            </>
          )}
        </section>
      )}
    </div>
  );
};
