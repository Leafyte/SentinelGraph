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
  CRITICAL: { label: 'Critical', fillClass: 'bg-[#e74a44]', swatchClass: 'bg-[#e74a44]' },
  HIGH: { label: 'High', fillClass: 'bg-[#ff6158]', swatchClass: 'bg-[#ff6158]' },
  MEDIUM: { label: 'Medium', fillClass: 'bg-[#f59e0b]', swatchClass: 'bg-[#f59e0b]' },
  LOW: { label: 'Low', fillClass: 'bg-[#15be74]', swatchClass: 'bg-[#15be74]' },
};

// Unit21 DTCG brand + tertiary chart palette
const PALETTE = ['#e74a44', '#009bbe', '#102e44', '#15be74', '#0c8ce9', '#ff6158', '#d5bdff', '#ffe071'];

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
    ? Object.entries(stats.alert_type_breakdown || {})
        .map(([code, count]) => ({ name: alertTypeLabel(code), count }))
        .sort((a, b) => b.count - a.count)
    : [];

  const totalSeverity = stats
    ? SEVERITY_ORDER.reduce((sum, s) => sum + (stats.severity_breakdown?.[s] || 0), 0)
    : 0;

  const funnelSteps = [
    { label: 'Ledger Txns', value: stats?.total_transactions ?? 0, widthPct: 100, bg: 'bg-[#102e44] text-white' },
    { label: 'Alerts Raised', value: stats?.total_alerts ?? 0, widthPct: 74, bg: 'bg-[#009bbe] text-white' },
    { label: 'AI Investigated', value: stats?.total_cases_investigated ?? cases.length, widthPct: 52, bg: 'bg-[#ff6158] text-white' },
    { label: 'STRs Flagged', value: strCases, widthPct: 34, bg: 'bg-[#e74a44] text-white' },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#dedede]">
        <div className="flex items-center gap-2.5">
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#070707]">Overview</h1>
          <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-[5px] bg-[#15be74]/15 text-[#0d7a4a] border border-[#15be74]/30">
            LIVE OPS
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="p-2 rounded-[6px] bg-white border border-[#dedede] text-[#4d4d4d] hover:text-[#070707] hover:border-[#ababab] transition-colors"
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
            className="px-4 py-1.5 rounded-[6px] bg-[#e74a44] text-white font-mono text-xs font-bold uppercase hover:bg-[#ba2c2a] inline-flex items-center gap-1.5 shadow-sm transition-colors"
          >
            <span>{pendingReview.length > 0 ? `Review next (${pendingReview.length})` : 'Open cases'}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-2 rounded-lg border border-[#ffccc4] bg-[#ffece8] text-[#ba2c2a] font-mono text-xs flex items-center justify-between gap-3">
          <span>[ERROR] {error}</span>
          <button type="button" onClick={loadData} className="px-3 py-0.5 rounded bg-[#e74a44] text-white font-bold uppercase">
            Retry
          </button>
        </div>
      )}

      {/* Row 1: 4 Enterprise KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => navigate('/alerts')}
          className="brutal-card border-t-4 border-t-[#009bbe] p-5 text-left hover:shadow-md transition-all"
        >
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#696969]">Total alerts</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-bold font-mono tabular-nums text-[#070707]">
              {stats ? stats.total_alerts.toLocaleString('en-IN') : '—'}
            </span>
            <span className="text-[11px] font-mono tabular-nums px-2 py-0.5 rounded bg-[#f0fbfe] text-[#005870] font-bold">
              {stats?.pending_alerts ?? 0} open
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate('/investigations')}
          className="brutal-card border-t-4 border-t-[#15be74] p-5 text-left hover:shadow-md transition-all"
        >
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#696969]">AI cases</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-bold font-mono tabular-nums text-[#070707]">
              {stats ? stats.total_cases_investigated.toLocaleString('en-IN') : '—'}
            </span>
            <span className="text-[11px] font-mono font-bold tabular-nums px-2 py-0.5 rounded bg-[#15be74]/15 text-[#0d7a4a]">
              {pendingReview.length} to sign
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate('/alerts')}
          className="rounded-2xl u21-dark-surface border border-[#333333] border-t-4 border-t-[#e74a44] shadow-md p-5 text-left hover:border-[#e74a44] transition-all"
        >
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#ff6158]">Critical alerts</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-bold font-mono tabular-nums text-white">
              {stats ? (stats.severity_breakdown?.CRITICAL || 0).toLocaleString('en-IN') : '—'}
            </span>
            <span className="text-[11px] font-mono tabular-nums px-2 py-0.5 rounded bg-[#e74a44] text-white font-bold">
              {stats?.severity_breakdown?.HIGH || 0} high
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate('/search')}
          className="brutal-card border-t-4 border-t-[#102e44] p-5 text-left hover:shadow-md transition-all"
        >
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#696969]">Transactions</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-bold font-mono tabular-nums text-[#070707]">
              {stats ? stats.total_transactions.toLocaleString('en-IN') : '—'}
            </span>
            <span className="text-[11px] font-mono tabular-nums px-2 py-0.5 rounded bg-[#ebebeb] text-[#333333] font-bold">
              {stats ? stats.total_customers.toLocaleString('en-IN') : 0} cust.
            </span>
          </div>
        </button>
      </div>

      {/* Row 2: AI Investigation Funnel + Typology Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-6 brutal-card p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#ebebeb] pb-2.5">
            <h2 className="font-display text-sm font-bold uppercase text-[#070707]">AI Investigation Funnel</h2>
            {evaluation?.metrics_json?.filing?.f1 !== undefined &&
              evaluation?.metrics_json?.fact_check?.corruption_catch_rate !== undefined && (
                <button
                  type="button"
                  onClick={() => navigate('/evaluation')}
                  className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff] hover:bg-[#009bbe] hover:text-white transition-colors"
                >
                  F1 {(evaluation.metrics_json.filing.f1 * 100).toFixed(0)}% · CAUGHT {(evaluation.metrics_json.fact_check.corruption_catch_rate * 100).toFixed(0)}% →
                </button>
              )}
          </div>

          <div className="space-y-3 py-1">
            {funnelSteps.map((step, i) => (
              <div key={step.label} className="space-y-1">
                <div className="flex items-center justify-between font-mono text-xs font-bold text-[#333333]">
                  <span>{i + 1}. {step.label}</span>
                  <span className="tabular-nums text-[#070707]">{step.value.toLocaleString('en-IN')}</span>
                </div>
                <div className="h-7 w-full rounded-[6px] bg-[#f5f5f5] border border-[#dedede] overflow-hidden p-0.5">
                  <div
                    className={`h-full rounded-[4px] ${step.bg} flex items-center justify-end pr-2.5 font-mono text-[10px] font-bold transition-all`}
                    style={{ width: `${step.widthPct}%` }}
                  >
                    {step.value.toLocaleString('en-IN')}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-6 brutal-card p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-[#ebebeb] pb-2.5">
            <h2 className="font-display text-sm font-bold uppercase text-[#070707]">Typology Share</h2>
            <span className="font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#ebebeb] text-[#4d4d4d]">
              {typeData.length} PATTERNS
            </span>
          </div>

          {typeData.length === 0 ? (
            <div className="h-56 flex items-center justify-center font-mono text-xs text-[#898989]">NO DATA.</div>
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
                      stroke="#ffffff"
                      strokeWidth={2}
                    >
                      {typeData.map((entry, idx) => (
                        <Cell key={entry.name} fill={PALETTE[idx % PALETTE.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        border: '1px solid #dedede',
                        borderRadius: '10px',
                        boxShadow: 'rgba(0,0,0,0.08) 0px 2px 10px',
                        fontSize: '11px',
                        color: '#070707',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="sm:col-span-6 space-y-1.5">
                {typeData.slice(0, 7).map((t, idx) => (
                  <div
                    key={t.name}
                    className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-[6px] border border-[#ebebeb] bg-[#f5f5f5]/70 font-mono text-[10px]"
                  >
                    <span className="flex items-center gap-1.5 truncate font-bold text-[#333333]">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
                      />
                      <span className="truncate">{t.name}</span>
                    </span>
                    <span className="tabular-nums font-bold text-[#070707] shrink-0">{t.count}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Row 3: Bar Chart + Severity Mix */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 brutal-card p-5 space-y-3">
          <div className="border-b border-[#ebebeb] pb-2.5 flex items-center justify-between">
            <h2 className="font-display text-sm font-bold uppercase text-[#070707]">Alerts by Pattern</h2>
            <button
              type="button"
              onClick={() => navigate('/alerts')}
              className="font-mono text-[10px] font-bold uppercase text-[#009bbe] hover:underline"
            >
              Scatter plot →
            </button>
          </div>
          {typeData.length === 0 ? (
            <div className="h-56 flex items-center justify-center font-mono text-xs text-[#898989]">NO DATA.</div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={typeData} layout="vertical" margin={{ top: 4, right: 20, left: 10, bottom: 4 }}>
                  <XAxis type="number" stroke="#696969" fontSize={10} tickLine={false} />
                  <YAxis type="category" dataKey="name" width={165} stroke="#333333" fontSize={10} tickLine={false} />
                  <Tooltip
                    cursor={{ fill: 'rgba(0, 155, 190, 0.06)' }}
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      border: '1px solid #dedede',
                      borderRadius: '10px',
                      boxShadow: 'rgba(0,0,0,0.08) 0px 2px 10px',
                      fontSize: '11px',
                      color: '#070707',
                    }}
                  />
                  <Bar dataKey="count" barSize={14} radius={[0, 4, 4, 0]}>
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
          <div className="border-b border-[#ebebeb] pb-2.5">
            <h2 className="font-display text-sm font-bold uppercase text-[#070707]">Severity Mix</h2>
          </div>

          {totalSeverity === 0 ? (
            <div className="py-8 text-center font-mono text-xs text-[#898989]">NO ALERTS.</div>
          ) : (
            <div className="space-y-4">
              <div className="h-4 w-full rounded-full bg-[#ebebeb] overflow-hidden flex">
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
                      className="px-3 py-2 rounded-lg border border-[#dedede] bg-[#f5f5f5]/70 flex items-center justify-between text-xs font-mono"
                    >
                      <span className="flex items-center gap-1.5 font-bold uppercase text-[#333333]">
                        <span className={`h-2.5 w-2.5 rounded-full inline-block ${SEVERITY_META[sev].swatchClass}`} />
                        {SEVERITY_META[sev].label}
                      </span>
                      <span className="tabular-nums font-bold text-[#070707]">
                        {count} <span className="text-[#898989] text-[10px]">({pct.toFixed(0)}%)</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Row 4: Top Urgent Cases Strip */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-bold uppercase text-[#070707]">Top Urgent Cases</h2>
          <button
            type="button"
            onClick={() => navigate('/investigations')}
            className="font-mono text-xs font-bold uppercase px-3 py-1 rounded-[6px] bg-[#070707] text-white hover:bg-[#009bbe] inline-flex items-center gap-1 transition-colors"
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
                className="p-4 brutal-card text-left hover:border-[#009bbe] hover:shadow-md transition-all flex items-center gap-3.5 group"
              >
                <ConfidenceRing
                  percent={conf}
                  size={46}
                  strokeWidth={4.5}
                  color={c.filing_decision === 'FILE_STR' ? '#e74a44' : '#15be74'}
                />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-display text-sm font-bold text-[#070707] truncate">
                      {c.subject_name || c.case_id}
                    </span>
                    <ChevronRight className="h-4 w-4 text-[#898989] group-hover:text-[#009bbe] shrink-0" />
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
