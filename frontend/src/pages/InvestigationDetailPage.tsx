import React, { useCallback, useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Check, ChevronRight, MessageSquare } from 'lucide-react';
import { apiClient, isOffline, subscribeOffline } from '../api/client';
import { getAnalystAuditId } from '../auth/demoAuth';
import { InvestigationCaseDetail } from '../types';
import { AgentTrailCard } from '../components/AgentTrailCard';
import { SarReportViewer } from '../components/SarReportViewer';
import { FeedbackModal } from '../components/FeedbackModal';
import { CaseSummary } from '../components/CaseSummary';
import { CaseCollaborationPanel } from '../components/CaseCollaborationPanel';
import { CaseDetectVerifyPanel } from '../components/CaseDetectVerifyPanel';
import { CaseAssistantDrawer } from '../components/CaseAssistantDrawer';
import { FilingBadge } from '../components/FilingBadge';
import { AiSourceBadge } from '../components/AiSourceBadge';
import { FundFlowPage } from './FundFlowPage';
import { NetworkIntelligencePage } from './NetworkIntelligencePage';
import { CrossCasePage } from './CrossCasePage';
import { EvidenceVaultPage } from './EvidenceVaultPage';
import { alertTypeLabel, REVIEW_LABEL, byReviewOrder, formatDateTime } from '../labels';

type CaseTab = 'summary' | 'money_trail' | 'linked_cases' | 'documents' | 'str_draft' | 'audit';

export const InvestigationDetailPage: React.FC = () => {
  const { caseId } = useParams<{ caseId: string }>();
  const navigate = useNavigate();
  const [caseData, setCaseData] = useState<InvestigationCaseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [offline, setOffline] = useState(isOffline());
  const [tab, setTab] = useState<CaseTab>('summary');
  const [moneySubTab, setMoneySubTab] = useState<'flow' | 'network'>('flow');
  const [auditSubTab, setAuditSubTab] = useState<'chain' | 'trail' | 'hypotheses' | 'tasks'>('chain');
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [approving, setApproving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [chain, setChain] = useState<{ valid: boolean; entries: number; reason?: string } | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [waitingCount, setWaitingCount] = useState<number | null>(null);

  useEffect(() => subscribeOffline(setOffline), []);

  const fetchDetail = useCallback(async () => {
    if (!caseId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await apiClient.getInvestigationDetail(caseId);
      setCaseData(data);
    } catch (err) {
      setCaseData(null);
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [caseId]);

  const goNext = useCallback(async () => {
    try {
      const all = await apiClient.getInvestigations({ status: 'COMPLETED', limit: 200 });
      const queue = all.filter((c) => c.case_id !== caseId && !c.analyst_review).sort(byReviewOrder);
      if (queue.length) {
        navigate(`/investigations/${queue[0].case_id}`);
      } else {
        navigate('/investigations');
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }, [caseId, navigate]);

  useEffect(() => {
    setSavedMsg(null);
    setActionError(null);
    setTab('summary');
    fetchDetail();
    apiClient
      .getInvestigations({ status: 'COMPLETED', limit: 200 })
      .then((all) => setWaitingCount(all.filter((c) => !c.analyst_review && c.case_id !== caseId).length))
      .catch(() => setWaitingCount(null));
  }, [caseId, fetchDetail]);

  useEffect(() => {
    if (tab !== 'audit' || !caseId) return;
    setChain(null);
    apiClient
      .verifyAuditChain(caseId)
      .then(setChain)
      .catch((err) =>
        setChain({ valid: false, entries: 0, reason: err instanceof Error ? err.message : String(err) }),
      );
  }, [tab, caseId, caseData]);

  const report = caseData?.sar_narrative_json || {};
  const blocked = report.verification?.approval_status === 'BLOCKED_UNVERIFIED_CLAIMS';

  const approve = useCallback(async () => {
    if (!caseId || offline) return;
    setApproving(true);
    setActionError(null);
    try {
      await apiClient.submitFeedback(caseId, {
        feedback_type: 'AGREE',
        notes: 'Approved the AI recommendation after reviewing verified facts.',
        investigator_id: getAnalystAuditId(),
      });
      setSavedMsg('Approved and appended to the audit chain.');
      await fetchDetail();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setApproving(false);
    }
  }, [caseId, offline, fetchDetail]);

  // Keyboard shortcuts: A = approve, D = disagree, N = next case.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!caseData || feedbackOpen || assistantOpen || e.ctrlKey || e.metaKey || e.altKey) return;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) {
        return;
      }
      const k = e.key.toLowerCase();
      if (k === 'a' && !approving && !offline && !blocked) {
        e.preventDefault();
        approve();
      } else if (k === 'd' && !offline) {
        e.preventDefault();
        setFeedbackOpen(true);
      } else if (k === 'n') {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [caseData, feedbackOpen, assistantOpen, approving, offline, blocked, approve, goNext]);

  if (loading) {
    return <div className="p-12 text-center font-mono text-xs">LOADING CASE…</div>;
  }

  if (loadError || !caseData) {
    return (
      <div className="p-8 brutal-card text-center space-y-4 max-w-lg mx-auto mt-6">
        <p className="font-display text-base font-bold uppercase">Could not load case {caseId}</p>
        {loadError && <p className="font-mono text-xs">{loadError}</p>}
        <div className="flex items-center justify-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={fetchDetail}
            className="px-4 py-2 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={() => navigate('/investigations')}
            className="px-4 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black"
          >
            Back to cases
          </button>
        </div>
      </div>
    );
  }

  const subjectAccounts: string[] = report.subject_accounts || [];
  const primaryAccount = subjectAccounts[0] || '';
  const reasoning = caseData.reasoning_json || {};
  const fiuStr = report.fiu_ind_str || null;
  const latestReview = [...(caseData.feedback || [])].sort((a, b) => b.id - a.id)[0];

  return (
    <div className="space-y-5">
      {/* Top row: Back + AI Assistant */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => navigate('/investigations')}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[6px] border border-[#dedede] bg-white hover:border-[#009bbe] hover:text-[#009bbe] font-mono text-xs font-bold uppercase text-[#333333] transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to cases</span>
        </button>

        <button
          type="button"
          onClick={() => setAssistantOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-[6px] bg-[#009bbe] text-white hover:bg-[#007795] font-mono text-xs font-bold uppercase transition-colors shadow-sm"
        >
          <MessageSquare className="h-3.5 w-3.5" />
          <span>{assistantOpen ? 'Close AI Assistant' : 'Ask Case AI Assistant'}</span>
        </button>
      </div>

      {/* Case Header & Sign-Off Controls */}
      <div className="p-5 brutal-card flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-xl font-bold tracking-tight text-[#070707]">
              {report.subject_name || 'Unknown customer'}
            </h1>
            <FilingBadge decision={report.filing_decision?.decision} tier={report.filing_decision?.tier} />
            <AiSourceBadge mode={caseData.ai_mode || report.mode} />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs">
            <span className="px-2.5 py-0.5 rounded-[5px] bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff] font-bold uppercase text-[11px]">
              {alertTypeLabel(report.alert_type)}
            </span>
            {subjectAccounts.map((a: string) => (
              <span key={a} className="font-bold px-2 py-0.5 rounded-[5px] bg-[#f5f5f5] border border-[#dedede] text-[#333333] text-[11px]">
                {a}
              </span>
            ))}
          </div>
          <p className="text-[11px] font-mono text-[#898989]">
            {caseData.case_id} · ALERT {caseData.alert_id} · {formatDateTime(caseData.created_at)}
            {caseData.file_by_date ? ` · FILE BY ${caseData.file_by_date}` : ''}
          </p>
          {latestReview && (
            <p className="font-mono text-xs pt-2 border-t border-[#ebebeb] text-[#4d4d4d]">
              LAST REVIEW: <strong className="text-[#070707]">{REVIEW_LABEL[latestReview.feedback_type] ?? latestReview.feedback_type}</strong>{' '}
              BY <strong className="text-[#070707]">{latestReview.investigator_id}</strong>
              {latestReview.notes ? ` — “${latestReview.notes}”` : ''}
            </p>
          )}
        </div>

        <div className="flex flex-col items-stretch lg:items-end gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={approve}
              disabled={approving || offline || blocked}
              title={
                offline
                  ? 'Unavailable in offline snapshot mode'
                  : blocked
                    ? 'Approval blocked until all claims pass deterministic fact-checking'
                    : 'Approve recommendation (shortcut: A)'
              }
              className="px-4 py-2 rounded-[6px] bg-[#15be74] text-white font-mono text-xs font-bold uppercase hover:bg-[#0f9d5f] disabled:opacity-40 inline-flex items-center gap-1.5 shadow-sm transition-colors"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{approving ? 'Saving…' : 'Approve'}</span>
              <kbd className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-black/20">A</kbd>
            </button>
            <button
              type="button"
              onClick={() => setFeedbackOpen(true)}
              disabled={offline}
              title={offline ? 'Unavailable in offline snapshot mode' : 'Disagree & record reason for model retraining (shortcut: D)'}
              className="px-4 py-2 rounded-[6px] border border-[#ffccc4] bg-[#ffece8] text-[#ba2c2a] font-mono text-xs font-bold uppercase hover:bg-[#e74a44] hover:text-white disabled:opacity-40 inline-flex items-center gap-1.5 transition-colors"
            >
              <span>Disagree…</span>
              <kbd className="text-[10px] px-1.5 py-0.5 rounded border border-current">D</kbd>
            </button>
            <button
              type="button"
              onClick={goNext}
              className="px-3.5 py-2 rounded-[6px] bg-white border border-[#dedede] text-[#333333] hover:border-[#009bbe] hover:text-[#009bbe] font-mono text-xs font-bold uppercase inline-flex items-center gap-1.5 transition-colors"
              title="Open the next AI-completed case awaiting sign-off (shortcut: N)"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" />
              <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-[#f5f5f5] border border-[#dedede]">N</kbd>
            </button>
          </div>

          {savedMsg && (
            <p className="font-mono text-xs font-bold bg-[#15be74]/15 text-[#0d7a4a] border border-[#15be74]/40 px-3 py-1 rounded-[5px]">
              [✓] {savedMsg} Press N for next.
            </p>
          )}
          {waitingCount !== null && (
            <p className="text-[11px] font-mono tabular-nums uppercase text-[#898989]">
              {waitingCount} OTHER CASE{waitingCount === 1 ? '' : 'S'} AWAITING REVIEW
            </p>
          )}
          {actionError && (
            <p className="font-mono text-xs bg-[#ffece8] text-[#ba2c2a] border border-[#ffccc4] px-3 py-1.5 rounded-lg max-w-sm lg:text-right">
              [NOT SAVED] {actionError}
            </p>
          )}
        </div>
      </div>

      {/* Exact 6 Case Tabs: Summary · Money trail · Linked cases · Documents · STR draft · Audit */}
      <div className="flex flex-wrap items-center gap-1 border-b border-[#dedede] pb-2" role="tablist">
        {(
          [
            ['summary', 'Summary'],
            ['money_trail', 'Money trail'],
            ['linked_cases', 'Linked cases'],
            ['documents', 'Documents'],
            ['str_draft', 'STR draft'],
            ['audit', `Audit (${caseData.audit_logs?.length || 0})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`px-4 py-2 rounded-[6px] font-mono text-xs font-bold uppercase transition-colors ${
              tab === key
                ? 'bg-[#070707] text-white shadow-sm'
                : 'bg-transparent text-[#696969] hover:bg-white hover:text-[#070707]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: SUMMARY */}
      {tab === 'summary' && (
        <div className="space-y-5">
          <CaseSummary caseData={caseData} />
          <CaseDetectVerifyPanel
            caseId={caseData.case_id}
            subjectAccounts={subjectAccounts}
          />
        </div>
      )}

      {/* TAB 2: MONEY TRAIL (Fund Flow + Network Intel) */}
      {tab === 'money_trail' && (
        <div className="space-y-4">
          <div className="inline-flex rounded-[6px] border border-[#dedede] bg-white p-0.5">
            <button
              type="button"
              onClick={() => setMoneySubTab('flow')}
              className={`px-4 py-1.5 rounded-[4px] font-mono text-[11px] font-bold uppercase transition-colors ${
                moneySubTab === 'flow' ? 'bg-[#070707] text-white' : 'text-[#696969] hover:text-[#070707]'
              }`}
            >
              Fund Flow Trace
            </button>
            <button
              type="button"
              onClick={() => setMoneySubTab('network')}
              className={`px-4 py-1.5 rounded-[4px] font-mono text-[11px] font-bold uppercase transition-colors ${
                moneySubTab === 'network' ? 'bg-[#070707] text-white' : 'text-[#696969] hover:text-[#070707]'
              }`}
            >
              Network Intel (Cycles &amp; Clusters)
            </button>
          </div>
          {moneySubTab === 'flow' ? (
            <FundFlowPage
              embedded
              initialAccountId={primaryAccount}
              initialOriginTxn={caseData.origin_txn_id || ''}
            />
          ) : (
            <NetworkIntelligencePage embedded initialAccountId={primaryAccount} />
          )}
        </div>
      )}

      {/* TAB 3: LINKED CASES (Cross-Case) */}
      {tab === 'linked_cases' && (
        <CrossCasePage embedded initialAccountQuery={primaryAccount} />
      )}

      {/* TAB 4: DOCUMENTS (Evidence Vault + AI Document Reading) */}
      {tab === 'documents' && (
        <EvidenceVaultPage
          embedded
          initialCaseId={caseData.case_id}
          initialAccountId={primaryAccount}
        />
      )}

      {/* TAB 5: STR DRAFT (FIU-IND STR Structure + Verified Narrative) */}
      {tab === 'str_draft' && (
        <div className="space-y-5">
          {fiuStr && (
            <div className="brutal-card p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ebebeb] pb-2">
                <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-[#070707]">
                  FIU-IND Structured STR Metadata
                </h3>
                <AiSourceBadge mode={report.mode || caseData.ai_mode} />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 font-mono text-xs">
                <div className="p-3.5 rounded-xl border border-[#dedede] bg-[#f5f5f5]/60 space-y-1">
                  <div className="text-[10px] font-bold uppercase text-[#696969]">Report Details</div>
                  <div className="text-[#070707]">Ref: {fiuStr.report_details?.case_id || caseData.case_id}</div>
                  <div>Type: {fiuStr.report_details?.report_type || 'STR'}</div>
                  <div>Tier: {fiuStr.report_details?.filing_tier || '—'}</div>
                  {fiuStr.report_details?.file_by_date && (
                    <div className="font-bold text-[#ba2c2a]">File by: {fiuStr.report_details.file_by_date}</div>
                  )}
                </div>
                <div className="p-3.5 rounded-xl border border-[#dedede] bg-[#f5f5f5]/60 space-y-1">
                  <div className="text-[10px] font-bold uppercase text-[#696969]">Principal Officer</div>
                  <div className="font-bold text-[#070707]">{fiuStr.principal_officer?.name || 'Principal Officer, Susheva Bank'}</div>
                  <div>{fiuStr.principal_officer?.designation || 'Compliance & FIU-IND Reporting'}</div>
                  <div className="text-[#696969]">{fiuStr.principal_officer?.institution || 'Susheva Bank'}</div>
                </div>
                <div className="p-3.5 rounded-xl border border-[#dedede] bg-[#f5f5f5]/60 space-y-1">
                  <div className="text-[10px] font-bold uppercase text-[#696969]">Linked Entities &amp; Txns</div>
                  <div>Individuals: <strong className="text-[#070707]">{(fiuStr.linked_individuals || []).length}</strong></div>
                  <div>Accounts: <strong className="text-[#070707]">{(fiuStr.linked_accounts || []).length}</strong></div>
                  <div>Transactions: <strong className="text-[#009bbe]">{(fiuStr.transactions || []).length}</strong></div>
                </div>
              </div>
            </div>
          )}
          <SarReportViewer
            reportText={caseData.sar_report_text}
            sarJson={caseData.sar_narrative_json}
            caseId={caseData.case_id}
          />
        </div>
      )}

      {/* TAB 6: AUDIT (SHA-256 Chain + Agent/Tool Trail + Hypotheses + Tasks) */}
      {tab === 'audit' && (
        <div className="space-y-4">
          <div className="inline-flex flex-wrap rounded-[6px] border border-[#dedede] bg-white p-0.5">
            {(
              [
                ['chain', `Hash-chained audit (${caseData.audit_logs?.length || 0})`],
                ['trail', `Agent & tool steps (${caseData.agent_trail_json?.length || 0})`],
                ['hypotheses', `Hypotheses (${caseData.hypotheses?.length || 0})`],
                ['tasks', 'Tasks & notes'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setAuditSubTab(key)}
                className={`px-3.5 py-1.5 rounded-[4px] font-mono text-[11px] font-bold uppercase transition-colors ${
                  auditSubTab === key ? 'bg-[#070707] text-white' : 'text-[#696969] hover:text-[#070707]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {auditSubTab === 'chain' && (
            <div className="brutal-card overflow-hidden">
              <div className="px-5 py-3.5 u21-dark-surface text-white flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-mono text-xs font-bold uppercase tracking-wider">
                  SHA-256 hash-chained audit trail (LLM calls &amp; sign-offs)
                </h4>
                <span
                  className={`text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-[5px] ${
                    !chain
                      ? 'bg-[#333333] text-[#ebebeb]'
                      : chain.valid
                        ? 'bg-[#15be74] text-white'
                        : 'bg-[#e74a44] text-white'
                  }`}
                >
                  {!chain
                    ? 'VERIFYING CHAIN…'
                    : chain.valid
                      ? `[✓] VERIFIED · ${chain.entries} ENTRIES INTACT`
                      : `[!] CHAIN BROKEN — ${chain.reason}`}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-[#dedede] bg-[#f5f5f5] font-mono text-[10px] uppercase text-[#696969]">
                      <th className="py-3 px-4 font-bold">Actor</th>
                      <th className="py-3 px-4 font-bold">Action</th>
                      <th className="py-3 px-4 font-bold">Summary</th>
                      <th className="py-3 px-4 font-bold text-right">Duration</th>
                      <th className="py-3 px-4 font-bold">SHA-256</th>
                      <th className="py-3 px-4 font-bold text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ebebeb]">
                    {caseData.audit_logs?.map((log) => (
                      <tr key={log.id} className="bg-white hover:bg-[#f5f5f5] transition-colors">
                        <td className="py-3 px-4 font-bold text-[#070707] whitespace-nowrap">{log.actor}</td>
                        <td className="py-3 px-4 font-mono text-[10px] whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-[4px] font-bold ${
                              log.action_type === 'LLM_CALL'
                                ? 'bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff]'
                                : 'bg-[#f5f5f5] text-[#4d4d4d] border border-[#dedede]'
                            }`}
                          >
                            {log.action_type}
                          </span>
                        </td>
                        <td className="py-3 px-4 max-w-xs truncate text-[#4d4d4d]" title={log.description}>
                          {log.description}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right text-[#696969] whitespace-nowrap">
                          {log.execution_time_ms.toFixed(1)} ms
                        </td>
                        <td
                          className="py-3 px-4 font-mono text-[10px] text-[#898989] max-w-[130px] truncate"
                          title={log.verification_hash}
                        >
                          {log.verification_hash}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[11px] text-[#696969] text-right whitespace-nowrap">
                          {formatDateTime(log.timestamp)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {auditSubTab === 'trail' && (
            <div className="brutal-card overflow-hidden">
              <div className="px-5 py-3.5 u21-dark-surface text-white flex items-center justify-between">
                <h3 className="font-mono text-xs font-bold uppercase tracking-wider">
                  Execution trace ({caseData.planner_mode} planner)
                </h3>
                <span className="font-mono text-[10px] text-[#46daff]">SELECT A STEP TO INSPECT PAYLOAD</span>
              </div>
              <div>
                {caseData.agent_trail_json?.length ? (
                  caseData.agent_trail_json.map((step, idx) => (
                    <AgentTrailCard key={idx} step={step} stepIndex={idx} />
                  ))
                ) : (
                  <div className="p-6 text-center font-mono text-xs text-[#898989]">No execution steps recorded.</div>
                )}
              </div>
            </div>
          )}

          {auditSubTab === 'hypotheses' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {caseData.hypotheses?.map((h) => (
                  <div key={h.id} className="p-5 brutal-card space-y-2.5">
                    <div className="flex items-center justify-between gap-2 border-b border-[#ebebeb] pb-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[#f5f5f5] border border-[#dedede]">
                        {h.hypothesis_id}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-[5px] font-mono text-[10px] font-bold uppercase ${
                          h.status === 'SUPPORTED' ? 'bg-[#e74a44] text-white' : 'bg-[#f5f5f5] text-[#4d4d4d] border border-[#dedede]'
                        }`}
                      >
                        {h.status} · {(h.probability * 100).toFixed(0)}%
                      </span>
                    </div>
                    <h4 className="font-display text-sm font-bold text-[#070707]">{h.title}</h4>
                    <p className="text-xs leading-relaxed text-[#4d4d4d]">{h.description}</p>
                  </div>
                ))}
              </div>
              <div className="p-5 brutal-card space-y-2">
                <h4 className="font-mono text-xs font-bold uppercase tracking-wider border-b border-[#ebebeb] pb-1.5 text-[#070707]">
                  Preliminary synthesis
                </h4>
                <p className="text-xs leading-relaxed text-[#4d4d4d]">
                  {reasoning.synthesis_summary ||
                    reasoning.synthesis ||
                    'No preliminary synthesis was recorded for this case.'}
                </p>
              </div>
            </div>
          )}

          {auditSubTab === 'tasks' && <CaseCollaborationPanel caseId={caseData.case_id} />}
        </div>
      )}

      {/* Side-panel AI Assistant */}
      <CaseAssistantDrawer
        caseId={caseData.case_id}
        subjectAccount={primaryAccount}
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
      />

      {/* Disagree / Override Feedback Modal (feeds triage & ML retraining) */}
      <FeedbackModal
        caseId={caseData.case_id}
        filingDecision={report.filing_decision?.decision}
        isOpen={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        onSubmitted={() => {
          setSavedMsg('Decision recorded in the audit chain & fed back to triage model.');
          fetchDetail();
        }}
      />
    </div>
  );
};
