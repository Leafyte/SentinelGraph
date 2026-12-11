import React, { useCallback, useEffect, useState } from 'react';
import { Upload, Download, History } from 'lucide-react';
import { apiClient } from '../api/client';
import { InvestigationCaseSummary } from '../types';
import { AiSourceBadge } from '../components/AiSourceBadge';
import { formatDateTime } from '../labels';

interface EvidenceVaultPageProps {
  embedded?: boolean;
  initialCaseId?: string;
  initialAccountId?: string;
}

/** Module L: Digital Evidence Management Vault (Immutable SHA-256 Storage + AI Document Reading). */
export const EvidenceVaultPage: React.FC<EvidenceVaultPageProps> = ({
  embedded = false,
  initialCaseId = '',
  initialAccountId = '',
}) => {
  const [items, setItems] = useState<any[]>([]);
  const [cases, setCases] = useState<InvestigationCaseSummary[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [caseId, setCaseId] = useState(initialCaseId);
  const [accountId, setAccountId] = useState(initialAccountId);
  const [txnId, setTxnId] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [historyModal, setHistoryModal] = useState<any | null>(null);

  useEffect(() => {
    if (initialCaseId) setCaseId(initialCaseId);
    if (initialAccountId) setAccountId(initialAccountId);
  }, [initialCaseId, initialAccountId]);

  const load = useCallback(async () => {
    try {
      const [evList, caseList] = await Promise.all([
        apiClient.listEvidence(initialCaseId ? { case_id: initialCaseId } : undefined),
        embedded ? Promise.resolve([]) : apiClient.getInvestigations({ limit: 100 }),
      ]);
      setItems(evList);
      setCases(caseList);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [initialCaseId, embedded]);

  useEffect(() => {
    load();
  }, [load]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.uploadEvidence({
        file,
        case_id: caseId || undefined,
        account_id: accountId || undefined,
        txn_id: txnId || undefined,
        description,
        tags,
      });
      setNotice(`Stored immutable evidence ${res.evidence_id} (SHA-256: ${res.sha256_hash.slice(0, 16)}…).`);
      setFile(null);
      setDescription('');
      setTags('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const inspectHistory = async (evidenceId: string) => {
    try {
      setHistoryModal(await apiClient.getEvidenceHistory(evidenceId));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-5">
      {!embedded && (
        <div className="pb-4 border-b border-[#dedede]">
          <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-2.5 py-0.5 rounded-[5px] bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff] mb-1.5">
            IMMUTABLE EVIDENCE VAULT
          </span>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#070707]">Evidence Management</h1>
          <p className="font-mono text-xs text-[#696969] mt-0.5">
            Cryptographic SHA-256 hashing · AI document extraction · Access audit logs
          </p>
        </div>
      )}

      {notice && (
        <div className="px-4 py-3 rounded-xl border border-[#15be74]/40 bg-[#15be74]/10 text-[#0d7a4a] font-mono text-xs">
          <strong>[STORED]</strong> {notice}
        </div>
      )}
      {error && (
        <div className="px-4 py-3 rounded-xl border border-[#ffccc4] bg-[#ffece8] text-[#920d13] font-mono text-xs">
          <strong>[ERROR]</strong> {error}
        </div>
      )}

      {/* Upload Form */}
      <form onSubmit={handleUpload} className="brutal-card p-5 space-y-4">
        <h2 className="font-display text-sm font-bold uppercase text-[#070707]">Attach New Supporting Evidence</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block font-mono text-[10px] font-bold uppercase text-[#696969] mb-1">File *</label>
            <input
              type="file"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="w-full px-3 py-1.5 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs text-[#070707] file:mr-2 file:py-1 file:px-2.5 file:rounded-[5px] file:border-0 file:bg-[#f5f5f5] file:font-mono file:text-[10px] file:font-bold file:text-[#070707]"
              required
            />
          </div>
          <div>
            <label className="block font-mono text-[10px] font-bold uppercase text-[#696969] mb-1">Link to Case</label>
            <select
              value={caseId}
              onChange={(e) => setCaseId(e.target.value)}
              className="w-full px-3 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs font-bold text-[#070707]"
            >
              <option value="">Unassigned / General</option>
              {cases.map((c) => (
                <option key={c.case_id} value={c.case_id}>
                  {c.case_id} · {c.subject_name || c.title || 'Case'}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-mono text-[10px] font-bold uppercase text-[#696969] mb-1">
              Tags (comma-separated)
            </label>
            <input
              type="text"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="statement, kyc, ncrp"
              className="w-full px-3 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs text-[#070707] focus:border-[#009bbe] focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            type="text"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            placeholder="Linked Account ID (optional)"
            className="px-3 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs text-[#070707] focus:border-[#009bbe] focus:outline-none"
          />
          <input
            type="text"
            value={txnId}
            onChange={(e) => setTxnId(e.target.value)}
            placeholder="Linked Txn ID (optional)"
            className="px-3 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs text-[#070707] focus:border-[#009bbe] focus:outline-none"
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Evidence description / investigator note"
            className="px-3 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs text-[#070707] focus:border-[#009bbe] focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={!file || busy}
          className="px-4 py-2 bg-[#009bbe] text-white rounded-[6px] font-mono text-xs font-bold uppercase hover:bg-[#007795] transition-colors disabled:opacity-40 inline-flex items-center gap-1.5"
        >
          <Upload className="h-3.5 w-3.5" />
          {busy ? 'Hashing & Storing…' : 'Upload to Vault'}
        </button>
      </form>

      {/* Vault List */}
      <div className="brutal-card overflow-hidden">
        <div className="px-5 py-3.5 u21-dark-surface text-white font-mono text-xs font-bold uppercase">
          Stored Evidence Items ({items.length})
        </div>
        {items.length === 0 ? (
          <div className="p-10 text-center font-mono text-xs text-[#898989]">
            NO DIGITAL EVIDENCE UPLOADED YET. ATTACH STATEMENTS, SCREENSHOTS, OR COMPLAINT COPIES ABOVE.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-[#dedede] bg-[#f5f5f5] font-mono uppercase text-[11px] text-[#696969]">
                  <th className="py-3 px-4 font-bold">Evidence ID / File</th>
                  <th className="py-3 px-4 font-bold">Links</th>
                  <th className="py-3 px-4 font-bold">SHA-256 Hash</th>
                  <th className="py-3 px-4 font-bold">Uploaded</th>
                  <th className="py-3 px-4 text-right font-bold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ebebeb]">
                {items.map((ev) => (
                  <tr key={ev.evidence_id} className="bg-white hover:bg-[#f5f5f5]/50 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-bold text-[#070707]">{ev.filename}</div>
                      <div className="font-mono text-[10px] text-[#898989]">
                        {ev.evidence_id} · {(ev.file_size_bytes / 1024).toFixed(1)} KB
                      </div>
                      {ev.description && <div className="text-[11px] text-[#4d4d4d] mt-0.5">{ev.description}</div>}
                      {ev.extracted_document && (
                        <div className="mt-2 p-2.5 rounded-xl border border-[#fde68a] bg-[#fff4ce]/60 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[9px] font-bold uppercase px-2 py-0.5 rounded-[5px] bg-[#fff4ce] text-[#854d0e] border border-[#f59e0b]/40">
                              FROM CUSTOMER DOCUMENT · NOT VERIFIED FROM LEDGER
                            </span>
                            <AiSourceBadge mode={ev.extracted_document.mode} />
                          </div>
                          <div className="font-mono text-[10px] text-[#070707] space-y-0.5">
                            {ev.extracted_document.extracted_fields?.business_name && (
                              <div>
                                <strong>Business:</strong> {ev.extracted_document.extracted_fields.business_name}
                              </div>
                            )}
                            {ev.extracted_document.extracted_fields?.gst_number && (
                              <div>
                                <strong>GSTIN:</strong> {ev.extracted_document.extracted_fields.gst_number}
                              </div>
                            )}
                            {(ev.extracted_document.extracted_fields?.amounts || []).length > 0 && (
                              <div>
                                <strong>Amounts:</strong>{' '}
                                {ev.extracted_document.extracted_fields.amounts.join(', ')}
                              </div>
                            )}
                            {(ev.extracted_document.extracted_fields?.dates || []).length > 0 && (
                              <div>
                                <strong>Dates:</strong> {ev.extracted_document.extracted_fields.dates.join(', ')}
                              </div>
                            )}
                            {ev.extracted_document.extracted_fields?.summary && (
                              <div className="text-[#4d4d4d]">
                                {ev.extracted_document.extracted_fields.summary}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-[#4d4d4d] space-y-0.5">
                      {ev.case_id && <div>CASE: {ev.case_id}</div>}
                      {ev.account_id && <div>ACC: {ev.account_id}</div>}
                      {ev.txn_id && <div>TXN: {ev.txn_id}</div>}
                    </td>
                    <td
                      className="py-3 px-4 font-mono text-[11px] text-[#696969] max-w-[160px] truncate"
                      title={ev.sha256_hash}
                    >
                      {ev.sha256_hash}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-[#4d4d4d]">
                      <div className="font-bold text-[#070707]">{ev.uploaded_by}</div>
                      <div className="text-[#898989]">{formatDateTime(ev.created_at)}</div>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => inspectHistory(ev.evidence_id)}
                        className="px-2.5 py-1 rounded-[5px] border border-[#dedede] bg-white text-[#4d4d4d] font-mono text-[10px] font-bold uppercase hover:border-[#009bbe] hover:text-[#007795] transition-colors inline-flex items-center gap-1"
                      >
                        <History className="h-3 w-3" /> Log
                      </button>
                      <button
                        type="button"
                        onClick={() => apiClient.downloadEvidence(ev.evidence_id, ev.filename)}
                        className="px-2.5 py-1 rounded-[5px] bg-[#070707] text-white font-mono text-[10px] font-bold uppercase hover:bg-[#1b1b1b] transition-colors inline-flex items-center gap-1"
                      >
                        <Download className="h-3 w-3" /> Download
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {historyModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
          onClick={(e) => e.target === e.currentTarget && setHistoryModal(null)}
        >
          <div className="bg-white border border-[#dedede] rounded-2xl max-w-lg w-full shadow-xl overflow-hidden">
            <div className="px-5 py-3.5 u21-dark-surface text-white flex items-center justify-between">
              <span className="font-mono text-xs font-bold uppercase">
                Access History · {historyModal.evidence.evidence_id}
              </span>
              <button
                type="button"
                onClick={() => setHistoryModal(null)}
                className="px-2.5 py-0.5 rounded-[5px] border border-white/25 font-mono text-xs hover:bg-white/10"
              >
                Close
              </button>
            </div>
            <ul className="p-5 divide-y divide-[#ebebeb] font-mono text-xs max-h-80 overflow-y-auto">
              {(historyModal.access_history || []).map((h: any) => (
                <li key={h.id} className="py-2.5 space-y-0.5">
                  <div className="flex justify-between font-bold text-[#070707]">
                    <span>
                      {h.action} · {h.actor}
                    </span>
                    <span className="text-[#898989] font-normal">{formatDateTime(h.timestamp)}</span>
                  </div>
                  <div className="text-[11px] text-[#696969]">{h.notes}</div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};
