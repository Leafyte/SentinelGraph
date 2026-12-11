import React, { useEffect, useState } from 'react';
import { Download, CheckCircle2, ShieldCheck } from 'lucide-react';
import { apiClient } from '../api/client';
import { InvestigationCaseSummary } from '../types';

const WORKFLOW_STATES = ['NOT_STARTED', 'DRAFT', 'INTERNAL_REVIEW', 'PO_APPROVED', 'EXPORTED_FOR_FILING'];

/** Unit21 Woblo Reports & FIU Workflow Page (15-Section Dossier + Visual Stepper). */
export const ReportsPage: React.FC = () => {
  const [cases, setCases] = useState<InvestigationCaseSummary[]>([]);
  const [caseId, setCaseId] = useState('');
  const [dossier, setDossier] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [workflowStatus, setWorkflowStatus] = useState('DRAFT');
  const [workflowNotes, setWorkflowNotes] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiClient
      .getInvestigations({ limit: 100 })
      .then((list) => {
        setCases(list);
        if (list.length > 0) setCaseId(list[0].case_id);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!caseId) return;
    setLoading(true);
    setError(null);
    apiClient
      .getCaseDossier(caseId)
      .then((d) => {
        setDossier(d);
        setWorkflowStatus(d.fiu_workflow_status || 'DRAFT');
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, [caseId]);

  const handleExport = async (fmt: 'pdf' | 'csv' | 'xlsx' | 'json') => {
    if (!caseId) return;
    setError(null);
    try {
      await apiClient.downloadCaseReport(caseId, fmt);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleWorkflowUpdate = async () => {
    if (!caseId) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.updateFiuWorkflow(caseId, workflowStatus, workflowNotes);
      setNotice(`Workflow updated to ${res.fiu_workflow_status}.`);
      setWorkflowNotes('');
      const updated = await apiClient.getCaseDossier(caseId);
      setDossier(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const currentStepIdx = Math.max(0, WORKFLOW_STATES.indexOf(dossier?.fiu_workflow_status || workflowStatus));

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#dedede]">
        <div className="flex items-center gap-2.5">
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#070707]">Reports &amp; FIU</h1>
          <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-[5px] bg-[#ffece8] text-[#ba2c2a] border border-[#ffccc4]">
            INTERNAL DOSSIER ONLY
          </span>
        </div>

        <select
          aria-label="Select investigation case"
          value={caseId}
          onChange={(e) => setCaseId(e.target.value)}
          className="px-3.5 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs font-bold text-[#070707]"
        >
          {cases.map((c) => (
            <option key={c.case_id} value={c.case_id}>
              {c.case_id} · {c.subject_name || c.title || 'Case'}
            </option>
          ))}
        </select>
      </div>

      {notice && (
        <div className="px-4 py-2.5 rounded-lg border border-[#15be74]/40 bg-[#15be74]/10 text-[#0d7a4a] font-mono text-xs">
          <strong>[UPDATED]</strong> {notice}
        </div>
      )}
      {error && (
        <div className="px-4 py-2.5 rounded-lg border border-[#ffccc4] bg-[#ffece8] text-[#ba2c2a] font-mono text-xs">
          <strong>[ERROR]</strong> {error}
        </div>
      )}

      {/* Visual FIU Workflow Stepper */}
      <section className="brutal-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold uppercase text-[#070707]">FIU Filing Pipeline</h2>
          <span className="font-mono text-[10px] text-[#898989]">INTERNAL PACKAGE · NO AUTO-FILING</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {WORKFLOW_STATES.map((st, idx) => {
            const done = idx <= currentStepIdx;
            const active = idx === currentStepIdx;
            return (
              <div
                key={st}
                className={`p-3 rounded-lg border font-mono text-[10px] font-bold uppercase flex items-center gap-2 transition-colors ${
                  active
                    ? 'bg-[#070707] text-white border-[#070707]'
                    : done
                      ? 'bg-[#15be74]/15 text-[#0d7a4a] border-[#15be74]/40'
                      : 'bg-[#f5f5f5] text-[#898989] border-[#dedede]'
                }`}
              >
                <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#46daff]' : done ? 'text-[#15be74]' : 'text-[#c7c7c7]'}`} />
                <span className="truncate">{st.replace(/_/g, ' ')}</span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Export + Status Update Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-5 brutal-card p-5 space-y-3">
          <h2 className="font-display text-sm font-bold uppercase text-[#070707] border-b border-[#ebebeb] pb-2">
            Export Dossier
          </h2>
          <div className="flex flex-wrap gap-2">
            {(['pdf', 'xlsx', 'csv', 'json'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                disabled={!caseId}
                onClick={() => handleExport(fmt)}
                className={`px-4 py-2 rounded-[6px] font-mono text-xs font-bold uppercase inline-flex items-center gap-1.5 transition-colors ${
                  fmt === 'pdf'
                    ? 'bg-[#e74a44] text-white hover:bg-[#ba2c2a] shadow-sm'
                    : 'bg-white border border-[#dedede] text-[#333333] hover:border-[#009bbe] hover:text-[#009bbe]'
                }`}
              >
                <Download className="h-3.5 w-3.5" />
                {fmt.toUpperCase()}
              </button>
            ))}
          </div>
        </section>

        <section className="lg:col-span-7 brutal-card p-5 space-y-3">
          <h2 className="font-display text-sm font-bold uppercase text-[#070707] border-b border-[#ebebeb] pb-2">
            Update Review Stage
          </h2>
          <div className="flex flex-wrap gap-2">
            <select
              value={workflowStatus}
              onChange={(e) => setWorkflowStatus(e.target.value)}
              className="px-3 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs font-bold text-[#333333]"
            >
              {WORKFLOW_STATES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={workflowNotes}
              onChange={(e) => setWorkflowNotes(e.target.value)}
              placeholder="Audit note…"
              className="flex-1 min-w-[160px] px-3 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#009bbe]/30 focus:border-[#009bbe]"
            />
            <button
              type="button"
              disabled={!caseId}
              onClick={handleWorkflowUpdate}
              className="px-4 py-2 rounded-[6px] bg-[#009bbe] hover:bg-[#007795] text-white font-mono text-xs font-bold uppercase transition-colors"
            >
              Save
            </button>
          </div>
        </section>
      </div>

      {/* 15-Section Dossier Preview */}
      {loading ? (
        <div className="p-10 text-center font-mono text-xs text-[#898989] brutal-card">ASSEMBLING DOSSIER…</div>
      ) : (
        dossier && (
          <div className="brutal-card overflow-hidden">
            <div className="px-5 py-3.5 u21-dark-surface text-white flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-4 w-4 text-[#15be74]" />
                <div>
                  <h2 className="font-display text-sm font-bold uppercase">
                    Forensic Dossier · {dossier.sections['1_case_overview'].case_id}
                  </h2>
                  <p className="font-mono text-[10px] text-[#898989]">
                    BY {dossier.generated_by} · AUDIT CHAIN:{' '}
                    <span className="text-[#15be74]">
                      {dossier.audit_chain_verification?.valid ? 'VERIFIED ✓' : 'CHECK'}
                    </span>
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-[5px] bg-[#009bbe] text-white font-mono text-[10px] font-bold uppercase">
                {dossier.fiu_workflow_status}
              </span>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 font-mono text-xs">
                <div className="p-4 rounded-xl border border-[#dedede] border-t-4 border-t-[#e74a44] bg-white">
                  <div className="text-[10px] font-bold uppercase text-[#696969]">Reported Fraud</div>
                  <div className="text-xl font-bold mt-1 text-[#070707]">₹{dossier.sections['2_reported_fraud_amount'].amount}</div>
                </div>
                <div className="p-4 rounded-xl border border-[#dedede] border-t-4 border-t-[#009bbe] bg-white">
                  <div className="text-[10px] font-bold uppercase text-[#696969]">Traceable Downstream</div>
                  <div className="text-xl font-bold mt-1 text-[#070707]">₹{dossier.sections['10_traceable_amount'].amount}</div>
                </div>
                <div className="p-4 rounded-xl border border-[#dedede] border-t-4 border-t-[#f59e0b] bg-white">
                  <div className="text-[10px] font-bold uppercase text-[#696969]">Untraced / Retained</div>
                  <div className="text-xl font-bold mt-1 text-[#070707]">₹{dossier.sections['11_untraced_amount'].amount}</div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="p-4 rounded-xl border border-[#dedede] bg-[#f5f5f5]/60 space-y-2 font-mono">
                  <div className="font-bold uppercase text-[#070707]">Network &amp; References</div>
                  <div className="flex flex-wrap gap-1.5">
                    <span className="px-2 py-0.5 rounded bg-white border border-[#dedede]">
                      Intermediaries: {(dossier.sections['5_intermediary_accounts'] || []).length}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white border border-[#dedede]">
                      Cycles: {dossier.sections['7_suspicious_patterns'].circular_flows_detected}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff] font-bold">
                      Txns: {(dossier.sections['13_supporting_transaction_references'] || []).length}
                    </span>
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-[#ffe071] bg-[#fff4ce]/40 space-y-1.5">
                  <div className="font-mono text-[11px] font-bold uppercase text-[#854d0e]">Limitations &amp; Uncertainty</div>
                  <ul className="list-disc pl-4 space-y-0.5 text-[#4d4d4d]">
                    {(dossier.sections['14_limitations_and_uncertainty'] || []).slice(0, 4).map((l: string, i: number) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        )
      )}
    </div>
  );
};
