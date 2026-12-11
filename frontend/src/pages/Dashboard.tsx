import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RefreshCw, ArrowRight, ChevronRight } from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
  PieChart,
  Pie,
} from 'recharts';
import { apiClient } from '../api/client';
import { AlertStatsSummary, InvestigationCaseSummary, EvaluationMetric } from '../types';
import { FilingBadge } from '../components/FilingBadge';
import { AiSourceBadge } from '../components/AiSourceBadge';
import { ConfidenceRing } from '../components/VisualWidgets';
import { alertTypeLabel, byReviewOrder } from '../labels';

const SEVERITY_ORDER = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
const SEVERITY_META: Record<string, { label: string; fillClass: string; swatchClass: string }> = {
  CRITICAL: { label: 'Critical', fillClass: 'bg-[#fce2e8]', swatchClass: 'bg-[#fce2e8] border-2 border-[#1f5757]' },
  HIGH: {
    label: 'High',
    fillClass: 'bg-[#edcbf6] border-l-2 border-[#1f5757]',
    swatchClass: 'bg-[#edcbf6] border-2 border-[#1f5757]',
  },
  MEDIUM: {
    label: 'Medium',
    fillClass: 'bg-[#c2dcff] border-l-2 border-[#1f5757]',
    swatchClass: 'bg-[#c2dcff] border-2 border-[#1f5757]',
  },
  LOW: {
    label: 'Low',
    fillClass: 'bg-[#d9f4cd] border-l-2 border-[#1f5757]',
    swatchClass: 'bg-[#d9f4cd] border-2 border-[#1f5757]',
  },
};

const PALETTE = ['#5cfbb0', '#c2cdff', '#edcbf6', '#c2f6ff', '#fce2e8', '#d9f4cd', '#d8c7fa', '#c2dcff'];

export const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const [stats, setStats] = useState<AlertStatsSummary | null>(null);
  const [cases, setCases] = useState<InvestigationCaseSummary[]>([]);
  const [evaluation, setEvaluation] = useState<EvaluationMetric | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statsData, casesData] = await Promise.all([
        apiClient.getAlertStats(),
        apiClient.getInvestigations({ status: 'COMPLETED', sort_by: 'urgency', limit: 100 }),
      ]);
      setStats(statsData);
      setCases(casesData);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    apiClient.getLatestEvaluation().then(setEvaluation).catch(() => setEvaluation(null));
  }, [loadData]);

  const sortedCases = [...cases].sort(byReviewOrder);
  const pendingReview = sortedCases.filter((c) => !c.analyst_review);
  const topQueue = sortedCases.slice(0, 6);
  const strCases = cases.filter((c) => c.filing_decision === 'FILE_STR').length;

  const typeData = stats
    ? Object.entries(stats.alert_type_breakdown)
        .map(([code, count]) => ({ name: alertTypeLabel(code), count }))
        .sort((a, b) => b.count - a.count)
    : [];

  const totalSeverity = stats
    ? SEVERITY_ORDER.reduce((sum, s) => sum + (stats.severity_breakdown?.[s] || 0), 0)
    : 0;

  // Stepped AI Workload Funnel (log-normalized width so every step stays crisp and visible)
  const funnelSteps = [
    { label: 'Ledger Txns', value: stats?.total_transactions ?? 0, widthPct: 100, bg: 'bg-[#c2f6ff]' },
    {
      label: 'Alerts Raised',
      value: stats?.total_alerts ?? 0,
      widthPct: 74,
      bg: 'bg-[#c2cdff]',
    },
    {
      label: 'AI Investigated',
      value: stats?.total_cases_investigated ?? cases.length,
      widthPct: 52,
      bg: 'bg-[#d8c7fa]',
    },
    {
      label: 'STRs Flagged',
      value: strCases,
      widthPct: 34,
      bg: 'bg-[#5cfbb0]',
    },
  ];

  return (
    <div className="space-y-5">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b-2 border-dashed border-[#1f5757]">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-2xl font-bold uppercase tracking-tight">Overview</h1>
          <span className="font-mono text-[10px] font-bold uppercase px-3 py-0.5 rounded-full border-2 border-[#1f5757] bg-[#c2ffe1]">
            LIVE TELEMETRY
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="p-2 bg-white text-[#1f5757] brutal-btn hover:bg-[#c2f6ff]"
            title="Refresh"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() =>
              pendingReview.length > 0
                ? navigate(`/investigations/${pendingReview[0].case_id}`)
                : navigate('/investigations')
            }
            className="px-4 py-1.5 bg-[#5cfbb0] text-[#1f5757] font-mono text-xs font-bold uppercase brutal-btn hover:bg-[#1f5757] hover:text-[#5cfbb0] inline-flex items-center gap-1.5"
          >
            <span>{pendingReview.length > 0 ? `Review next (${pendingReview.length})` : 'Open cases'}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-2 rounded-full border-2 border-[#1f5757] bg-[#fce2e8] font-mono text-xs flex items-center justify-between gap-3">
          <span>[ERROR] {error}</span>
          <button type="button" onClick={loadData} className="px-3 py-0.5 rounded-full bg-[#1f5757] text-white font-bold uppercase">
            Retry
          </button>
        </div>
      )}

      {/* Row 1: 4 Pastel KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => navigate('/alerts')}
          className="rounded-3xl border-2 border-[#1f5757] shadow-brutal bg-[#c2cdff] text-[#1f5757] p-5 text-left hover:bg-[#c2dcff] transition-colors"
        >
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider">Total alerts</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-bold font-mono tabular-nums">
              {stats ? stats.total_alerts.toLocaleString('en-IN') : '—'}
            </span>
            <span className="text-[11px] font-mono tabular-nums px-2.5 py-0.5 rounded-full border-2 border-[#1f5757] bg-white">
              {stats?.pending_alerts ?? 0} open
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate('/investigations')}
          className="rounded-3xl border-2 border-[#1f5757] shadow-brutal bg-[#c2ffe1] text-[#1f5757] p-5 text-left hover:bg-[#5cfbb0] transition-colors"
        >
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider">AI cases</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-bold font-mono tabular-nums">
              {stats ? stats.total_cases_investigated.toLocaleString('en-IN') : '—'}
            </span>
            <span className="text-[11px] font-mono font-bold tabular-nums px-2.5 py-0.5 rounded-full bg-[#1f5757] text-[#5cfbb0]">
              {pendingReview.length} to sign
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate('/alerts')}
          className="rounded-3xl border-2 border-[#1f5757] shadow-brutal bg-[#1f5757] text-white p-5 text-left hover:bg-[#fce2e8] hover:text-[#1f5757] transition-colors"
        >
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#5cfbb0]">Critical</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-bold font-mono tabular-nums">
              {stats ? (stats.severity_breakdown?.CRITICAL || 0).toLocaleString('en-IN') : '—'}
            </span>
            <span className="text-[11px] font-mono tabular-nums px-2.5 py-0.5 rounded-full border border-[#5cfbb0] bg-[#fce2e8] text-[#1f5757] font-bold">
              {stats?.severity_breakdown?.HIGH || 0} high
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate('/search')}
          className="rounded-3xl border-2 border-[#1f5757] shadow-brutal bg-[#c2f6ff] text-[#1f5757] p-5 text-left hover:bg-[#d8c7fa] transition-colors"
        >
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider">Transactions</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-bold font-mono tabular-nums">
              {stats ? stats.total_transactions.toLocaleString('en-IN') : '—'}
            </span>
            <span className="text-[11px] font-mono tabular-nums px-2.5 py-0.5 rounded-full border-2 border-[#1f5757] bg-white">
              {stats ? stats.total_customers.toLocaleString('en-IN') : 0} cust.
            </span>
          </div>
        </button>
      </div>

      {/* Row 2: AI Triage Funnel + Typology Donut Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* AI Triage Funnel */}
        <section className="lg:col-span-6 brutal-card p-5 space-y-4">
          <div className="flex items-center justify-between border-b-2 border-dashed border-[#1f5757] pb-2">
            <h2 className="font-display text-sm font-bold uppercase">AI Investigation Funnel</h2>
            {evaluation?.metrics_json && (
              <button
                type="button"
                onClick={() => navigate('/evaluation')}
                className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border border-[#1f5757] bg-[#d9f4cd] hover:bg-[#5cfbb0]"
              >
                F1 {(evaluation.metrics_json.filing.f1 * 100).toFixed(0)}% · CAUGHT {(evaluation.metrics_json.fact_check.corruption_catch_rate * 100).toFixed(0)}% →
              </button>
            )}
          </div>

          <div className="space-y-3 py-1">
            {funnelSteps.map((step, i) => (
              <div key={step.label} className="space-y-1">
                <div className="flex items-center justify-between font-mono text-xs font-bold">
                  <span>{i + 1}. {step.label}</span>
                  <span className="tabular-nums">{step.value.toLocaleString('en-IN')}</span>
                </div>
                <div className="h-8 w-full rounded-full border-2 border-[#1f5757] bg-[#f5f7ff] overflow-hidden p-0.5">
                  <div
                    className={`h-full rounded-full border border-[#1f5757] ${step.bg} flex items-center justify-end pr-3 font-mono text-[10px] font-bold transition-all`}
                    style={{ width: `${step.widthPct}%` }}
                  >
                    {step.value.toLocaleString('en-IN')}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Alert Typology Donut Chart */}
        <section className="lg:col-span-6 brutal-card p-5 space-y-3">
          <div className="flex items-center justify-between border-b-2 border-dashed border-[#1f5757] pb-2">
            <h2 className="font-display text-sm font-bold uppercase">Typology Share</h2>
            <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border border-[#1f5757] bg-[#e2cbf6]">
              {typeData.length} PATTERNS
            </span>
          </div>

          {typeData.length === 0 ? (
            <div className="h-56 flex items-center justify-center font-mono text-xs">NO DATA.</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
              <div className="sm:col-span-6 h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={typeData}
                      dataKey="count"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={84}
                      paddingAngle={2}
                      stroke="#1f5757"
                      strokeWidth={2}
                    >
                      {typeData.map((entry, idx) => (
                        <Cell key={entry.name} fill={PALETTE[idx % PALETTE.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        border: '2px solid #1f5757',
                        borderRadius: '14px',
                        boxShadow: '3px 3px 0px #1f5757',
                        fontSize: '11px',
                        color: '#1f5757',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="sm:col-span-6 space-y-1.5">
                {typeData.slice(0, 7).map((t, idx) => (
                  <div
                    key={t.name}
                    className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-full border border-[#1f5757] bg-white font-mono text-[10px]"
                  >
                    <span className="flex items-center gap-1.5 truncate font-bold">
                      <span
                        className="h-3 w-3 rounded-full border border-[#1f5757] shrink-0"
                        style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
                      />
                      <span className="truncate">{t.name}</span>
                    </span>
                    <span className="tabular-nums font-bold shrink-0">{t.count}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Row 3: Bar Chart + Severity Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 brutal-card p-5 space-y-3">
          <div className="border-b-2 border-dashed border-[#1f5757] pb-2 flex items-center justify-between">
            <h2 className="font-display text-sm font-bold uppercase">Alerts by Pattern</h2>
            <button
              type="button"
              onClick={() => navigate('/alerts')}
              className="font-mono text-[10px] font-bold uppercase underline"
            >
              Scatter plot →
            </button>
          </div>
          {typeData.length === 0 ? (
            <div className="h-56 flex items-center justify-center font-mono text-xs">NO DATA.</div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={typeData} layout="vertical" margin={{ top: 4, right: 20, left: 10, bottom: 4 }}>
                  <XAxis type="number" stroke="#1f5757" fontSize={10} tickLine={false} />
                  <YAxis type="category" dataKey="name" width={165} stroke="#1f5757" fontSize={10} tickLine={false} />
                  <Tooltip
                    cursor={{ fill: 'rgba(194, 246, 255, 0.35)' }}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '2px solid #1f5757',
                      borderRadius: '14px',
                      boxShadow: '3px 3px 0px #1f5757',
                      fontSize: '11px',
                      color: '#1f5757',
                    }}
                  />
                  <Bar dataKey="count" barSize={15} radius={[0, 999, 999, 0]} stroke="#1f5757" strokeWidth={1.5}>
                    {typeData.map((entry, idx) => (
                      <Cell key={entry.name} fill={PALETTE[idx % PALETTE.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="lg:col-span-5 brutal-card p-5 flex flex-col justify-between space-y-4">
          <div className="border-b-2 border-dashed border-[#1f5757] pb-2">
            <h2 className="font-display text-sm font-bold uppercase">Severity Mix</h2>
          </div>

          {totalSeverity === 0 ? (
            <div className="py-8 text-center font-mono text-xs">NO ALERTS.</div>
          ) : (
            <div className="space-y-4">
              <div className="h-6 w-full rounded-full border-2 border-[#1f5757] bg-white overflow-hidden flex">
                {SEVERITY_ORDER.map((sev) => {
                  const count = stats?.severity_breakdown?.[sev] || 0;
                  if (count === 0) return null;
                  const widthPct = (count / totalSeverity) * 100;
                  return (
                    <div
                      key={sev}
                      className={SEVERITY_META[sev].fillClass}
                      style={{ width: `${widthPct}%` }}
                      title={`${SEVERITY_META[sev].label}: ${count}`}
                    />
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-2">
                {SEVERITY_ORDER.map((sev) => {
                  const count = stats?.severity_breakdown?.[sev] || 0;
                  const pct = totalSeverity > 0 ? (count / totalSeverity) * 100 : 0;
                  return (
                    <div
                      key={sev}
                      className="px-3 py-2 rounded-2xl border-2 border-[#1f5757] bg-white flex items-center justify-between text-xs font-mono"
                    >
                      <span className="flex items-center gap-1.5 font-bold uppercase">
                        <span className={`h-3 w-3 rounded-full inline-block ${SEVERITY_META[sev].swatchClass}`} />
                        {SEVERITY_META[sev].label}
                      </span>
                      <span className="tabular-nums font-bold">
                        {count} <span className="opacity-70 text-[10px]">({pct.toFixed(0)}%)</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Row 4: Visual Priority Case Cards Strip (No heavy text tables) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-bold uppercase">Top Urgent Cases</h2>
          <button
            type="button"
            onClick={() => navigate('/investigations')}
            className="font-mono text-xs font-bold uppercase px-3 py-1 rounded-full border-2 border-[#1f5757] bg-[#c2dcff] hover:bg-[#5cfbb0] inline-flex items-center gap-1"
          >
            All lanes ({cases.length}) <ArrowRight className="h-3 w-3" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {topQueue.map((c) => {
            const conf =
              c.ai_confidence !== undefined && c.ai_confidence !== null
                ? Math.round(c.ai_confidence * 100)
                : Math.round(c.final_risk_score);
            return (
              <button
                key={c.case_id}
                type="button"
                onClick={() => navigate(`/investigations/${c.case_id}`)}
                className="p-4 brutal-card text-left hover:bg-[#c2f6ff]/40 hover:-translate-y-0.5 transition-all flex items-center gap-3.5 group"
              >
                <ConfidenceRing
                  percent={conf}
                  size={48}
                  strokeWidth={5}
                  color={c.filing_decision === 'FILE_STR' ? '#1f5757' : '#5cfbb0'}
                />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-display text-sm font-bold truncate">
                      {c.subject_name || c.case_id}
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0" />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <FilingBadge decision={c.filing_decision} tier={c.filing_tier} />
                    <AiSourceBadge mode={c.ai_mode} />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
