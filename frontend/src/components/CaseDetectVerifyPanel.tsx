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
      <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-dashed border-black pb-2">
        <div>
          <h3 className="font-display text-sm font-bold uppercase tracking-wide">
            Linked DETECT Priority &amp; VERIFY Evidence Reference
          </h3>
          <p className="font-mono text-[11px]">
            Separate deterministic triage &amp; evidence-review records (never modifies this case’s AML risk score or STR filing decision).
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/detect')}
          className="px-3 py-1 rounded-full border-2 border-black bg-white hover:bg-black hover:text-white font-mono text-[10px] font-bold uppercase inline-flex items-center gap-1"
        >
          Open DETECT <ArrowRight className="h-3 w-3" />
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-xs">
        {detectInfo && (
          <div className="rounded-xl border-2 border-black p-3.5 space-y-1.5 bg-white">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold uppercase inline-flex items-center gap-1.5">
                <ShieldAlert className="h-3.5 w-3.5" /> DETECT ({detectInfo.account_id})
              </span>
              <DetectPriorityBadge priority={detectInfo.priority_band} score={detectInfo.total_score} size="sm" />
            </div>
            <div className="text-[11px]">
              Eval: {detectInfo.evaluation_id} · Data Sufficiency: <strong>{detectInfo.data_sufficiency}</strong>
            </div>
          </div>
        )}

        <div className="rounded-xl border-2 border-black p-3.5 space-y-1.5 bg-white">
          <div className="font-bold uppercase inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5" /> VERIFY Reviews ({reviews.length})
          </div>
          {reviews.length === 0 ? (
            <div className="text-[11px]">No VERIFY reviews recorded for this account/case yet.</div>
          ) : (
            <div className="space-y-1.5">
              {reviews.slice(0, 3).map((r) => (
                <div key={r.verification_id} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => navigate(`/verify/${r.verification_id}`)}
                    className="underline font-bold"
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
