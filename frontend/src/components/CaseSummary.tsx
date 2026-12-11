import React, { useState } from 'react';
import { Clock, AlertTriangle, Check, X } from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import { InvestigationCaseDetail } from '../types';
import { NetworkGraphView } from './NetworkGraphView';
import { AiSourceBadge } from './AiSourceBadge';
import { RiskRadialGauge } from './VisualWidgets';
import { TIER_LABEL } from '../labels';

const shortFeatureLabel = (feat: string): string =>
  feat
    .replace(/_/g, ' ')
    .replace(/\b(ratio|score|count|amount|total)\b/gi, (m) => m.toLowerCase())
    .replace(/^\w/, (c) => c.toUpperCase())
    .slice(0, 24);

const shortClaimTag = (c: any): { title: string; metric: string } => {
  const firstAssertion = (c.assertions || [])[0];
  const cat = String(c.category || 'fact').toUpperCase();
  if (firstAssertion && firstAssertion.metric) {
    const val = firstAssertion.value;
    const formatted =
      typeof val === 'number'
        ? Math.abs(val) >= 1000
          ? `₹${Math.round(val).toLocaleString('en-IN')}`
          : Number.isInteger(val)
            ? String(val)
            : val.toFixed(2)
        : String(val ?? '');
    return {
      title: String(firstAssertion.metric).replace(/_/g, ' ').slice(0, 18),
      metric: formatted || cat,
    };
  }
  return {
    title: cat,
    metric: `${c.evidence_ids?.length ?? 0} rec`,
  };
};

/**
 * Visual-First Decision Cockpit:
 * 1. Radial Risk & Confidence Gauge + Decision Card (left) + 2-Hop Money Graph (right)
 * 2. SHAP Diverging Bar Chart (left) + Click-to-Inspect Fact-Check Tile Matrix (right)
 * 3. Compact Red-Flag & Uncertainty Chips (zero prose walls)
 */
export const CaseSummary: React.FC<{ caseData: InvestigationCaseDetail }> = ({ caseData }) => {
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null);

  const report = caseData.sar_narrative_json || {};
  const decision = report.filing_decision || {};
  const verification = report.verification || {};
  const claims: any[] = report.claims || [];
  const isStr = decision.decision === 'FILE_STR';
  const blocked = verification.approval_status === 'BLOCKED_UNVERIFIED_CLAIMS';
  const grounds: any[] = report.grounds_of_suspicion || [];
  const graphData = caseData.subagent_evidence_json?.graph_data || {};

  const shapReasons: Array<{
    feature: string;
    plain_english?: string;
    shap_value?: number;
    value?: number;
  }> = report.shap_top_reasons || caseData.reasoning_json?.shap_top_reasons || [];

  const shapChartData = shapReasons.slice(0, 6).map((r) => ({
    name: shortFeatureLabel(r.feature),
    delta: Number((r.shap_value ?? 0).toFixed(3)),
    observed: r.value !== undefined ? Number(r.value).toFixed(2) : '—',
    detail: r.plain_english || r.feature,
  }));

  const uncertaintyNotes: string[] = Array.from(
    new Set([
      ...(report.uncertainty_notes || []),
      ...(caseData.reasoning_json?.uncertainty_notes || []),
    ]),
  ).filter(Boolean);

  const aiConfidence =
    decision.ai_confidence !== undefined && decision.ai_confidence !== null
      ? Math.round(Number(decision.ai_confidence) * 100)
      : Math.round(Number(caseData.final_risk_score || 0));

  const fileByDate = decision.file_by_date || caseData.file_by_date;
  const filingMode =
    (report.mode && report.mode !== 'fallback' ? report.mode : null) ||
    (decision.narrative_mode && decision.narrative_mode !== 'fallback' ? decision.narrative_mode : null) ||
    (caseData.ai_mode && caseData.ai_mode !== 'fallback' ? caseData.ai_mode : null) ||
    decision.decision_mode ||
    'fallback';

  const selectedClaim = claims.find((c) => c.claim_id === selectedClaimId) || null;

  if (!decision.decision) {
    return (
      <div className="p-6 brutal-card text-xs font-mono text-center">
        NO STRUCTURED AI DECISION RECORDED YET.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* HERO ROW: Radial Decision Gauge + Live 2-Hop Money Graph */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Decision & Radial Gauge */}
        <section
          className={`lg:col-span-4 rounded-3xl border-2 border-[#1f5757] shadow-brutal p-5 flex flex-col justify-between gap-4 ${
            isStr ? 'bg-[#1f5757] text-white' : 'bg-[#d9f4cd] text-[#1f5757]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`font-mono text-[11px] font-bold uppercase px-3 py-0.5 rounded-full border-2 ${
                isStr
                  ? 'border-[#5cfbb0] bg-[#5cfbb0] text-[#1f5757]'
                  : 'border-[#1f5757] bg-[#1f5757] text-[#5cfbb0]'
              }`}
            >
              {isStr ? 'FILE STR' : 'NO FILE'}
            </span>
            <AiSourceBadge mode={filingMode} inverted={isStr} />
          </div>

          <div className="rounded-3xl border-2 border-[#1f5757] bg-white p-3 text-[#1f5757]">
            <RiskRadialGauge
              score={caseData.final_risk_score}
              confidencePct={aiConfidence}
              band={caseData.final_risk_band}
            />
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {decision.tier && (
                <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border border-[#1f5757] bg-[#c2f6ff] text-[#1f5757]">
                  {TIER_LABEL[decision.tier] ?? decision.tier}
                </span>
              )}
              {fileByDate && (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border border-[#1f5757] bg-[#fce2e8] text-[#1f5757]">
                  <Clock className="h-3 w-3" />
                  DUE {fileByDate}
                </span>
              )}
              <span
                className={`font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border border-[#1f5757] text-[#1f5757] ${
                  blocked ? 'bg-[#fce2e8]' : 'bg-[#5cfbb0]'
                }`}
              >
                {verification.verified_claims ?? 0}/{verification.total_claims ?? 0} VERIFIED
              </span>
            </div>

            {decision.downgraded_by_corroboration_rule && (
              <div className="px-3 py-1.5 rounded-2xl border border-dashed border-current font-mono text-[10px] font-bold uppercase">
                [DOWNGRADED BY CORROBORATION POLICY]
              </div>
            )}
          </div>
        </section>

        {/* Right: Interactive 2-Hop Money Graph */}
        <section className="lg:col-span-8 brutal-card p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold uppercase tracking-wide">
              2-Hop Money Trail
            </h3>
            <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border border-[#1f5757] bg-[#c2cdff]">
              HOVER NODES · ARROW = ₹ VOLUME
            </span>
          </div>
          {graphData.nodes?.length > 0 ? (
            <NetworkGraphView graphData={graphData} />
          ) : (
            <div className="flex-1 min-h-[240px] flex items-center justify-center rounded-2xl border-2 border-dashed border-[#1f5757]/50 font-mono text-xs">
              NO 2-HOP GRAPH NODES FOR THIS ACCOUNT.
            </div>
          )}
        </section>
      </div>

      {/* MIDDLE ROW: SHAP Diverging Bar Chart + Clickable Fact-Check Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: SHAP Diverging Bars */}
        <section className="lg:col-span-6 brutal-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 border-b-2 border-dashed border-[#1f5757] pb-2">
            <h3 className="font-display text-sm font-bold uppercase">ML Risk Drivers (SHAP)</h3>
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-[#c2ffe1] border border-[#1f5757]">
                ← Benign
              </span>
              <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-[#fce2e8] border border-[#1f5757]">
                Risk →
              </span>
              <AiSourceBadge mode="ml" label="ML MODEL" />
            </div>
          </div>

          {shapChartData.length > 0 ? (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={shapChartData}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
                >
                  <XAxis type="number" stroke="#1f5757" fontSize={10} tickLine={false} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={145}
                    stroke="#1f5757"
                    fontSize={10}
                    tickLine={false}
                  />
                  <ReferenceLine x={0} stroke="#1f5757" strokeWidth={2} />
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
                    formatter={(val: any, _name: any, props: any) => [
                      `${Number(val) >= 0 ? '+' : ''}${Number(val).toFixed(3)} log-odds (obs: ${props?.payload?.observed})`,
                      'Impact',
                    ]}
                  />
                  <Bar dataKey="delta" barSize={18} radius={[6, 6, 6, 6]} stroke="#1f5757" strokeWidth={1.5}>
                    {shapChartData.map((entry, idx) => (
                      <Cell
                        key={`shap-${idx}`}
                        fill={entry.delta >= 0 ? (idx % 2 === 0 ? '#fce2e8' : '#edcbf6') : '#5cfbb0'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-44 flex items-center justify-center rounded-2xl border-2 border-dashed border-[#1f5757]/50 font-mono text-xs">
              NO ML SHAP DRIVERS RECORDED.
            </div>
          )}
        </section>

        {/* Right: Clickable Fact-Check Tile Matrix */}
        <section className="lg:col-span-6 brutal-card p-5 space-y-3 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 border-b-2 border-dashed border-[#1f5757] pb-2">
              <h3 className="font-display text-sm font-bold uppercase">Ledger Fact Matrix</h3>
              <div className="flex items-center gap-1.5">
                <AiSourceBadge mode="deterministic" label="FACT CHECKER" />
                <span
                  className={`font-mono text-[10px] font-bold px-2.5 py-0.5 rounded-full border-2 border-[#1f5757] ${
                    blocked ? 'bg-[#fce2e8]' : 'bg-[#5cfbb0]'
                  }`}
                >
                  {verification.verified_claims ?? 0}/{verification.total_claims ?? 0}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {claims.map((c) => {
                const ok = c.status === 'VERIFIED';
                const tag = shortClaimTag(c);
                const active = selectedClaimId === c.claim_id;
                return (
                  <button
                    key={c.claim_id}
                    type="button"
                    onClick={() => setSelectedClaimId(active ? null : c.claim_id)}
                    className={`p-2.5 rounded-2xl border-2 border-[#1f5757] text-left transition-all ${
                      active ? 'shadow-brutal-sm -translate-y-0.5 ring-2 ring-[#1f5757]' : ''
                    } ${ok ? 'bg-[#c2ffe1]/65 hover:bg-[#5cfbb0]/70' : 'bg-[#fce2e8] hover:bg-[#edcbf6]'}`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-[9px] font-bold uppercase truncate opacity-80">
                        {tag.title}
                      </span>
                      <span
                        className={`h-4 w-4 rounded-full border border-[#1f5757] flex items-center justify-center shrink-0 ${
                          ok ? 'bg-[#5cfbb0]' : 'bg-[#1f5757] text-white'
                        }`}
                      >
                        {ok ? <Check className="h-2.5 w-2.5" /> : <X className="h-2.5 w-2.5" />}
                      </span>
                    </div>
                    <div className="font-mono text-sm font-bold tabular-nums truncate mt-1">
                      {tag.metric}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Click-to-Inspect Drawer */}
          {selectedClaim ? (
            <div className="p-3 rounded-2xl border-2 border-[#1f5757] bg-[#c2f6ff]/50 font-mono text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-bold uppercase">{selectedClaim.claim_id} · {selectedClaim.status}</span>
                <button
                  type="button"
                  onClick={() => setSelectedClaimId(null)}
                  className="text-[10px] underline font-bold"
                >
                  Close
                </button>
              </div>
              <p className="font-sans text-xs">{selectedClaim.text}</p>
              {(selectedClaim.evidence_ids || []).length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {selectedClaim.evidence_ids.slice(0, 8).map((id: string) => (
                    <span key={id} className="px-2 py-0.5 rounded-full bg-[#1f5757] text-[#5cfbb0] text-[10px]">
                      {id}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="font-mono text-[10px] uppercase opacity-75 text-center pt-1">
              CLICK ANY TILE TO INSPECT LEDGER PROOF &amp; TXN IDS
            </div>
          )}
        </section>
      </div>

      {/* BOTTOM COMPACT SIGNAL CHIPS (Red Flags + Uncertainty) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="brutal-card p-4 flex flex-wrap items-center gap-2">
          <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-1 rounded-full bg-[#1f5757] text-[#5cfbb0]">
            {isStr ? `FLAGS (${grounds.length})` : `CLOSURE (${(decision.reasons || []).length})`}
          </span>
          {(isStr ? grounds.map((g) => g.code || g.description) : decision.reasons || [])
            .slice(0, 6)
            .map((label: string, i: number) => (
              <span
                key={i}
                title={label}
                className={`font-mono text-[11px] font-bold px-3 py-1 rounded-full border border-[#1f5757] max-w-[260px] truncate ${
                  isStr ? 'bg-[#edcbf6]/75' : 'bg-[#d9f4cd]'
                }`}
              >
                {label}
              </span>
            ))}
        </div>

        <div className="rounded-3xl border-2 border-[#1f5757] shadow-brutal bg-[#fce2e8]/55 p-4 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase px-2.5 py-1 rounded-full bg-[#1f5757] text-[#fce2e8]">
            <AlertTriangle className="h-3 w-3" /> GAPS ({uncertaintyNotes.length || 1})
          </span>
          {(uncertaintyNotes.length > 0
            ? uncertaintyNotes
            : ['Mock PEP/sanctions feed — human review required']
          )
            .slice(0, 4)
            .map((u, i) => (
              <span
                key={i}
                title={u}
                className="font-mono text-[11px] px-3 py-1 rounded-full border border-[#1f5757] bg-white max-w-[280px] truncate"
              >
                {u}
              </span>
            ))}
        </div>
      </div>
    </div>
  );
};
