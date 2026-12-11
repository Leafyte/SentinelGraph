import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Upload, RefreshCw, ArrowRight, Plug } from 'lucide-react';
import { apiClient } from '../api/client';
import { formatDateTime } from '../labels';

/** Module A: Transaction Explorer & Multi-Format Data Ingestion (CSV, JSON, Excel + Synthetic Connector). */
export const TransactionExplorerPage: React.FC = () => {
  const navigate = useNavigate();
  const [txns, setTxns] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [txnType, setTxnType] = useState('');
  const [minAmount, setMinAmount] = useState('');

  // Ingestion state
  const [tab, setTab] = useState<'explorer' | 'ingest' | 'batches'>('explorer');
  const [file, setFile] = useState<File | null>(null);
  const [institution, setInstitution] = useState('Susheva Bank');
  const [preview, setPreview] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [batches, setBatches] = useState<any[]>([]);

  const loadTxns = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getTransactions({
        search: search.trim() || undefined,
        txn_type: txnType || undefined,
        min_amount: minAmount ? Number(minAmount) : undefined,
        limit: 100,
      });
      setTxns(res.transactions || []);
      setTotal(res.total || 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [search, txnType, minAmount]);

  const loadBatches = useCallback(async () => {
    try {
      setBatches(await apiClient.getIngestionBatches());
    } catch {
      setBatches([]);
    }
  }, []);

  useEffect(() => {
    loadTxns();
  }, [loadTxns]);

  useEffect(() => {
    if (tab === 'batches') loadBatches();
  }, [tab, loadBatches]);

  const handlePreview = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.previewUpload(file, institution);
      setPreview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.importUpload(file, institution);
      setNotice(
        `Imported ${res.imported_rows} transaction(s) in batch ${res.batch_id} (${res.duplicate_rows} duplicates, ${res.invalid_rows} invalid rows preserved in batch log).`,
      );
      setPreview(null);
      setFile(null);
      await loadTxns();
      await loadBatches();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConnectorSync = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.syncSyntheticConnector();
      setNotice(
        `Synthetic connector ingested ${res.imported_rows} demo transactions (Origin Txn: ${res.sample_origin_txn_id}). ${res.connector_notice}`,
      );
      await loadTxns();
      await loadBatches();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['explorer', `Ledger (${total.toLocaleString('en-IN')})`],
              ['ingest', 'Upload Dataset'],
              ['batches', 'Batches'],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`px-3.5 py-1.5 rounded-[6px] border font-mono text-xs font-bold uppercase transition-colors ${
                tab === k
                  ? 'bg-[#070707] text-white border-[#070707]'
                  : 'bg-white text-[#4d4d4d] border-[#dedede] hover:border-[#009bbe] hover:text-[#070707]'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleConnectorSync}
            disabled={busy}
            className="px-3.5 py-1.5 rounded-[6px] bg-white border border-[#dedede] text-[#333333] hover:border-[#009bbe] hover:text-[#070707] font-mono text-xs font-bold uppercase inline-flex items-center gap-1.5 transition-colors"
          >
            <Plug className="h-3.5 w-3.5" />
            Sync Demo Feed
          </button>
          <button
            type="button"
            onClick={loadTxns}
            disabled={loading}
            className="px-3.5 py-1.5 rounded-[6px] bg-[#009bbe] text-white hover:bg-[#007795] font-mono text-xs font-bold uppercase inline-flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-4 py-2.5 rounded-lg border border-[#15be74]/40 bg-[#15be74]/10 text-[#0d7a4a] font-mono text-xs">
          <strong>[INGESTED]</strong> {notice}
        </div>
      )}
      {error && (
        <div className="px-4 py-2.5 rounded-lg border border-[#ffccc4] bg-[#ffece8] text-[#ba2c2a] font-mono text-xs">
          <strong>[ERROR]</strong> {error}
        </div>
      )}

      {tab === 'explorer' && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1 min-w-[220px] relative">
              <Search className="h-3.5 w-3.5 text-[#898989] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search txn ID, account, UTR/reference, or institution…"
                className="w-full pl-9 pr-3 py-2 rounded-[6px] bg-white border border-[#dedede] font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#009bbe]/30 focus:border-[#009bbe]"
              />
            </div>
            <select
              aria-label="Filter by transaction type"
              value={txnType}
              onChange={(e) => setTxnType(e.target.value)}
              className="px-3 py-2 rounded-[6px] bg-white border border-[#dedede] font-mono text-xs font-bold uppercase text-[#333333]"
            >
              <option value="">All types</option>
              <option value="UPI">UPI</option>
              <option value="IMPS">IMPS</option>
              <option value="NEFT">NEFT</option>
              <option value="WIRE">WIRE</option>
              <option value="CASH_DEPOSIT">CASH DEPOSIT</option>
            </select>
            <input
              type="number"
              value={minAmount}
              onChange={(e) => setMinAmount(e.target.value)}
              placeholder="Min ₹"
              className="w-32 px-3 py-2 rounded-[6px] bg-white border border-[#dedede] font-mono text-xs"
            />
          </div>

          <div className="brutal-card overflow-hidden">
            {loading ? (
              <div className="p-10 text-center font-mono text-xs text-[#898989]">LOADING TRANSACTIONS…</div>
            ) : txns.length === 0 ? (
              <div className="p-10 text-center font-mono text-xs text-[#898989]">NO TRANSACTIONS MATCH THESE FILTERS.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="u21-dark-surface text-white font-mono uppercase text-[10px]">
                      <th className="py-3 px-4 font-bold">Txn ID</th>
                      <th className="py-3 px-4 font-bold">Sender → Receiver</th>
                      <th className="py-3 px-4 font-bold text-right">Amount (INR)</th>
                      <th className="py-3 px-4 font-bold">Type</th>
                      <th className="py-3 px-4 font-bold">Institution / Ref</th>
                      <th className="py-3 px-4 font-bold">Time</th>
                      <th className="py-3 px-4 text-right font-bold">Entity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ebebeb]">
                    {txns.map((t) => (
                      <tr key={t.txn_id} className="bg-white hover:bg-[#f5f5f5] transition-colors">
                        <td className="py-3 px-4 font-mono font-bold text-[#070707] whitespace-nowrap">{t.txn_id}</td>
                        <td className="py-3 px-4 font-mono whitespace-nowrap text-[#333333]">
                          {t.sender_account_id} <span className="text-[#009bbe] font-bold">→</span> {t.receiver_account_id}
                        </td>
                        <td className="py-3 px-4 font-mono font-bold tabular-nums text-right whitespace-nowrap text-[#070707]">
                          ₹{Number(t.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded-[5px] border border-[#b1f8ff] bg-[#f0fbfe] text-[#005870] font-mono text-[10px] font-bold uppercase">
                            {t.txn_type}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <div className="font-medium text-[#070707]">{t.source_institution}</div>
                          {t.payment_reference && <div className="font-mono text-[10px] text-[#898989]">{t.payment_reference}</div>}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-[#696969] whitespace-nowrap">
                          {formatDateTime(t.timestamp)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => navigate(`/entities/${encodeURIComponent(t.sender_account_id)}`)}
                            className="px-2.5 py-1 rounded-[5px] border border-[#dedede] bg-white hover:border-[#009bbe] hover:text-[#009bbe] font-mono text-[10px] font-bold uppercase inline-flex items-center gap-1 transition-colors"
                          >
                            Inspect <ArrowRight className="h-3 w-3" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {tab === 'ingest' && (
        <div className="brutal-card p-6 space-y-5">
          <div>
            <h2 className="font-display text-base font-bold uppercase">Upload &amp; Validate Bank Statement</h2>
            <p className="font-mono text-xs mt-1">
              Supports .csv, .json, and .xlsx. Preview detects missing columns, bad timestamps/amounts, and duplicates
              before writing to the ledger.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-mono text-[11px] font-bold uppercase mb-1.5 pl-2">Dataset File *</label>
              <input
                type="file"
                accept=".csv,.json,.xlsx"
                onChange={(e) => {
                  setFile(e.target.files?.[0] || null);
                  setPreview(null);
                }}
                className="w-full px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
              />
            </div>
            <div>
              <label className="block font-mono text-[11px] font-bold uppercase mb-1.5 pl-2">
                Source Institution
              </label>
              <input
                type="text"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                className="w-full px-4 py-2.5 rounded-full border-2 border-black bg-white font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={!file || busy}
              onClick={handlePreview}
              className="px-5 py-2 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white disabled:opacity-40 inline-flex items-center gap-1.5"
            >
              <Upload className="h-3.5 w-3.5" />
              {busy ? 'Validating…' : '1. Preview & Validate'}
            </button>
            {preview && preview.valid_rows > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={handleCommit}
                className="px-5 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black disabled:opacity-40"
              >
                2. Commit {preview.valid_rows} Valid Row(s)
              </button>
            )}
          </div>

          {preview && (
            <div className="space-y-4 pt-3 border-t-2 border-dashed border-black">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="p-4 rounded-2xl border-2 border-black">
                  <div className="font-mono text-[10px] uppercase">Total rows</div>
                  <div className="font-mono text-xl font-bold">{preview.total_rows}</div>
                </div>
                <div className="p-4 rounded-2xl border-2 border-black bg-black text-white">
                  <div className="font-mono text-[10px] uppercase">Valid rows</div>
                  <div className="font-mono text-xl font-bold">{preview.valid_rows}</div>
                </div>
                <div className="p-4 rounded-2xl border-2 border-dashed border-black">
                  <div className="font-mono text-[10px] uppercase">Duplicates</div>
                  <div className="font-mono text-xl font-bold">{preview.duplicate_rows}</div>
                </div>
                <div className="p-4 rounded-2xl border-2 border-dashed border-black">
                  <div className="font-mono text-[10px] uppercase">Invalid rows</div>
                  <div className="font-mono text-xl font-bold">{preview.invalid_rows}</div>
                </div>
              </div>

              {preview.validation_errors?.length > 0 && (
                <div className="p-4 rounded-2xl border-2 border-black space-y-2">
                  <div className="font-mono text-xs font-bold uppercase">
                    Validation Errors &amp; Duplicates (Not Silently Discarded)
                  </div>
                  <ul className="space-y-1 font-mono text-xs max-h-48 overflow-y-auto">
                    {preview.validation_errors.map((e: any, idx: number) => (
                      <li key={idx}>
                        Row #{e.row_number} {e.txn_id ? `(${e.txn_id})` : ''}: {(e.errors || []).join(' ')}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'batches' && (
        <div className="brutal-card overflow-hidden">
          {batches.length === 0 ? (
            <div className="p-10 text-center font-mono text-xs">
              NO INGESTION BATCHES YET. UPLOAD A DATASET OR CLICK “SYNC DEMO FEED”.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b-2 border-black bg-black text-white font-mono uppercase text-[11px]">
                    <th className="py-3 px-4 font-bold">Batch ID</th>
                    <th className="py-3 px-4 font-bold">Source</th>
                    <th className="py-3 px-4 font-bold">Format</th>
                    <th className="py-3 px-4 font-bold text-right">Imported / Total</th>
                    <th className="py-3 px-4 font-bold text-right">Dup / Invalid</th>
                    <th className="py-3 px-4 font-bold">By</th>
                    <th className="py-3 px-4 font-bold text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y-2 divide-black">
                  {batches.map((b) => (
                    <tr key={b.batch_id} className="bg-white">
                      <td className="py-3 px-4 font-mono font-bold">{b.batch_id}</td>
                      <td className="py-3 px-4">{b.source_name}</td>
                      <td className="py-3 px-4 font-mono font-bold">{b.file_format}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {b.imported_rows} / {b.total_rows}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {b.duplicate_rows} / {b.invalid_rows}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px]">{b.uploaded_by}</td>
                      <td className="py-3 px-4 text-right font-mono text-[11px]">{formatDateTime(b.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
