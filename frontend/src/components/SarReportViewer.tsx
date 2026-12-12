import React, { useState } from 'react';
import { Copy, Check, Download, FileText } from 'lucide-react';
import { TIER_LABEL } from '../labels';
import { apiClient } from '../api/client';

interface SarReportViewerProps {
  reportText?: string;
  sarJson?: Record<string, any>;
  caseId: string;
}

export const SarReportViewer: React.FC<SarReportViewerProps> = ({ reportText, sarJson, caseId }) => {
  const [copied, setCopied] = useState(false);
  const [showRaw, setShowRaw] = useState(true);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    setPdfError(null);
    try {
      await apiClient.downloadCaseReport(caseId, 'pdf');
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'PDF download failed.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleCopy = () => {
    if (!reportText) return;
    navigator.clipboard.writeText(reportText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    if (!reportText) return;
    const blob = new Blob([reportText], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const element = document.createElement('a');
    element.href = url;
    element.download = `SUSHEVA_STR_${caseId}_DRAFT.md`;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
    URL.revokeObjectURL(url);
  };

  if (!reportText) {
    return (
      <div className="p-8 text-center font-mono text-xs text-[#898989] border border-dashed border-[#c7c7c7] rounded-2xl bg-white">
        NO REPORT GENERATED FOR THIS CASE.
      </div>
    );
  }

  const decision = sarJson?.filing_decision;
  const verification = sarJson?.verification;
  const claims: any[] = sarJson?.claims ?? [];
  const isStr = sarJson?.report_type === 'STR_DRAFT';
  const blocked = verification?.approval_status === 'BLOCKED_UNVERIFIED_CLAIMS';
  const completeness = verification?.completeness;

  return (
    <div className="space-y-5">
      {/* Summary Cards */}
      {decision && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div
            className={`p-5 rounded-2xl border shadow-sm ${
              isStr ? 'u21-dark-surface border-[#333333] border-t-4 border-t-[#e74a44]' : 'bg-white border-[#dedede] border-t-4 border-t-[#15be74]'
            }`}
          >
            <div className={`font-mono text-[10px] font-bold uppercase tracking-wider ${isStr ? 'text-[#ff6158]' : 'text-[#696969]'}`}>
              Filing decision
            </div>
            <div className={`mt-1 font-display text-base font-bold uppercase ${isStr ? 'text-white' : 'text-[#070707]'}`}>
              {isStr ? 'File STR with FIU-IND' : 'Do not file — memo'}
            </div>
            {decision.tier && (
              <div className={`text-xs font-mono mt-1 uppercase ${isStr ? 'text-[#46daff]' : 'text-[#009bbe]'}`}>
                {TIER_LABEL[decision.tier] ?? decision.tier}
              </div>
            )}
          </div>

          <div
            className={`p-5 rounded-2xl border shadow-sm bg-white ${
              blocked ? 'border-[#ffccc4] border-t-4 border-t-[#e74a44]' : 'border-[#dedede] border-t-4 border-t-[#15be74]'
            }`}
          >
            <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#696969]">Ledger fact check</div>
            <div className={`mt-1 text-base font-bold font-mono tabular-nums ${blocked ? 'text-[#ba2c2a]' : 'text-[#0d7a4a]'}`}>
              {blocked ? '[!] ' : '[✓] '}
              {verification?.verified_claims}/{verification?.total_claims} VERIFIED
            </div>
            <div className="text-xs mt-1 text-[#696969]">
              {blocked ? 'Sign-off blocked until fixed' : 'Ready for Principal Officer sign-off'}
            </div>
          </div>

          <div className="p-5 rounded-2xl border border-[#dedede] border-t-4 border-t-[#009bbe] shadow-sm bg-white">
            <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#696969]">5W1H completeness</div>
            <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#070707]">
              {Math.round((completeness?.score ?? 0) * 100)}%
            </div>
            <div className="flex flex-wrap gap-1 mt-2">
              {completeness &&
                Object.entries(completeness.checks as Record<string, boolean>).map(([k, ok]) => (
                  <span
                    key={k}
                    className={`text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-[4px] ${
                      ok ? 'bg-[#15be74]/15 text-[#0d7a4a]' : 'bg-[#ffece8] text-[#ba2c2a]'
                    }`}
                  >
                    {ok ? '✓' : '✕'} {k}
                  </span>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Evidence-linked claims */}
      {claims.length > 0 && (
        <section className="brutal-card overflow-hidden">
          <div className="px-5 py-3.5 u21-dark-surface text-white flex items-center justify-between">
            <h4 className="font-mono text-xs font-bold uppercase tracking-wider">Evidence-linked claims ({claims.length})</h4>
            <span className="font-mono text-[10px] text-[#46daff]">DETERMINISTIC SQL PROOF</span>
          </div>
          <ul className="divide-y divide-[#ebebeb]">
            {claims.map((c) => {
              const ok = c.status === 'VERIFIED';
              return (
                <li key={c.claim_id} className={`px-5 py-3 text-xs ${ok ? 'bg-white' : 'bg-[#ffece8]'}`}>
                  <div className="flex items-start gap-3">
                    <span
                      className={`h-5 w-5 rounded-full font-mono text-[10px] font-bold flex items-center justify-center shrink-0 text-white ${
                        ok ? 'bg-[#15be74]' : 'bg-[#e74a44]'
                      }`}
                    >
                      {ok ? '✓' : '✕'}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-[#070707]">{c.text}</div>
                      <div className="text-[10px] font-mono mt-0.5 text-[#898989]">
                        {c.category?.toUpperCase()} · {c.evidence_ids?.length ?? 0} LINKED RECORD(S) · {c.claim_id}
                      </div>
                      {!ok &&
                        (c.verification_notes ?? []).map((n: string, i: number) => (
                          <div key={i} className="text-xs font-mono font-bold mt-1 text-[#ba2c2a]">
                            [!] {n}
                          </div>
                        ))}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Markdown Document Viewer */}
      <section className="brutal-card overflow-hidden">
        <div className="px-5 py-3 border-b border-[#ebebeb] bg-[#f5f5f5] flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-mono text-xs font-bold uppercase tracking-wider text-[#070707]">
            {isStr ? 'FIU-IND STR Draft Document' : 'Closure Memo Document'}
          </h4>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowRaw((v) => !v)}
              className="px-3 py-1 rounded-[5px] border border-[#dedede] bg-white hover:border-[#009bbe] font-mono text-[10px] font-bold uppercase text-[#333333]"
            >
              {showRaw ? 'Hide Draft' : 'Show Draft'}
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-[5px] border border-[#dedede] bg-white hover:border-[#009bbe] font-mono text-[10px] font-bold uppercase text-[#333333]"
            >
              {copied ? <Check className="h-3 w-3 text-[#15be74]" /> : <Copy className="h-3 w-3" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-[5px] border border-[#dedede] bg-white hover:border-[#009bbe] text-[#333333] font-mono text-[10px] font-bold uppercase"
            >
              <Download className="h-3 w-3" />
              Download .md
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloadingPdf}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-[5px] bg-[#e74a44] hover:bg-[#ba2c2a] disabled:opacity-50 text-white font-mono text-[10px] font-bold uppercase"
            >
              <FileText className="h-3 w-3" />
              {downloadingPdf ? 'Generating PDF…' : 'Download PDF Dossier'}
            </button>
          </div>
        </div>
        {pdfError && (
          <div className="px-5 py-2 bg-[#ffece8] border-b border-[#ffccc4] font-mono text-[11px] text-[#ba2c2a]">
            [!] {pdfError}
          </div>
        )}
        {showRaw && (
          <pre className="p-5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-[#333333] bg-white overflow-x-auto max-h-[520px] overflow-y-auto">
            {reportText}
          </pre>
        )}
      </section>
    </div>
  );
};
