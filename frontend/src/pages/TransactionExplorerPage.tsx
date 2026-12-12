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
  const [columnOverrides, setColumnOverrides] = useState<Record<string, string>>({});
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

  const handlePreview = async (overrides?: Record<string, string>) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const mappingArg = overrides ?? columnOverrides;
      const cleanMap = Object.fromEntries(Object.entries(mappingArg).filter(([, v]) => Boolean(v)));
      const res = await apiClient.previewUpload(
        file,
        institution,
        Object.keys(cleanMap).length ? cleanMap : undefined,
      );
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
      const cleanMap = Object.fromEntries(Object.entries(columnOverrides).filter(([, v]) => Boolean(v)));
      const res = await apiClient.importUpload(
        file,
        institution,
        Object.keys(cleanMap).length ? cleanMap : undefined,
      );
      setNotice(
        `Imported ${res.imported_rows} ${res.file_format || ''} transaction(s) in batch ${res.batch_id} (${res.duplicate_rows} duplicates, ${res.invalid_rows} invalid rows preserved in batch log).`,
      );
      setPreview(null);
      setFile(null);
      setColumnOverrides({});
      await Promise.all([loadTxns(), loadBatches()]);
      setTab('batches');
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
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#ebebeb] pb-3">
            <div>
              <h2 className="font-display text-base font-bold uppercase text-[#070707]">
                Upload &amp; Validate Bank Statement
              </h2>
              <p className="font-mono text-xs text-[#696969] mt-0.5">
                Supports .csv, .json, and .xlsx. Detects format, maps columns, and validates rows before writing to the ledger.
              </p>
            </div>
            {file && (
              <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-1 rounded-[5px] bg-[#15be74]/15 text-[#0d7a4a] border border-[#15be74]/30">
                DETECTED: {file.name.split('.').pop()?.toUpperCase() || 'FILE'}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-mono text-[10px] font-bold uppercase text-[#696969] mb-1.5">
                Dataset File (.csv, .json, .xlsx) *
              </label>
              <input
                type="file"
                accept=".csv,.json,.xlsx,text/csv,application/json"
                onChange={(e) => {
                  setFile(e.target.files?.[0] || null);
                  setPreview(null);
                  setColumnOverrides({});
                }}
                className="w-full px-3 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs text-[#070707] file:mr-2.5 file:py-1 file:px-2.5 file:rounded-[5px] file:border-0 file:bg-[#f5f5f5] file:font-mono file:text-[10px] file:font-bold"
              />
            </div>
            <div>
              <label className="block font-mono text-[10px] font-bold uppercase text-[#696969] mb-1.5">
                Source Institution
              </label>
              <input
                type="text"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs text-[#070707] focus:border-[#009bbe] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={!file || busy}
              onClick={() => handlePreview()}
              className="px-4 py-2 bg-[#009bbe] text-white rounded-[6px] font-mono text-xs font-bold uppercase hover:bg-[#007795] transition-colors disabled:opacity-40 inline-flex items-center gap-1.5"
            >
              <Upload className="h-3.5 w-3.5" />
              {busy ? 'Validating…' : '1. Preview & Validate'}
            </button>
            {preview && preview.valid_rows > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={handleCommit}
                className="px-4 py-2 bg-[#15be74] text-white rounded-[6px] font-mono text-xs font-bold uppercase hover:bg-[#0d9c5d] transition-colors disabled:opacity-40"
              >
                2. Commit {preview.valid_rows} Valid {preview.file_format} Row(s)
              </button>
            )}
          </div>

          {preview && (
            <div className="space-y-4 pt-4 border-t border-[#ebebeb]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                  <span className="px-2.5 py-0.5 rounded-[5px] bg-[#070707] text-white font-bold uppercase">
                    FORMAT: {preview.file_format}
                  </span>
                  <span className="text-[#696969]">{preview.filename}</span>
                </div>
                <span className="font-mono text-[10px] text-[#898989]">
                  {(preview.detected_headers || []).length} columns detected
                </span>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="p-4 rounded-xl border border-[#dedede] border-t-4 border-t-[#102e44] bg-white">
                  <div className="font-mono text-[10px] uppercase text-[#898989]">Total rows</div>
                  <div className="font-mono text-xl font-bold text-[#070707] mt-0.5">{preview.total_rows}</div>
                </div>
                <div className="p-4 rounded-xl u21-dark-surface text-white border-t-4 border-t-[#15be74]">
                  <div className="font-mono text-[10px] uppercase text-white/70">Valid rows</div>
                  <div className="font-mono text-xl font-bold text-[#15be74] mt-0.5">{preview.valid_rows}</div>
                </div>
                <div className="p-4 rounded-xl border border-[#dedede] border-t-4 border-t-[#f59e0b] bg-white">
                  <div className="font-mono text-[10px] uppercase text-[#898989]">Duplicates</div>
                  <div className="font-mono text-xl font-bold text-[#b45309] mt-0.5">{preview.duplicate_rows}</div>
                </div>
                <div className="p-4 rounded-xl border border-[#dedede] border-t-4 border-t-[#e74a44] bg-white">
                  <div className="font-mono text-[10px] uppercase text-[#898989]">Invalid rows</div>
                  <div className="font-mono text-xl font-bold text-[#ba2c2a] mt-0.5">{preview.invalid_rows}</div>
                </div>
              </div>

              {/* Column mapping override UI when required columns are missing or custom CSV headers are used */}
              {(preview.detected_headers || []).length > 0 && (
                <div className="p-4 rounded-xl border border-[#dedede] bg-[#f5f5f5]/60 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold uppercase text-[#070707]">
                      Column Mapping ({preview.missing_required_columns?.length ? `${preview.missing_required_columns.length} required missing` : 'All required matched'})
                    </span>
                    <button
                      type="button"
                      onClick={() => handlePreview(columnOverrides)}
                      disabled={busy}
                      className="px-2.5 py-1 rounded-[5px] bg-[#070707] text-white font-mono text-[10px] font-bold uppercase hover:bg-[#009bbe] transition-colors"
                    >
                      Re-Validate Mapping
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {(['sender_account', 'receiver_account', 'amount', 'timestamp'] as const).map((field) => {
                      const val = columnOverrides[field] ?? preview.column_mapping?.[field] ?? '';
                      return (
                        <label key={field} className="block space-y-1">
                          <span className="font-mono text-[10px] font-bold uppercase text-[#696969]">{field} *</span>
                          <select
                            value={val}
                            onChange={(e) => {
                              const next = { ...columnOverrides, [field]: e.target.value };
                              setColumnOverrides(next);
                            }}
                            className="w-full px-2.5 py-1.5 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs text-[#070707]"
                          >
                            <option value="">— Select CSV column —</option>
                            {(preview.detected_headers || []).map((h: string) => (
                              <option key={h} value={h}>
                                {h}
                              </option>
                            ))}
                          </select>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Parsed Preview Rows Table */}
              {preview.preview_records?.length > 0 && (
                <div className="rounded-xl border border-[#dedede] overflow-hidden">
                  <div className="px-4 py-2.5 u21-dark-surface text-white font-mono text-[11px] font-bold uppercase">
                    Parsed {preview.file_format} Preview (first {preview.preview_records.length} valid rows)
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead>
                        <tr className="bg-[#f5f5f5] border-b border-[#dedede] font-mono text-[10px] uppercase text-[#696969]">
                          <th className="py-2 px-3">Txn ID</th>
                          <th className="py-2 px-3">Sender → Receiver</th>
                          <th className="py-2 px-3 text-right">Amount (INR)</th>
                          <th className="py-2 px-3">Type</th>
                          <th className="py-2 px-3">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#ebebeb] font-mono text-[11px]">
                        {preview.preview_records.slice(0, 10).map((r: any) => (
                          <tr key={r.txn_id} className="bg-white">
                            <td className="py-2 px-3 font-bold text-[#070707]">{r.txn_id}</td>
                            <td className="py-2 px-3 text-[#4d4d4d]">
                              {r.sender_account_id} → {r.receiver_account_id}
                            </td>
                            <td className="py-2 px-3 text-right font-bold text-[#070707]">₹{r.amount}</td>
                            <td className="py-2 px-3 text-[#005870]">{r.txn_type}</td>
                            <td className="py-2 px-3 text-[#696969]">{r.timestamp}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {preview.validation_errors?.length > 0 && (
                <div className="p-4 rounded-xl border border-[#ffccc4] bg-[#ffece8]/50 space-y-2">
                  <div className="font-mono text-xs font-bold uppercase text-[#920d13]">
                    Validation Errors &amp; Duplicates ({preview.validation_errors.length})
                  </div>
                  <ul className="space-y-1 font-mono text-xs text-[#4d4d4d] max-h-48 overflow-y-auto">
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
            <div className="p-10 text-center font-mono text-xs text-[#898989]">
              NO INGESTION BATCHES YET. UPLOAD A DATASET OR CLICK “SYNC DEMO FEED”.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="u21-dark-surface text-white font-mono uppercase text-[10px]">
                    <th className="py-3 px-4 font-bold">Batch ID</th>
                    <th className="py-3 px-4 font-bold">Source</th>
                    <th className="py-3 px-4 font-bold">Format</th>
                    <th className="py-3 px-4 font-bold text-right">Imported / Total</th>
                    <th className="py-3 px-4 font-bold text-right">Dup / Invalid</th>
                    <th className="py-3 px-4 font-bold">By</th>
                    <th className="py-3 px-4 font-bold text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ebebeb]">
                  {batches.map((b) => (
                    <tr key={b.batch_id} className="bg-white hover:bg-[#f5f5f5] transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-[#070707]">{b.batch_id}</td>
                      <td className="py-3 px-4 text-[#333333]">{b.source_name}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-[5px] font-mono text-[10px] font-bold uppercase ${
                            b.file_format === 'CSV'
                              ? 'bg-[#15be74]/15 text-[#0d7a4a]'
                              : b.file_format === 'XLSX'
                                ? 'bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff]'
                                : 'bg-[#ebebeb] text-[#4d4d4d]'
                          }`}
                        >
                          {b.file_format}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#070707] font-bold">
                        {b.imported_rows} / {b.total_rows}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#696969]">
                        {b.duplicate_rows} / {b.invalid_rows}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-[#4d4d4d]">{b.uploaded_by}</td>
                      <td className="py-3 px-4 text-right font-mono text-[11px] text-[#696969]">
                        {formatDateTime(b.created_at)}
                      </td>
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
