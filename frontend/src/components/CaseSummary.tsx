import React from 'react';
import { Clock, AlertTriangle } from 'lucide-react';
import { InvestigationCaseDetail } from '../types';
import { NetworkGraphView } from './NetworkGraphView';
import { AiSourceBadge } from './AiSourceBadge';
import { TIER_LABEL } from '../labels';

/**
 * AI-First Case Summary:
 * - Recommendation + Tier + AI Confidence + File-By Date (7 working days) + Provenance badge
 * - Top-5 SHAP plain-English risk drivers (ML Model)
 * - Corroboration safety downgrade notice when applied
 * - Ledger-verified facts (Deterministic Fact Checker)
 * - What the AI was unsure about (uncertainty_notes)
 */
export const CaseSummary: React.FC<{ caseData: InvestigationCaseDetail }> = ({ caseData }) => {
  const report = caseData.sar_narrative_json || {};
  const decision = report.filing_decision || {};
  const verification = report.verification || {};
  const claims: any[] = report.claims || [];
  const claimStatus: Record<string, string> = Object.fromEntries(claims.map((c) => [c.claim_id, c.status]));
  const isStr = decision.decision === 'FILE_STR';
  const blocked = verification.approval_status === 'BLOCKED_UNVERIFIED_CLAIMS';
  const grounds: any[] = report.grounds_of_suspicion || [];
  const graphData = caseData.subagent_evidence_json?.graph_data || {};

  const shapReasons: Array<{
    feature: string;
    plain_english?: string;
    shap_value?: number;
    direction?: string;
    value?: number;
  }> = report.shap_top_reasons || caseData.reasoning_json?.shap_top_reasons || [];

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

  if (!decision.decision) {
    return (
      <div className="p-6 brutal-card text-sm font-mono">
        This case has no structured AI summary yet. Inspect “STR draft” or “Audit”.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Recommendation Banner */}
      <div
        className={`p-6 rounded-3xl border-2 border-[#1f5757] shadow-brutal ${
          isStr ? 'bg-[#1f5757] text-white' : 'bg-[#d9f4cd] text-[#1f5757]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`font-mono text-[11px] font-bold uppercase px-3 py-0.5 rounded-full border-2 ${
                isStr ? 'border-[#5cfbb0] bg-[#5cfbb0] text-[#1f5757]' : 'border-[#1f5757] bg-[#1f5757] text-[#5cfbb0]'
              }`}
            >
              {isStr ? 'ACTION: FILE STR' : 'ACTION: NO FILE'}
            </span>
            {decision.tier && (
              <span
                className={`font-mono text-[11px] font-bold uppercase px-3 py-0.5 rounded-full border-2 ${
                  isStr ? 'border-[#c2f6ff] bg-[#c2f6ff] text-[#1f5757]' : 'border-[#1f5757] bg-white text-[#1f5757]'
                }`}
              >
                {TIER_LABEL[decision.tier] ?? decision.tier}
              </span>
            )}
            <span
              className={`font-mono text-[11px] font-bold uppercase px-3 py-0.5 rounded-full border-2 tabular-nums ${
                isStr ? 'border-[#c2dcff] bg-[#c2dcff] text-[#1f5757]' : 'border-[#1f5757] bg-[#c2dcff] text-[#1f5757]'
              }`}
            >
              AI CONFIDENCE: {aiConfidence}%
            </span>
            <AiSourceBadge mode={filingMode} inverted={isStr} />
          </div>

          {fileByDate && (
            <span
              className="inline-flex items-center gap-1.5 font-mono text-xs font-bold uppercase px-3.5 py-1 rounded-full border-2 border-[#1f5757] bg-[#fce2e8] text-[#1f5757]"
            >
              <Clock className="h-3.5 w-3.5" />
              FILE BY {fileByDate} (7 WORKING DAYS)
            </span>
          )}
        </div>

        <h3 className="font-display text-lg font-bold uppercase tracking-tight mt-3">
          {isStr ? 'Recommendation: File STR with FIU-IND' : 'Recommendation: Do not file — close with written memo'}
        </h3>
        {decision.recommended_action && (
          <p className="text-sm mt-1 opacity-90">{decision.recommended_action}</p>
        )}
        {decision.downgraded_by_corroboration_rule && (
          <div className="mt-3 p-3 rounded-2xl border-2 border-dashed border-current font-mono text-xs">
            <strong>[CORROBORATION SAFETY CHECK]</strong>{' '}
            {decision.downgrade_reason ||
              'ML recommended filing, but the deterministic corroboration rule downgraded to NO_FILE due to insufficient corroborated ledger red flags.'}
          </div>
        )}
      </div>

      {/* Top-5 SHAP Plain-English Risk Drivers */}
      {shapReasons.length > 0 && (
        <section className="brutal-card p-6 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-dashed border-black pb-2.5">
            <div>
              <h3 className="font-mono text-xs font-bold uppercase tracking-wider">
                Top reasons driving risk score (SHAP explanations)
              </h3>
              <p className="font-mono text-[11px] opacity-80">
                Additive per-feature contributions from the supervised ML risk model
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold tabular-nums px-3 py-0.5 rounded-full border-2 border-black">
                SCORE {Math.round(caseData.final_risk_score)} / 100
              </span>
              <AiSourceBadge mode="ml" label="ML MODEL" />
            </div>
          </div>
          <ul className="space-y-2">
            {shapReasons.slice(0, 5).map((r, i) => {
              const delta = Number(r.shap_value ?? 0);
              const positive = delta >= 0;
              return (
                <li
                  key={`${r.feature}-${i}`}
                  className={`p-3 rounded-2xl border-2 border-[#1f5757] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                    positive ? 'bg-[#edcbf6]/35' : 'bg-[#c2ffe1]/45'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <span
                      className={`mt-0.5 h-5 w-5 rounded-full font-mono text-[10px] font-bold border-2 border-[#1f5757] flex items-center justify-center shrink-0 ${
                        positive ? 'bg-[#fce2e8] text-[#1f5757]' : 'bg-[#5cfbb0] text-[#1f5757]'
                      }`}
                    >
                      {positive ? '+' : '−'}
                    </span>
                    <div>
                      <div className="font-medium leading-snug">
                        {r.plain_english || r.feature.replace(/_/g, ' ')}
                      </div>
                      <div className="font-mono text-[10px] opacity-75">
                        feature: {r.feature}
                        {r.value !== undefined ? ` = ${Number(r.value).toFixed(2)}` : ''}
                      </div>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] font-bold tabular-nums px-2.5 py-0.5 rounded-full border border-[#1f5757] bg-white shrink-0 self-start sm:self-center">
                    {positive ? '+' : ''}
                    {delta.toFixed(3)} log-odds
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Grounds + Ledger-verified facts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="brutal-card p-6 space-y-3.5">
          <div className="flex items-center justify-between gap-2 border-b-2 border-dashed border-black pb-2.5">
            <h3 className="font-mono text-xs font-bold uppercase tracking-wider">
              {isStr ? 'Grounds of suspicion' : 'Reasons for closure'}
            </h3>
            <div className="flex items-center gap-1.5">
              <AiSourceBadge mode={report.mode || filingMode} />
              <span className="font-mono text-[11px] font-bold tabular-nums px-2.5 py-0.5 rounded-full border border-black">
                {isStr ? grounds.length : (decision.reasons || []).length}
              </span>
            </div>
          </div>
          <ul className="space-y-2.5">
            {isStr
              ? grounds.map((g, i) => {
                  const ok = !g.claim_id || claimStatus[g.claim_id] === 'VERIFIED';
                  return (
                    <li key={i} className="flex items-start gap-2.5 text-sm leading-snug">
                      <span
                        className={`mt-0.5 h-5 w-5 rounded-full font-mono text-[10px] font-bold border-2 border-black flex items-center justify-center shrink-0 ${
                          ok ? 'bg-white text-black' : 'bg-black text-white'
                        }`}
                      >
                        {ok ? '✓' : '✕'}
                      </span>
                      <span>{g.description}</span>
                    </li>
                  );
                })
              : (decision.reasons || []).map((r: string, i: number) => (
                  <li key={i} className="flex items-start gap-2.5 text-sm leading-snug">
                    <span className="mt-0.5 h-5 w-5 rounded-full font-mono text-[10px] font-bold border-2 border-black bg-white text-black flex items-center justify-center shrink-0">
                      ✓
                    </span>
                    <span>{r}</span>
                  </li>
                ))}
          </ul>
        </section>

        <section className="brutal-card p-6 space-y-3.5">
          <div className="flex items-center justify-between gap-2 border-b-2 border-dashed border-black pb-2.5">
            <h3 className="font-mono text-xs font-bold uppercase tracking-wider">Ledger-verified facts</h3>
            <div className="flex items-center gap-1.5">
              <AiSourceBadge mode="deterministic" label="FACT CHECKER" />
              <span
                className={`font-mono text-[11px] font-bold tabular-nums px-3 py-0.5 rounded-full border-2 border-[#1f5757] ${
                  blocked ? 'bg-[#fce2e8] text-[#1f5757]' : 'bg-[#5cfbb0] text-[#1f5757]'
                }`}
              >
                {verification.verified_claims ?? 0}/{verification.total_claims ?? 0} VERIFIED
              </span>
            </div>
          </div>
          <ul className="space-y-2.5">
            {claims.map((c) => {
              const ok = c.status === 'VERIFIED';
              return (
                <li key={c.claim_id} className="flex items-start gap-2.5 text-sm leading-snug">
                  <span
                    className={`mt-0.5 h-5 w-5 rounded-full font-mono text-[10px] font-bold border-2 border-[#1f5757] flex items-center justify-center shrink-0 ${
                      ok ? 'bg-[#5cfbb0] text-[#1f5757]' : 'bg-[#fce2e8] text-[#1f5757]'
                    }`}
                  >
                    {ok ? '✓' : '✕'}
                  </span>
                  <div className="flex-1 min-w-0">
                    <span>{c.text}</span>
                    <span className="ml-2 font-mono text-[10px] font-bold px-2 py-0.5 rounded-full border border-black">
                      {c.evidence_ids?.length ?? 0} rec
                    </span>
                    {!ok &&
                      (c.verification_notes || []).map((n: string, i: number) => (
                        <span
                          key={i}
                          className="block font-mono text-xs font-bold bg-black text-white px-3 py-1 rounded-xl mt-1"
                        >
                          [!] {n}
                        </span>
                      ))}
                  </div>
                </li>
              );
            })}
          </ul>
          {blocked && (
            <div className="px-4 py-2.5 rounded-2xl border-2 border-black bg-black text-white font-mono text-xs">
              [APPROVAL BLOCKED] One or more claims failed deterministic ledger verification. Approve is disabled.
            </div>
          )}
        </section>
      </div>

      {/* What the AI was unsure about */}
      <section className="rounded-3xl border-2 border-[#1f5757] shadow-brutal bg-[#fce2e8]/55 p-5 space-y-2.5">
        <div className="flex items-center justify-between gap-2 border-b-2 border-dashed border-black pb-2">
          <h3 className="font-mono text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5" />
            What the AI was unsure about
          </h3>
          <AiSourceBadge mode={caseData.reasoning_json?.mode || report.mode || 'fallback'} />
        </div>
        {uncertaintyNotes.length > 0 ? (
          <ul className="list-disc pl-5 space-y-1 text-xs font-mono">
            {uncertaintyNotes.map((note, idx) => (
              <li key={idx}>{note}</li>
            ))}
          </ul>
        ) : (
          <p className="text-xs font-mono opacity-80">
            No additional uncertainty flags recorded; note that external PEP/sanctions screening uses mocked data and
            human review is still required before FIU-IND filing.
          </p>
        )}
      </section>

      {/* Money Flow Network Preview */}
      {graphData.nodes?.length > 0 && (
        <section className="brutal-card p-6 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-dashed border-black pb-2.5">
            <h3 className="font-mono text-xs font-bold uppercase tracking-wider">
              Money-flow network (2-hop preview)
            </h3>
            <span className="font-mono text-[11px] px-3 py-0.5 rounded-full border border-black">
              ARROW WIDTH = INR VOLUME · FULL TRACE IN “MONEY TRAIL” TAB
            </span>
          </div>
          <NetworkGraphView graphData={graphData} />
        </section>
      )}
    </div>
  );
};
