import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldAlert, ShieldCheck, ArrowRight } from 'lucide-react';
import { apiClient } from '../api/client';
import { DetectAccountDetail, VerificationReviewSummary } from '../types';
import { DetectPriorityBadge, VerifyAssessmentBadge } from './DetectPriorityBadge';

/** Non-intrusive DETECT & VERIFY reference card inside an existing InvestigationCase.
 *  Strictly separate from the case's existing AML risk score, agent trail, and STR decision. */
export const CaseDetectVerifyPanel: React.FC<{
  caseId: string;
  subjectAccounts: string[];
}> = ({ caseId, subjectAccounts }) => {
  const navigate = useNavigate();
  const [detectInfo, setDetectInfo] = useState<DetectAccountDetail | null>(null);
  const [reviews, setReviews] = useState<VerificationReviewSummary[]>([]);
  const [loaded, setLoaded] = useState(false);

  const primaryAccount = subjectAccounts[0] || null;

  useEffect(() => {
    let cancelled = false;
    const tasks: Promise<any>[] = [
      apiClient.listVerificationReviews({ case_id: caseId, limit: 10 }).catch(() => ({ items: [] })),
    ];
    if (primaryAccount) {
      tasks.push(apiClient.getDetectAccountDetail(primaryAccount).catch(() => null));
      tasks.push(apiClient.listVerificationReviews({ account_id: primaryAccount, limit: 10 }).catch(() => ({ items: [] })));
    }
    Promise.all(tasks).then(([byCase, det, byAcc]) => {
      if (cancelled) return;
      const merged: VerificationReviewSummary[] = [];
      const seen = new Set<string>();
      for (const item of [...(byCase?.items || []), ...(byAcc?.items || [])]) {
        if (!seen.has(item.verification_id)) {
          seen.add(item.verification_id);
          merged.push(item);
        }
      }
      setReviews(merged);
      setDetectInfo(det || null);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [caseId, primaryAccount]);

  if (!loaded || (!detectInfo && reviews.length === 0)) {
    return null;
  }

  return (
    <section className="brutal-card p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ebebeb] pb-2.5">
        <div>
          <h3 className="font-display text-sm font-bold uppercase tracking-wide text-[#070707]">
            Linked DETECT Priority &amp; VERIFY Evidence
          </h3>
          <p className="font-mono text-[10px] text-[#898989]">
            Separate deterministic triage &amp; evidence review (independent from AML risk score &amp; STR decision).
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/detect')}
          className="px-3 py-1.5 rounded-[6px] border border-[#dedede] bg-white hover:border-[#009bbe] hover:text-[#009bbe] font-mono text-[10px] font-bold uppercase inline-flex items-center gap-1 transition-colors"
        >
          Open DETECT <ArrowRight className="h-3 w-3" />
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-xs">
        {detectInfo && (
          <div className="rounded-xl border border-[#dedede] p-3.5 space-y-1.5 bg-[#f5f5f5]/60">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold uppercase inline-flex items-center gap-1.5 text-[#070707]">
                <ShieldAlert className="h-3.5 w-3.5 text-[#e74a44]" /> DETECT ({detectInfo.account_id})
              </span>
              <DetectPriorityBadge priority={detectInfo.priority_band} score={detectInfo.total_score} size="sm" />
            </div>
            <div className="text-[11px] text-[#696969]">
              Eval: {detectInfo.evaluation_id} · Sufficiency: <strong className="text-[#070707]">{detectInfo.data_sufficiency}</strong>
            </div>
          </div>
        )}

        <div className="rounded-xl border border-[#dedede] p-3.5 space-y-1.5 bg-[#f5f5f5]/60">
          <div className="font-bold uppercase inline-flex items-center gap-1.5 text-[#070707]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#009bbe]" /> VERIFY Reviews ({reviews.length})
          </div>
          {reviews.length === 0 ? (
            <div className="text-[11px] text-[#898989]">No VERIFY reviews recorded yet.</div>
          ) : (
            <div className="space-y-1.5">
              {reviews.slice(0, 3).map((r) => (
                <div key={r.verification_id} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => navigate(`/verify/${r.verification_id}`)}
                    className="text-[#009bbe] hover:underline font-bold"
                  >
                    {r.verification_id} ({r.workflow_status})
                  </button>
                  <VerifyAssessmentBadge assessment={r.assessment} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
