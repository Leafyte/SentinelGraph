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
  return { title: cat, metric: `${c.evidence_ids?.length ?? 0} rec` };
};

/** Unit21 Woblo Visual Decision Cockpit. */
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
      <div className="p-6 brutal-card text-xs font-mono text-center text-[#898989]">
        NO STRUCTURED AI DECISION RECORDED YET.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* HERO ROW: Dark Executive Decision Gauge + 2-Hop Money Graph */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <section
          className={`lg:col-span-4 rounded-2xl border p-5 flex flex-col justify-between gap-4 shadow-md ${
            isStr
              ? 'u21-dark-surface border-[#333333]'
              : 'bg-white border-[#15be74]/50 text-[#070707]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`font-mono text-[11px] font-bold uppercase px-2.5 py-0.5 rounded-[5px] ${
                isStr ? 'bg-[#e74a44] text-white' : 'bg-[#15be74] text-white'
              }`}
            >
              {isStr ? 'FILE STR' : 'NO FILE'}
            </span>
            <AiSourceBadge mode={filingMode} inverted={isStr} />
          </div>

          <div className="rounded-xl border border-[#dedede] bg-white p-3 text-[#070707]">
            <RiskRadialGauge
              score={caseData.final_risk_score}
              confidencePct={aiConfidence}
              band={caseData.final_risk_band}
            />
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {decision.tier && (
                <span className="font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#009bbe] text-white">
                  {TIER_LABEL[decision.tier] ?? decision.tier}
                </span>
              )}
              {fileByDate && (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#ffece8] text-[#ba2c2a]">
                  <Clock className="h-3 w-3" />
                  DUE {fileByDate}
                </span>
              )}
              <span
                className={`font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                  blocked ? 'bg-[#ef4444] text-white' : 'bg-[#15be74] text-white'
                }`}
              >
                {verification.verified_claims ?? 0}/{verification.total_claims ?? 0} VERIFIED
              </span>
            </div>

            {decision.downgraded_by_corroboration_rule && (
              <div className="px-3 py-1.5 rounded-lg border border-[#ffe071] bg-[#fff4ce] text-[#854d0e] font-mono text-[10px] font-bold uppercase">
                [DOWNGRADED BY CORROBORATION POLICY]
              </div>
            )}
          </div>
        </section>

        <section className="lg:col-span-8 brutal-card p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold uppercase tracking-wide text-[#070707]">
              2-Hop Money Trail
            </h3>
            <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff]">
              HOVER NODES · ARROW = ₹ VOLUME
            </span>
          </div>
          {graphData.nodes?.length > 0 ? (
            <NetworkGraphView graphData={graphData} />
          ) : (
            <div className="flex-1 min-h-[240px] flex items-center justify-center rounded-xl border border-dashed border-[#c7c7c7] font-mono text-xs text-[#898989]">
              NO 2-HOP GRAPH NODES FOR THIS ACCOUNT.
            </div>
          )}
        </section>
      </div>

      {/* MIDDLE ROW: SHAP Diverging Bars + Fact-Check Tile Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-6 brutal-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-[#ebebeb] pb-2.5">
            <h3 className="font-display text-sm font-bold uppercase text-[#070707]">ML Risk Drivers (SHAP)</h3>
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#15be74]/15 text-[#0d7a4a]">← Benign</span>
              <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#ffece8] text-[#ba2c2a]">Risk →</span>
              <AiSourceBadge mode="ml" label="ML MODEL" />
            </div>
          </div>

          {shapChartData.length > 0 ? (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={shapChartData} layout="vertical" margin={{ top: 4, right: 20, left: 10, bottom: 4 }}>
                  <XAxis type="number" stroke="#696969" fontSize={10} tickLine={false} />
                  <YAxis type="category" dataKey="name" width={145} stroke="#333333" fontSize={10} tickLine={false} />
                  <ReferenceLine x={0} stroke="#070707" strokeWidth={1.5} />
                  <Tooltip
                    cursor={{ fill: 'rgba(0, 155, 190, 0.08)' }}
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      border: '1px solid #dedede',
                      borderRadius: '10px',
                      boxShadow: 'rgba(0,0,0,0.08) 0px 2px 10px',
                      fontSize: '11px',
                      color: '#070707',
                    }}
                    formatter={(val: any, _name: any, props: any) => [
                      `${Number(val) >= 0 ? '+' : ''}${Number(val).toFixed(3)} log-odds (obs: ${props?.payload?.observed})`,
                      'Impact',
                    ]}
                  />
                  <Bar dataKey="delta" barSize={16} radius={[4, 4, 4, 4]}>
                    {shapChartData.map((entry, idx) => (
                      <Cell key={`shap-${idx}`} fill={entry.delta >= 0 ? '#e74a44' : '#15be74'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-44 flex items-center justify-center rounded-xl border border-dashed border-[#c7c7c7] font-mono text-xs text-[#898989]">
              NO ML SHAP DRIVERS RECORDED.
            </div>
          )}
        </section>

        <section className="lg:col-span-6 brutal-card p-5 space-y-3 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-[#ebebeb] pb-2.5">
              <h3 className="font-display text-sm font-bold uppercase text-[#070707]">Ledger Fact Matrix</h3>
              <div className="flex items-center gap-1.5">
                <AiSourceBadge mode="deterministic" label="FACT CHECKER" />
                <span
                  className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded ${
                    blocked ? 'bg-[#e74a44] text-white' : 'bg-[#15be74] text-white'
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
                    className={`p-2.5 rounded-xl border text-left transition-all ${
                      active ? 'ring-2 ring-[#009bbe] shadow-sm' : ''
                    } ${
                      ok
                        ? 'border-[#15be74]/35 bg-[#15be74]/10 hover:bg-[#15be74]/20'
                        : 'border-[#ffccc4] bg-[#ffece8] hover:bg-[#ffdfd9]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-[9px] font-bold uppercase truncate text-[#4d4d4d]">
                        {tag.title}
                      </span>
                      <span
                        className={`h-4 w-4 rounded-full flex items-center justify-center shrink-0 text-white ${
                          ok ? 'bg-[#15be74]' : 'bg-[#e74a44]'
                        }`}
                      >
                        {ok ? <Check className="h-2.5 w-2.5" /> : <X className="h-2.5 w-2.5" />}
                      </span>
                    </div>
                    <div className="font-mono text-sm font-bold tabular-nums truncate mt-1 text-[#070707]">
                      {tag.metric}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {selectedClaim ? (
            <div className="p-3 rounded-xl border border-[#b1f8ff] bg-[#f0fbfe] font-mono text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-bold uppercase text-[#005870]">{selectedClaim.claim_id} · {selectedClaim.status}</span>
                <button type="button" onClick={() => setSelectedClaimId(null)} className="text-[10px] underline font-bold text-[#009bbe]">
                  Close
                </button>
              </div>
              <p className="font-sans text-xs text-[#070707]">{selectedClaim.text}</p>
              {(selectedClaim.evidence_ids || []).length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {selectedClaim.evidence_ids.slice(0, 8).map((id: string) => (
                    <span key={id} className="px-2 py-0.5 rounded bg-[#070707] text-[#46daff] text-[10px]">
                      {id}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="font-mono text-[10px] uppercase text-[#898989] text-center pt-1">
              CLICK ANY TILE TO INSPECT LEDGER PROOF &amp; TXN IDS
            </div>
          )}
        </section>
      </div>

      {/* BOTTOM COMPACT SIGNAL CHIPS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="brutal-card p-4 flex flex-wrap items-center gap-2">
          <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-1 rounded bg-[#070707] text-white">
            {isStr ? `FLAGS (${grounds.length})` : `CLOSURE (${(decision.reasons || []).length})`}
          </span>
          {(isStr ? grounds.map((g) => g.code || g.description) : decision.reasons || [])
            .slice(0, 6)
            .map((label: string, i: number) => (
              <span
                key={i}
                title={label}
                className={`font-mono text-[11px] font-bold px-2.5 py-1 rounded-[5px] border max-w-[260px] truncate ${
                  isStr
                    ? 'bg-[#ffece8] text-[#ba2c2a] border-[#ffccc4]'
                    : 'bg-[#15be74]/10 text-[#0d7a4a] border-[#15be74]/30'
                }`}
              >
                {label}
              </span>
            ))}
        </div>

        <div className="rounded-2xl border border-[#ffe071] bg-[#fff4ce]/60 p-4 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase px-2.5 py-1 rounded bg-[#f59e0b] text-white">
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
                className="font-mono text-[11px] px-2.5 py-1 rounded-[5px] border border-[#dedede] bg-white text-[#333333] max-w-[280px] truncate"
              >
                {u}
              </span>
            ))}
        </div>
      </div>
    </div>
  );
};
