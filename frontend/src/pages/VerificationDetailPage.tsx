import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Save,
  CheckCircle2,
  RotateCcw,
  Upload,
  Paperclip,
  Briefcase,
  Download,
  AlertTriangle,
  ExternalLink,
  Plus,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { getDemoSession } from '../auth/demoAuth';
import {
  VerificationReviewDetail,
  VerifyAssessment,
  VerifyCheckStatus,
  VerifyCheckType,
  VerifyWorkflowStatus,
} from '../types';
import { DetectPriorityBadge, DetectRuleStatusPill, VerifyAssessmentBadge } from '../components/DetectPriorityBadge';

const CHECK_LABELS: Record<VerifyCheckType, { title: string; subtitle: string }> = {
  SOURCE_OF_FUNDS: { title: '1. Source of Funds', subtitle: 'Incoming/outgoing ledger, intermediaries & complaint-linked paths' },
  CUSTOMER_KYC_PROFILE: { title: '2. Customer & KYC Profile', subtitle: 'Documented profile vs observed transactions (no demographic proxies)' },
  DEVICE_ACCOUNT_ACCESS: { title: '3. Device & Account Access', subtitle: 'Bank-provided security/ATO records (no live telemetry or secrets)' },
  TRANSACTION_PURPOSE: { title: '4. Transaction Purpose (Evidence Vault)', subtitle: 'Invoices, receipts & commercial records (hash = integrity only)' },
  ACCOUNT_HOLDER_INVOLVEMENT: { title: '5. Account Holder Involvement', subtitle: 'Customer explanations, deception/compromise reports & human review' },
};

const CHECK_STATUS_OPTIONS: VerifyCheckStatus[] = [
  'NOT_REVIEWED',
  'EVIDENCE_UNAVAILABLE',
  'EVIDENCE_SUPPORTS_EXPLANATION',
  'EVIDENCE_RAISES_CONCERNS',
  'CONFLICTING_EVIDENCE',
];

const WORKFLOW_EDIT_STATUSES: VerifyWorkflowStatus[] = [
  'OPEN',
  'EVIDENCE_COLLECTION',
  'UNDER_REVIEW',
  'PENDING_INFORMATION',
];

const ASSESSMENT_OPTIONS: Array<{ value: VerifyAssessment; label: string }> = [
  { value: 'LEGITIMATE_ACTIVITY_SUPPORTED', label: 'Legitimate Activity Supported' },
  { value: 'SUSPECTED_KNOWING_MULE_ACTIVITY', label: 'Suspected Knowing Mule Activity' },
  { value: 'SUSPECTED_UNWITTING_MULE_ACTIVITY', label: 'Suspected Unwitting Mule Activity' },
  { value: 'SUSPECTED_ACCOUNT_COMPROMISE', label: 'Suspected Account Compromise' },
  { value: 'INSUFFICIENT_EVIDENCE', label: 'Insufficient Evidence' },
];

export const VerificationDetailPage: React.FC = () => {
  const { verificationId } = useParams<{ verificationId: string }>();
  const navigate = useNavigate();
  const session = getDemoSession();
  const isReadOnly = session?.role === 'Compliance Auditor';

  const [review, setReview] = useState<VerificationReviewDetail | null>(null);
  const [vaultEvidence, setVaultEvidence] = useState<any[]>([]);
  const [caseTasks, setCaseTasks] = useState<any[]>([]);
  const [caseComments, setCaseComments] = useState<any[]>([]);

  // Editable draft state
  const [workflowStatus, setWorkflowStatus] = useState<VerifyWorkflowStatus>('OPEN');
  const [assignedTo, setAssignedTo] = useState('');
  const [observations, setObservations] = useState('');
  const [limitations, setLimitations] = useState('');
  const [kycAssessment, setKycAssessment] = useState('');
  const [checkDrafts, setCheckDrafts] = useState<Record<string, { status: VerifyCheckStatus; notes: string }>>({});
  const [involvementDraft, setInvolvementDraft] = useState<Record<string, any>>({});

  // Evidence linking / uploading
  const [selectedExistingEvId, setSelectedExistingEvId] = useState('');
  const [evCheckType, setEvCheckType] = useState<VerifyCheckType>('TRANSACTION_PURPOSE');
  const [evManualVal, setEvManualVal] = useState('UNVALIDATED');
  const [evLinkNotes, setEvLinkNotes] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadDesc, setUploadDesc] = useState('');
  const [uploadTags, setUploadTags] = useState('invoice,purpose');

  // Decision / Reopen / Case actions
  const [decisionAssessment, setDecisionAssessment] = useState<VerifyAssessment>('INSUFFICIENT_EVIDENCE');
  const [decisionJustification, setDecisionJustification] = useState('');
  const [reopenReason, setReopenReason] = useState('');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newCommentBody, setNewCommentBody] = useState('');

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const hydrate = useCallback((data: VerificationReviewDetail) => {
    setReview(data);
    setWorkflowStatus(data.workflow_status);
    setAssignedTo(data.assigned_investigator || '');
    setObservations(data.reviewer_observations || '');
    setLimitations(data.limitations || '');
    setKycAssessment(data.kyc_profile_assessment || '');
    setDecisionAssessment(data.assessment || 'INSUFFICIENT_EVIDENCE');
    setDecisionJustification(data.assessment_justification || '');
    setInvolvementDraft(data.involvement_findings || {});
    const drafts: Record<string, { status: VerifyCheckStatus; notes: string }> = {};
    for (const chk of data.evidence_checks || []) {
      drafts[chk.check_type] = { status: chk.status, notes: chk.notes || '' };
    }
    setCheckDrafts(drafts);
  }, []);

  const loadAll = useCallback(async () => {
    if (!verificationId) return;
    setLoading(true);
    setError(null);
    try {
      const [det, allEv] = await Promise.all([
        apiClient.getVerificationReview(verificationId),
        apiClient.listEvidence().catch(() => []),
      ]);
      hydrate(det);
      setVaultEvidence(allEv);
      if (det.case_id) {
        const [tasks, comments] = await Promise.all([
          apiClient.getCaseTasks(det.case_id).catch(() => []),
          apiClient.getCaseComments(det.case_id).catch(() => []),
        ]);
        setCaseTasks(tasks);
        setCaseComments(comments);
      } else {
        setCaseTasks([]);
        setCaseComments([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setReview(null);
    } finally {
      setLoading(false);
    }
  }, [verificationId, hydrate]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const isCompleted = review?.workflow_status === 'REVIEW_COMPLETED';
  const canEdit = !isReadOnly && !isCompleted;

  const handleSaveProgress = async () => {
    if (!verificationId || !review) return;
    setBusy(true);
    setError(null);
    setSavedMsg(null);
    try {
      const updated = await apiClient.updateVerificationReview(verificationId, {
        workflow_status: workflowStatus === 'REVIEW_COMPLETED' ? undefined : workflowStatus,
        assigned_investigator: assignedTo,
        reviewer_observations: observations,
        limitations,
        kyc_profile_assessment: kycAssessment || undefined,
        involvement_findings: involvementDraft,
        evidence_checks: Object.entries(checkDrafts).map(([check_type, val]) => ({
          check_type,
          status: val.status,
          notes: val.notes,
        })),
      });
      hydrate(updated);
      setSavedMsg('Review progress saved and audited.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAssociateExisting = async () => {
    if (!verificationId || !selectedExistingEvId) return;
    setBusy(true);
    setError(null);
    setSavedMsg(null);
    try {
      const updated = await apiClient.associateVerifyEvidence(verificationId, {
        evidence_id: selectedExistingEvId,
        check_type: evCheckType,
        manual_validation_status: evManualVal,
        notes: evLinkNotes,
      });
      hydrate(updated);
      setSelectedExistingEvId('');
      setEvLinkNotes('');
      setSavedMsg('Evidence Vault document linked to verification review.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUploadAndLink = async () => {
    if (!verificationId || !review || !uploadFile) return;
    setBusy(true);
    setError(null);
    setSavedMsg(null);
    try {
      const uploaded = await apiClient.uploadEvidence({
        file: uploadFile,
        case_id: review.case_id || undefined,
        account_id: review.account_id,
        description: uploadDesc || `Uploaded via VERIFY review ${verificationId}`,
        tags: uploadTags,
      });
      const updated = await apiClient.associateVerifyEvidence(verificationId, {
        evidence_id: uploaded.evidence_id,
        check_type: evCheckType,
        manual_validation_status: evManualVal,
        notes: uploadDesc || 'Uploaded and linked via VERIFY workspace.',
      });
      hydrate(updated);
      setUploadFile(null);
      setUploadDesc('');
      setSavedMsg(`Uploaded ${uploaded.filename} (SHA-256 ${uploaded.sha256_hash.slice(0, 12)}…) and linked to review.`);
      const allEv = await apiClient.listEvidence().catch(() => []);
      setVaultEvidence(allEv);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteDecision = async () => {
    if (!verificationId) return;
    setBusy(true);
    setError(null);
    setSavedMsg(null);
    try {
      const updated = await apiClient.recordVerifyDecision(verificationId, {
        assessment: decisionAssessment,
        justification: decisionJustification,
        limitations,
      });
      hydrate(updated);
      setSavedMsg(
        `Authorized VERIFY assessment recorded (${updated.assessment}). Original DETECT score (${updated.original_detect_score}) remains unchanged.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReopen = async () => {
    if (!verificationId) return;
    setBusy(true);
    setError(null);
    setSavedMsg(null);
    try {
      const updated = await apiClient.reopenVerifyReview(verificationId, {
        justification: reopenReason,
        target_status: 'UNDER_REVIEW',
      });
      hydrate(updated);
      setReopenReason('');
      setSavedMsg('Review reopened with auditable state transition.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateOrOpenCase = async () => {
    if (!verificationId || !review) return;
    if (review.case_id) {
      navigate(`/investigations/${review.case_id}`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.linkOrCreateVerifyCase(verificationId, {
        priority: review.original_detect_priority,
        notes: `Case opened from VERIFY review ${verificationId} (DETECT score ${review.original_detect_score}).`,
      });
      setSavedMsg(`Linked investigation case ${res.case_id}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAddCaseTask = async () => {
    if (!review?.case_id || !newTaskTitle.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await apiClient.createCaseTask(review.case_id, {
        title: newTaskTitle.trim(),
        assigned_to: assignedTo || undefined,
        priority: review.original_detect_priority,
      });
      setNewTaskTitle('');
      setCaseTasks(await apiClient.getCaseTasks(review.case_id));
      setSavedMsg('Follow-up evidence request task added to linked case.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAddCaseComment = async () => {
    if (!review?.case_id || !newCommentBody.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await apiClient.createCaseComment(review.case_id, {
        body: newCommentBody.trim(),
        comment_type: 'OBSERVATION',
        linked_account_id: review.account_id,
      });
      setNewCommentBody('');
      setCaseComments(await apiClient.getCaseComments(review.case_id));
      setSavedMsg('Observation posted to linked investigation case.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="p-12 text-center font-mono text-xs">Loading VERIFY workspace…</div>;
  }

  if (!review) {
    return (
      <div className="brutal-card p-8 max-w-lg mx-auto mt-6 text-center space-y-4">
        <h2 className="font-display text-lg font-bold uppercase">Could not load verification review</h2>
        {error && <p className="font-mono text-xs">{error}</p>}
        <button
          type="button"
          onClick={() => navigate('/verify')}
          className="px-4 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn"
        >
          Back to VERIFY Queue
        </button>
      </div>
    );
  }

  const sof = review.components.source_of_funds || {};
  const kyc = review.components.customer_kyc_profile || {};
  const dev = review.components.device_account_access || {};
  const purpose = review.components.transaction_purpose || { linked_evidence: [], integrity_disclaimer: '' };
  const detectEv = review.detect_evaluation;

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('/verify')}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border-2 border-black bg-white hover:bg-black hover:text-white font-mono text-xs font-bold uppercase"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to VERIFY Queue
        </button>
        <div className="flex flex-wrap items-center gap-2">
          {!isReadOnly && (
            <button
              type="button"
              onClick={handleCreateOrOpenCase}
              disabled={busy}
              className="px-4 py-1.5 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white inline-flex items-center gap-1.5"
            >
              <Briefcase className="h-3.5 w-3.5" />
              {review.case_id ? `Open Case ${review.case_id}` : 'Create Investigation Case'}
            </button>
          )}
          {review.case_id && isReadOnly && (
            <button
              type="button"
              onClick={() => navigate(`/investigations/${review.case_id}`)}
              className="px-4 py-1.5 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white inline-flex items-center gap-1.5"
            >
              <Briefcase className="h-3.5 w-3.5" /> Open Case {review.case_id}
            </button>
          )}
        </div>
      </div>

      {/* Synthetic Warning */}
      {review.is_synthetic && (
        <div className="px-5 py-3 rounded-2xl border-2 border-dashed border-black bg-white font-mono text-xs flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            <strong>[SYNTHETIC DEMONSTRATION RECORD — {review.dataset_scope}]</strong> Not a real investigative finding or real customer record.
          </span>
        </div>
      )}

      {savedMsg && (
        <div className="px-5 py-3 rounded-2xl border-2 border-black bg-white font-mono text-xs shadow-brutal-sm">
          <strong>[SAVED]</strong> {savedMsg}
        </div>
      )}

      {error && (
        <div className="px-5 py-3 rounded-2xl border-2 border-black bg-black text-white font-mono text-xs">
          <strong>[ERROR]</strong> {error}
        </div>
      )}

      {/* D. COMPARISON PANEL: DETECT vs VERIFY */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="brutal-card p-5 space-y-2.5">
          <div className="font-mono text-[10px] font-bold uppercase tracking-widest">
            DETECT · INVESTIGATION PRIORITY BASED ON TRANSACTION PATTERNS
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-display text-lg font-bold uppercase">{review.account_id}</div>
              <div className="font-mono text-xs">{kyc.full_name} · Eval {review.detect_evaluation_id}</div>
            </div>
            <DetectPriorityBadge priority={review.original_detect_priority} score={review.original_detect_score} />
          </div>
          <p className="font-mono text-[11px] border-t border-dashed border-black pt-2">
            {review.comparison.immutability_notice}
          </p>
        </div>

        <div className="brutal-card p-5 space-y-2.5 bg-black text-white">
          <div className="font-mono text-[10px] font-bold uppercase tracking-widest">
            VERIFY · INVESTIGATION ASSESSMENT BASED ON REVIEWED EVIDENCE
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-display text-lg font-bold uppercase">
                {(review.assessment || 'PENDING_ASSESSMENT').replace(/_/g, ' ')}
              </div>
              <div className="font-mono text-xs">
                Workflow Status: <strong>{review.workflow_status.replace(/_/g, ' ')}</strong> · Review {review.verification_id}
              </div>
            </div>
            <span className="px-3 py-1 rounded-full border-2 border-white font-mono text-[10px] font-bold uppercase">
              {review.checks_reviewed_count}/{review.total_checks_count} CHECKS
            </span>
          </div>
          <p className="font-mono text-[11px] border-t border-dashed border-white/50 pt-2 opacity-90">
            Evidence-based human assessment — does not modify DETECT score, account balance, account status, or STR filing decisions.
          </p>
        </div>
      </section>

      {/* Original Four DETECT Rule Explanations */}
      {detectEv && (
        <section className="brutal-card p-5 space-y-3">
          <h2 className="font-display text-sm font-bold uppercase tracking-wide border-b-2 border-dashed border-black pb-2">
            Original DETECT Four-Rule Breakdown (Score {detectEv.total_score}/100 · {detectEv.priority_band})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              detectEv.rule_results.complaint_convergence,
              detectEv.rule_results.rapid_outflow,
              detectEv.rule_results.frequency_spike,
              detectEv.rule_results.multi_sender_outflow,
            ].map((r: any, idx: number) => (
              <div key={idx} className="rounded-xl border-2 border-black p-3 space-y-1.5 bg-white">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-[10px] font-bold uppercase">{r?.rule_name}</span>
                </div>
                <DetectRuleStatusPill status={r?.status} points={r?.points} />
                <p className="text-[11px] leading-snug">{r?.explanation}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* FIVE VERIFY EVIDENCE SECTIONS */}
      <div className="space-y-4">
        {/* COMPONENT 1: SOURCE OF FUNDS */}
        <section className="brutal-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-dashed border-black pb-2">
            <div>
              <h2 className="font-display text-base font-bold uppercase">{CHECK_LABELS.SOURCE_OF_FUNDS.title}</h2>
              <p className="font-mono text-[11px]">{CHECK_LABELS.SOURCE_OF_FUNDS.subtitle}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('/fund-flow')}
                className="px-3 py-1 rounded-full border-2 border-black bg-white hover:bg-black hover:text-white font-mono text-[10px] font-bold uppercase inline-flex items-center gap-1"
              >
                Fund Flow Module <ExternalLink className="h-3 w-3" />
              </button>
              <select
                aria-label="Source of funds check status"
                disabled={!canEdit}
                value={checkDrafts.SOURCE_OF_FUNDS?.status || 'NOT_REVIEWED'}
                onChange={(e) =>
                  setCheckDrafts((prev) => ({
                    ...prev,
                    SOURCE_OF_FUNDS: { ...(prev.SOURCE_OF_FUNDS || { notes: '' }), status: e.target.value as VerifyCheckStatus },
                  }))
                }
                className="px-3 py-1 rounded-full border-2 border-black bg-white font-mono text-[10px] font-bold uppercase disabled:opacity-50"
              >
                {CHECK_STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-xs">
            <div className="rounded-xl border border-black p-3 space-y-1">
              <div className="font-bold uppercase">
                Observable Source Accounts ({(sof.observable_source_accounts || []).length})
              </div>
              <div className="text-[11px]">
                {(sof.observable_source_accounts || []).join(', ') || 'None observed'}
              </div>
              <div className="font-bold uppercase pt-1">
                Intermediary Accounts ({(sof.intermediary_accounts || []).length})
              </div>
              <div className="text-[11px]">{(sof.intermediary_accounts || []).join(', ') || 'None observed'}</div>
            </div>
            <div className="rounded-xl border border-dashed border-black p-3 space-y-1">
              <div className="font-bold uppercase">Coverage Gaps &amp; Attribution Notice</div>
              {(sof.coverage_gaps || []).length > 0 ? (
                <ul className="list-disc pl-4 text-[11px] space-y-0.5">
                  {sof.coverage_gaps.map((g: string, i: number) => (
                    <li key={i}>{g}</li>
                  ))}
                </ul>
              ) : (
                <div className="text-[11px]">No dataset coverage gaps flagged for this account.</div>
              )}
              <p className="text-[10px] italic pt-1">{sof.attribution_notice}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 font-mono text-[11px]">
            <div className="rounded-xl border border-black overflow-hidden">
              <div className="bg-black text-white px-3 py-1.5 font-bold uppercase">
                Incoming Transactions ({(sof.incoming_transactions || []).length})
              </div>
              <div className="max-h-44 overflow-y-auto divide-y divide-black">
                {(sof.incoming_transactions || []).length === 0 ? (
                  <div className="p-3">No incoming completed transfers in scope.</div>
                ) : (
                  sof.incoming_transactions.map((t: any) => (
                    <div key={t.txn_id} className="px-3 py-1.5 flex items-center justify-between gap-2">
                      <div className="min-w-0 truncate">
                        <strong>{t.txn_id}</strong> · {t.sender_account_id} → INR {t.amount}
                      </div>
                      <span className="shrink-0 text-[9px] px-2 py-0.5 rounded-full border border-black font-bold">
                        {t.relationship_classification.replace(/_/g, ' ')}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div className="rounded-xl border border-black overflow-hidden">
              <div className="bg-black text-white px-3 py-1.5 font-bold uppercase">
                Outgoing Transactions ({(sof.outgoing_transactions || []).length})
              </div>
              <div className="max-h-44 overflow-y-auto divide-y divide-black">
                {(sof.outgoing_transactions || []).length === 0 ? (
                  <div className="p-3">No outgoing completed transfers in scope.</div>
                ) : (
                  sof.outgoing_transactions.map((t: any) => (
                    <div key={t.txn_id} className="px-3 py-1.5 flex items-center justify-between gap-2">
                      <div className="min-w-0 truncate">
                        <strong>{t.txn_id}</strong> → {t.receiver_account_id} · INR {t.amount}
                      </div>
                      <span className="shrink-0 text-[9px] px-2 py-0.5 rounded-full border border-black font-bold">
                        {t.relationship_classification.replace(/_/g, ' ')}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          <textarea
            disabled={!canEdit}
            rows={2}
            value={checkDrafts.SOURCE_OF_FUNDS?.notes || ''}
            onChange={(e) =>
              setCheckDrafts((prev) => ({
                ...prev,
                SOURCE_OF_FUNDS: { ...(prev.SOURCE_OF_FUNDS || { status: 'NOT_REVIEWED' }), notes: e.target.value },
              }))
            }
            placeholder="Investigator notes on source of funds & relationship verification…"
            className="w-full p-3 rounded-xl border-2 border-black font-mono text-xs disabled:opacity-60"
          />
        </section>

        {/* COMPONENT 2: CUSTOMER & KYC PROFILE */}
        <section className="brutal-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-dashed border-black pb-2">
            <div>
              <h2 className="font-display text-base font-bold uppercase">{CHECK_LABELS.CUSTOMER_KYC_PROFILE.title}</h2>
              <p className="font-mono text-[11px]">{CHECK_LABELS.CUSTOMER_KYC_PROFILE.subtitle}</p>
            </div>
            <select
              aria-label="KYC profile check status"
              disabled={!canEdit}
              value={checkDrafts.CUSTOMER_KYC_PROFILE?.status || 'NOT_REVIEWED'}
              onChange={(e) =>
                setCheckDrafts((prev) => ({
                  ...prev,
                  CUSTOMER_KYC_PROFILE: { ...(prev.CUSTOMER_KYC_PROFILE || { notes: '' }), status: e.target.value as VerifyCheckStatus },
                }))
              }
              className="px-3 py-1 rounded-full border-2 border-black bg-white font-mono text-[10px] font-bold uppercase disabled:opacity-50"
            >
              {CHECK_STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {st.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 font-mono text-xs">
            <div className="p-2.5 rounded-xl border border-black">
              <div className="text-[10px] uppercase">Customer ID</div>
              <div className="font-bold truncate">{kyc.customer_id || '—'}</div>
            </div>
            <div className="p-2.5 rounded-xl border border-black">
              <div className="text-[10px] uppercase">KYC Status</div>
              <div className="font-bold">{kyc.kyc_status || '—'}</div>
            </div>
            <div className="p-2.5 rounded-xl border border-black">
              <div className="text-[10px] uppercase">Occupation</div>
              <div className="font-bold truncate">{kyc.occupation || '—'}</div>
            </div>
            <div className="p-2.5 rounded-xl border border-black">
              <div className="text-[10px] uppercase">Account Type</div>
              <div className="font-bold">{kyc.account_type || '—'}</div>
            </div>
            <div className="p-2.5 rounded-xl border border-black">
              <div className="text-[10px] uppercase">Account Status</div>
              <div className="font-bold">{kyc.account_status || '—'}</div>
            </div>
            <div className="p-2.5 rounded-xl border border-black">
              <div className="text-[10px] uppercase">Opened</div>
              <div className="font-bold">{kyc.account_opened_at ? kyc.account_opened_at.slice(0, 10) : '—'}</div>
            </div>
          </div>

          {kyc.kyc_notes && (
            <div className="p-3 rounded-xl border border-dashed border-black font-mono text-xs">
              <strong>Documented Profile Notes:</strong> {kyc.kyc_notes}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <label className="font-mono text-xs font-bold uppercase">Profile Consistency Finding:</label>
            <select
              aria-label="KYC profile consistency assessment"
              disabled={!canEdit}
              value={kycAssessment}
              onChange={(e) => setKycAssessment(e.target.value)}
              className="px-3.5 py-1.5 rounded-full border-2 border-black bg-white font-mono text-xs font-bold uppercase disabled:opacity-50"
            >
              <option value="">Not classified yet</option>
              <option value="CONSISTENT_WITH_DOCUMENTED_PROFILE">Consistent with documented profile</option>
              <option value="REQUIRES_CLARIFICATION">Requires clarification</option>
              <option value="INCONSISTENT_WITH_DOCUMENTED_PROFILE">Inconsistent with documented profile</option>
              <option value="INSUFFICIENT_INFORMATION">Insufficient information</option>
            </select>
          </div>
          <p className="font-mono text-[10px] italic">{kyc.governance_notice}</p>
        </section>

        {/* COMPONENT 3: DEVICE & ACCOUNT ACCESS */}
        <section className="brutal-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-dashed border-black pb-2">
            <div>
              <h2 className="font-display text-base font-bold uppercase">{CHECK_LABELS.DEVICE_ACCOUNT_ACCESS.title}</h2>
              <p className="font-mono text-[11px]">{CHECK_LABELS.DEVICE_ACCOUNT_ACCESS.subtitle}</p>
            </div>
            <select
              aria-label="Device access check status"
              disabled={!canEdit}
              value={checkDrafts.DEVICE_ACCOUNT_ACCESS?.status || 'EVIDENCE_UNAVAILABLE'}
              onChange={(e) =>
                setCheckDrafts((prev) => ({
                  ...prev,
                  DEVICE_ACCOUNT_ACCESS: { ...(prev.DEVICE_ACCOUNT_ACCESS || { notes: '' }), status: e.target.value as VerifyCheckStatus },
                }))
              }
              className="px-3 py-1 rounded-full border-2 border-black bg-white font-mono text-[10px] font-bold uppercase disabled:opacity-50"
            >
              {CHECK_STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {st.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </div>

          {!dev.available ? (
            <div className="p-4 rounded-xl border-2 border-dashed border-black font-mono text-xs">
              <strong>Device and account-access evidence unavailable.</strong> Attach authorized bank-provided security/ATO records via the Evidence Vault below (tagged with <code>device</code> or <code>security</code>).
            </div>
          ) : (
            <div className="space-y-2 font-mono text-xs">
              <div className="p-3 rounded-xl border border-black bg-white">{dev.notice}</div>
              {(dev.records || []).map((rec: any, idx: number) => (
                <div key={idx} className="p-3 rounded-xl border border-black space-y-0.5">
                  <div className="font-bold uppercase">
                    {rec.record_type || 'SECURITY_RECORD'} · {rec.incident_ref || `#${idx + 1}`}
                  </div>
                  <div>{rec.summary}</div>
                </div>
              ))}
            </div>
          )}
          <p className="font-mono text-[10px] italic">{dev.collection_policy}</p>
        </section>

        {/* COMPONENT 4: TRANSACTION PURPOSE & EVIDENCE VAULT */}
        <section className="brutal-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-dashed border-black pb-2">
            <div>
              <h2 className="font-display text-base font-bold uppercase">{CHECK_LABELS.TRANSACTION_PURPOSE.title}</h2>
              <p className="font-mono text-[11px]">{CHECK_LABELS.TRANSACTION_PURPOSE.subtitle}</p>
            </div>
            <select
              aria-label="Transaction purpose check status"
              disabled={!canEdit}
              value={checkDrafts.TRANSACTION_PURPOSE?.status || 'NOT_REVIEWED'}
              onChange={(e) =>
                setCheckDrafts((prev) => ({
                  ...prev,
                  TRANSACTION_PURPOSE: { ...(prev.TRANSACTION_PURPOSE || { notes: '' }), status: e.target.value as VerifyCheckStatus },
                }))
              }
              className="px-3 py-1 rounded-full border-2 border-black bg-white font-mono text-[10px] font-bold uppercase disabled:opacity-50"
            >
              {CHECK_STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {st.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </div>

          <div className="p-3 rounded-xl border border-dashed border-black font-mono text-[11px]">
            {purpose.integrity_disclaimer}
          </div>

          {/* Linked Evidence List */}
          <div className="space-y-2">
            <div className="font-mono text-xs font-bold uppercase">
              Linked Evidence Vault Records ({purpose.linked_evidence.length})
            </div>
            {purpose.linked_evidence.length === 0 ? (
              <div className="p-3 rounded-xl border border-dashed border-black font-mono text-xs">
                No Digital Evidence Vault items linked to this review yet.
              </div>
            ) : (
              <div className="divide-y-2 divide-black border-2 border-black rounded-xl overflow-hidden font-mono text-xs">
                {purpose.linked_evidence.map((ev: any) => (
                  <div key={ev.evidence_id} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white">
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-bold flex flex-wrap items-center gap-2">
                        <span>{ev.filename}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full border border-black">{ev.evidence_id}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-black text-white">
                          {ev.manual_validation_status}
                        </span>
                      </div>
                      <div className="text-[10px] truncate">
                        SHA-256: <code>{ev.sha256_hash}</code> (integrity only) · Uploaded by {ev.uploaded_by}
                      </div>
                      {ev.validation_notes && <div className="text-[11px]">Note: {ev.validation_notes}</div>}
                    </div>
                    <button
                      type="button"
                      onClick={() => apiClient.downloadEvidence(ev.evidence_id, ev.filename)}
                      className="px-3 py-1 rounded-full border-2 border-black bg-white hover:bg-black hover:text-white text-[10px] font-bold uppercase inline-flex items-center gap-1 shrink-0"
                    >
                      <Download className="h-3 w-3" /> Download
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Associate Existing OR Upload New Evidence */}
          {canEdit && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t-2 border-dashed border-black">
              <div className="p-4 rounded-xl border-2 border-black space-y-2.5 font-mono text-xs">
                <div className="font-bold uppercase flex items-center gap-1.5">
                  <Paperclip className="h-3.5 w-3.5" /> Associate Existing Vault Evidence
                </div>
                <select
                  value={selectedExistingEvId}
                  onChange={(e) => setSelectedExistingEvId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border-2 border-black bg-white text-xs"
                >
                  <option value="">Select Evidence Vault item…</option>
                  {vaultEvidence.map((ev) => (
                    <option key={ev.evidence_id} value={ev.evidence_id}>
                      {ev.evidence_id} — {ev.filename} ({ev.account_id || 'unlinked'})
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={evCheckType}
                    onChange={(e) => setEvCheckType(e.target.value as VerifyCheckType)}
                    className="px-2.5 py-1.5 rounded-xl border-2 border-black bg-white text-[11px]"
                  >
                    {Object.keys(CHECK_LABELS).map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                  <select
                    value={evManualVal}
                    onChange={(e) => setEvManualVal(e.target.value)}
                    className="px-2.5 py-1.5 rounded-xl border-2 border-black bg-white text-[11px]"
                  >
                    <option value="UNVALIDATED">UNVALIDATED</option>
                    <option value="AUTHENTICITY_CONFIRMED">AUTHENTICITY CONFIRMED</option>
                    <option value="INCONSISTENT_WITH_LEDGER">INCONSISTENT WITH LEDGER</option>
                    <option value="REQUIRES_ISSUER_CONFIRMATION">REQUIRES ISSUER CONFIRMATION</option>
                  </select>
                </div>
                <input
                  type="text"
                  value={evLinkNotes}
                  onChange={(e) => setEvLinkNotes(e.target.value)}
                  placeholder="Manual validation notes…"
                  className="w-full px-3 py-1.5 rounded-xl border-2 border-black text-xs"
                />
                <button
                  type="button"
                  onClick={handleAssociateExisting}
                  disabled={busy || !selectedExistingEvId}
                  className="px-4 py-1.5 bg-black text-white text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black disabled:opacity-40"
                >
                  Link Selected Evidence
                </button>
              </div>

              <div className="p-4 rounded-xl border-2 border-black space-y-2.5 font-mono text-xs">
                <div className="font-bold uppercase flex items-center gap-1.5">
                  <Upload className="h-3.5 w-3.5" /> Upload New Document to Vault &amp; Link
                </div>
                <input
                  type="file"
                  onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                  className="w-full text-xs"
                />
                <input
                  type="text"
                  value={uploadDesc}
                  onChange={(e) => setUploadDesc(e.target.value)}
                  placeholder="Document description (e.g., GST invoice, salary slip, bank incident report)…"
                  className="w-full px-3 py-1.5 rounded-xl border-2 border-black text-xs"
                />
                <input
                  type="text"
                  value={uploadTags}
                  onChange={(e) => setUploadTags(e.target.value)}
                  placeholder="Tags (comma-separated, e.g. invoice,supplier or device,security)"
                  className="w-full px-3 py-1.5 rounded-xl border-2 border-black text-xs"
                />
                <button
                  type="button"
                  onClick={handleUploadAndLink}
                  disabled={busy || !uploadFile}
                  className="px-4 py-1.5 bg-black text-white text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black disabled:opacity-40"
                >
                  Upload &amp; Link Document
                </button>
              </div>
            </div>
          )}
        </section>

        {/* COMPONENT 5: ACCOUNT HOLDER INVOLVEMENT */}
        <section className="brutal-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-dashed border-black pb-2">
            <div>
              <h2 className="font-display text-base font-bold uppercase">{CHECK_LABELS.ACCOUNT_HOLDER_INVOLVEMENT.title}</h2>
              <p className="font-mono text-[11px]">{CHECK_LABELS.ACCOUNT_HOLDER_INVOLVEMENT.subtitle}</p>
            </div>
            <select
              aria-label="Account holder involvement check status"
              disabled={!canEdit}
              value={checkDrafts.ACCOUNT_HOLDER_INVOLVEMENT?.status || 'NOT_REVIEWED'}
              onChange={(e) =>
                setCheckDrafts((prev) => ({
                  ...prev,
                  ACCOUNT_HOLDER_INVOLVEMENT: { ...(prev.ACCOUNT_HOLDER_INVOLVEMENT || { notes: '' }), status: e.target.value as VerifyCheckStatus },
                }))
              }
              className="px-3 py-1 rounded-full border-2 border-black bg-white font-mono text-[10px] font-bold uppercase disabled:opacity-50"
            >
              {CHECK_STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {st.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-xs">
            {[
              { key: 'customer_explanations', label: 'Customer Explanations' },
              { key: 'unauthorized_transaction_reports', label: 'Unauthorized Transaction Reports' },
              { key: 'evidence_of_deception', label: 'Evidence of Deception' },
              { key: 'account_compromise_reports', label: 'Account Compromise Reports' },
            ].map((f) => (
              <label key={f.key} className="block space-y-1">
                <span className="font-bold uppercase text-[10px]">{f.label}</span>
                <textarea
                  disabled={!canEdit}
                  rows={2}
                  value={involvementDraft[f.key] || ''}
                  onChange={(e) => setInvolvementDraft((prev) => ({ ...prev, [f.key]: e.target.value }))}
                  className="w-full p-2.5 rounded-xl border-2 border-black text-xs disabled:opacity-60"
                />
              </label>
            ))}
          </div>
          <p className="font-mono text-[10px] italic">{review.components.account_holder_involvement.human_review_policy}</p>
        </section>
      </div>

      {/* INVESTIGATOR WORKFLOW, PROGRESS SAVE, AUTHORIZED DECISION & REOPEN */}
      <section className="brutal-card p-6 space-y-5">
        <h2 className="font-display text-base font-bold uppercase border-b-2 border-dashed border-black pb-2">
          Investigator Review Controls &amp; Authorized Assessment
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 font-mono text-xs">
          <label className="block space-y-1">
            <span className="font-bold uppercase text-[10px]">Workflow Status</span>
            <select
              disabled={!canEdit}
              value={workflowStatus}
              onChange={(e) => setWorkflowStatus(e.target.value as VerifyWorkflowStatus)}
              className="w-full px-3 py-2 rounded-xl border-2 border-black bg-white text-xs font-bold uppercase disabled:opacity-50"
            >
              {WORKFLOW_EDIT_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st.replace(/_/g, ' ')}
                </option>
              ))}
              {isCompleted && <option value="REVIEW_COMPLETED">REVIEW COMPLETED</option>}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="font-bold uppercase text-[10px]">Assigned Investigator</span>
            <input
              disabled={!canEdit}
              type="text"
              value={assignedTo}
              onChange={(e) => setAssignedTo(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border-2 border-black bg-white text-xs disabled:opacity-50"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-bold uppercase text-[10px]">Reviewer Observations</span>
            <textarea
              disabled={!canEdit}
              rows={3}
              value={observations}
              onChange={(e) => setObservations(e.target.value)}
              className="w-full p-3 rounded-xl border-2 border-black text-xs disabled:opacity-50"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-bold uppercase text-[10px]">Evidence Limitations &amp; Missing Data</span>
            <textarea
              disabled={!canEdit}
              rows={3}
              value={limitations}
              onChange={(e) => setLimitations(e.target.value)}
              className="w-full p-3 rounded-xl border-2 border-black text-xs disabled:opacity-50"
            />
          </label>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSaveProgress}
              disabled={busy}
              className="px-5 py-2 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white inline-flex items-center gap-1.5"
            >
              <Save className="h-3.5 w-3.5" /> Save Review Progress
            </button>
          </div>
        )}

        {/* Complete Authorized Review OR Reopen */}
        {!isCompleted && !isReadOnly && (
          <div className="p-4 rounded-2xl border-2 border-black space-y-3 bg-white">
            <div className="font-display text-sm font-bold uppercase">Complete Authorized VERIFY Assessment</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-xs">
              <label className="block space-y-1">
                <span className="font-bold uppercase text-[10px]">Assessment Outcome</span>
                <select
                  value={decisionAssessment}
                  onChange={(e) => setDecisionAssessment(e.target.value as VerifyAssessment)}
                  className="w-full px-3 py-2 rounded-xl border-2 border-black bg-white text-xs font-bold"
                >
                  {ASSESSMENT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-bold uppercase text-[10px]">Mandatory Justification (min 15 chars)</span>
                <textarea
                  rows={2}
                  value={decisionJustification}
                  onChange={(e) => setDecisionJustification(e.target.value)}
                  placeholder="Cite specific reviewed evidence, transactions, and reasoning…"
                  className="w-full p-2.5 rounded-xl border-2 border-black text-xs"
                />
              </label>
            </div>
            <button
              type="button"
              onClick={handleCompleteDecision}
              disabled={busy || decisionJustification.trim().length < 15}
              className="px-5 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              <CheckCircle2 className="h-4 w-4" /> Complete Authorized Review
            </button>
          </div>
        )}

        {isCompleted && (
          <div className="p-4 rounded-2xl border-2 border-black space-y-3 bg-white font-mono text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold uppercase">
                Completed Assessment: <VerifyAssessmentBadge assessment={review.assessment} />
              </div>
              <span>
                By <strong>{review.completed_by}</strong> · {review.completed_at ? new Date(review.completed_at).toLocaleString() : ''}
              </span>
            </div>
            <div>
              <strong>Justification:</strong> {review.assessment_justification}
            </div>
            {!isReadOnly && (
              <div className="pt-3 border-t border-dashed border-black flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={reopenReason}
                  onChange={(e) => setReopenReason(e.target.value)}
                  placeholder="Mandatory justification to reopen review (min 10 chars)…"
                  className="flex-1 px-3 py-1.5 rounded-xl border-2 border-black text-xs"
                />
                <button
                  type="button"
                  onClick={handleReopen}
                  disabled={busy || reopenReason.trim().length < 10}
                  className="px-4 py-1.5 bg-white text-black font-bold uppercase brutal-btn hover:bg-black hover:text-white inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Reopen Review
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* LINKED CASE TASKS & COMMENTS (Reusing Existing CaseTask & CaseComment) */}
      {review.case_id && (
        <section className="brutal-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b-2 border-dashed border-black pb-2">
            <div>
              <h2 className="font-display text-sm font-bold uppercase">
                Linked Investigation Case Collaboration ({review.case_id})
              </h2>
              <p className="font-mono text-[11px]">
                Reuses SentinelGraph CaseTask (evidence requests) &amp; CaseComment (investigator notes)
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate(`/investigations/${review.case_id}`)}
              className="px-3 py-1 rounded-full border-2 border-black bg-white hover:bg-black hover:text-white font-mono text-[10px] font-bold uppercase"
            >
              Open Full Case →
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 font-mono text-xs">
            <div className="space-y-2">
              <div className="font-bold uppercase">Evidence Request Tasks ({caseTasks.length})</div>
              {!isReadOnly && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    placeholder="Request additional evidence (e.g., bank device logs)…"
                    className="flex-1 px-3 py-1.5 rounded-xl border-2 border-black text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddCaseTask}
                    disabled={busy || !newTaskTitle.trim()}
                    className="px-3 py-1.5 bg-black text-white text-[10px] font-bold uppercase rounded-xl inline-flex items-center gap-1 disabled:opacity-40"
                  >
                    <Plus className="h-3 w-3" /> Add
                  </button>
                </div>
              )}
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {caseTasks.map((t) => (
                  <div key={t.id} className="p-2.5 rounded-xl border border-black flex justify-between gap-2">
                    <span>{t.title}</span>
                    <span className="font-bold uppercase text-[10px]">{t.status}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-bold uppercase">Case Notes ({caseComments.length})</div>
              {!isReadOnly && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newCommentBody}
                    onChange={(e) => setNewCommentBody(e.target.value)}
                    placeholder="Add collaborative case note…"
                    className="flex-1 px-3 py-1.5 rounded-xl border-2 border-black text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddCaseComment}
                    disabled={busy || !newCommentBody.trim()}
                    className="px-3 py-1.5 bg-black text-white text-[10px] font-bold uppercase rounded-xl inline-flex items-center gap-1 disabled:opacity-40"
                  >
                    <Plus className="h-3 w-3" /> Post
                  </button>
                </div>
              )}
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {caseComments.map((c) => (
                  <div key={c.id} className="p-2.5 rounded-xl border border-black">
                    <div className="text-[10px] font-bold">
                      {c.author} · {c.comment_type}
                    </div>
                    <div>{c.body}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* DECISION & AUDIT HISTORY */}
      <section className="brutal-card p-5 space-y-3">
        <h2 className="font-display text-sm font-bold uppercase border-b-2 border-dashed border-black pb-2">
          Decision &amp; State Transition History ({review.decision_history.length})
        </h2>
        <div className="divide-y divide-black font-mono text-xs">
          {review.decision_history.map((h) => (
            <div key={h.id} className="py-2.5 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
              <div className="space-y-0.5">
                <div className="font-bold">
                  {h.action_type}
                  {h.previous_status || h.new_status ? ` · ${h.previous_status || 'NEW'} → ${h.new_status || '—'}` : ''}
                  {h.new_assessment ? ` · ${h.new_assessment}` : ''}
                </div>
                {h.justification && <div className="text-[11px]">Justification: {h.justification}</div>}
                <div className="text-[10px] opacity-75">
                  Actor: {h.actor} ({h.actor_role})
                </div>
              </div>
              <span className="text-[10px] shrink-0">{new Date(h.timestamp).toLocaleString()}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
