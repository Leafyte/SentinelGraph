import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, RefreshCw, ChevronDown, ChevronRight, ShieldCheck } from 'lucide-react';
import { apiClient } from '../api/client';
import { AuditLogRow } from '../types';
import { AUDIT_ACTOR_OPTIONS, formatDateTime } from '../labels';

interface ChainResult {
  valid: boolean;
  entries: number;
  reason?: string;
  unavailable?: boolean;
}

const actionChipStyle = (action: string) => {
  const a = action.toUpperCase();
  if (a.includes('LLM')) return 'bg-[#f0fbfe] text-[#005870] border-[#b1f8ff]';
  if (a.includes('ANALYST') || a.includes('OVERRIDE')) return 'bg-[#15be74]/15 text-[#0d7a4a] border-[#15be74]/40';
  if (a.includes('FILING') || a.includes('RISK') || a.includes('BLOCK')) return 'bg-[#ffece8] text-[#ba2c2a] border-[#ffccc4]';
  return 'bg-[#f5f5f5] text-[#4d4d4d] border-[#dedede]';
};

export const AuditLogPage: React.FC = () => {
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [actorFilter, setActorFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [verifyingCase, setVerifyingCase] = useState<string | null>(null);
  const [verifiedChains, setVerifiedChains] = useState<Record<string, ChainResult>>({});

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.getAuditLogs({
        actor: actorFilter || undefined,
        action_type: actionFilter || undefined,
        limit: 200,
      });
      setLogs(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [actorFilter, actionFilter]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const verifyCase = async (caseId: string) => {
    setVerifyingCase(caseId);
    try {
      const res = await apiClient.verifyAuditChain(caseId);
      setVerifiedChains((prev) => ({ ...prev, [caseId]: res }));
    } catch (err) {
      setVerifiedChains((prev) => ({
        ...prev,
        [caseId]: { valid: false, entries: 0, reason: err instanceof Error ? err.message : String(err) },
      }));
    } finally {
      setVerifyingCase(null);
    }
  };

  const q = searchQuery.trim().toLowerCase();
  const filteredLogs = logs.filter(
    (l) =>
      !q ||
      (l.case_id && l.case_id.toLowerCase().includes(q)) ||
      (l.alert_id && l.alert_id.toLowerCase().includes(q)) ||
      l.actor.toLowerCase().includes(q) ||
      l.action_type.toLowerCase().includes(q) ||
      l.description.toLowerCase().includes(q) ||
      l.verification_hash.toLowerCase().includes(q),
  );

  const llmCallsCount = filteredLogs.filter((l) => l.action_type === 'LLM_CALL').length;
  const uniqueCases = new Set(filteredLogs.map((l) => l.case_id).filter(Boolean)).size;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#dedede]">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#070707]">Audit Trail</h1>
          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-[5px] bg-[#15be74]/15 text-[#0d7a4a] border border-[#15be74]/30">
            <ShieldCheck className="h-3 w-3" /> SHA-256 CHAINED
          </span>
          <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-[5px] bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff]">
            {llmCallsCount} LLM CALLS · {uniqueCases} CASES
          </span>
        </div>

        <button
          type="button"
          onClick={fetchLogs}
          disabled={loading}
          className="px-3.5 py-1.5 rounded-[6px] bg-white border border-[#dedede] text-[#333333] hover:border-[#009bbe] hover:text-[#070707] font-mono text-xs font-bold uppercase inline-flex items-center gap-1.5 transition-colors"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="px-4 py-2.5 rounded-lg border border-[#ffccc4] bg-[#ffece8] text-[#ba2c2a] font-mono text-xs flex items-center justify-between gap-3">
          <span>[ERROR] {error}</span>
          <button type="button" onClick={fetchLogs} className="px-3 py-0.5 rounded bg-[#e74a44] text-white font-bold uppercase">
            Retry
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-[240px] relative">
          <Search className="h-3.5 w-3.5 text-[#898989] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Filter by case ID, actor, action, or SHA-256 hash…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 rounded-[6px] bg-white border border-[#dedede] font-mono text-xs text-[#070707] focus:outline-none focus:ring-2 focus:ring-[#009bbe]/30 focus:border-[#009bbe]"
          />
        </div>

        <select
          aria-label="Filter by actor"
          value={actorFilter}
          onChange={(e) => setActorFilter(e.target.value)}
          className="px-3 py-2 rounded-[6px] bg-white border border-[#dedede] font-mono text-xs font-bold uppercase text-[#333333]"
        >
          <option value="">All actors</option>
          {AUDIT_ACTOR_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by action type"
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="px-3 py-2 rounded-[6px] bg-white border border-[#dedede] font-mono text-xs font-bold uppercase text-[#333333]"
        >
          <option value="">All actions</option>
          {[...new Set(logs.map((l) => l.action_type))].sort().map((action) => (
            <option key={action} value={action}>
              {action.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
      </div>

      {/* Logs Table */}
      <div className="brutal-card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center font-mono text-xs text-[#898989]">LOADING AUDIT RECORDS…</div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center font-mono text-xs text-[#898989]">NO AUDIT RECORDS MATCH THE ACTIVE FILTER.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="u21-dark-surface text-white font-mono uppercase tracking-wider text-[10px]">
                  <th className="py-3 pl-4 pr-2 w-8" />
                  <th className="py-3 px-3 font-bold">Case</th>
                  <th className="py-3 px-3 font-bold">Actor</th>
                  <th className="py-3 px-3 font-bold">Action</th>
                  <th className="py-3 px-3 font-bold">Summary</th>
                  <th className="py-3 px-3 font-bold text-right">Duration</th>
                  <th className="py-3 px-3 font-bold">SHA-256</th>
                  <th className="py-3 px-4 font-bold text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ebebeb]">
                {filteredLogs.map((l) => {
                  const isExpanded = expandedId === l.id;
                  const chainStatus = l.case_id ? verifiedChains[l.case_id] : undefined;
                  return (
                    <React.Fragment key={l.id}>
                      <tr className="bg-white hover:bg-[#f5f5f5] transition-colors">
                        <td className="py-3 pl-4 pr-1">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : l.id)}
                            className="h-6 w-6 rounded-[5px] border border-[#dedede] flex items-center justify-center text-[#696969] hover:border-[#009bbe] hover:text-[#009bbe]"
                            aria-label={isExpanded ? 'Collapse entry details' : 'Expand entry details'}
                          >
                            {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                          </button>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {l.case_id ? (
                            <div className="flex items-center gap-2">
                              <Link to={`/investigations/${l.case_id}`} className="font-mono font-bold text-[#009bbe] hover:underline">
                                {l.case_id}
                              </Link>
                              {chainStatus ? (
                                <span
                                  title={chainStatus.reason || `${chainStatus.entries} entries verified`}
                                  className={`font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded-[4px] ${
                                    chainStatus.unavailable
                                      ? 'bg-[#fff4ce] text-[#854d0e]'
                                      : chainStatus.valid
                                        ? 'bg-[#15be74]/15 text-[#0d7a4a]'
                                        : 'bg-[#e74a44] text-white'
                                  }`}
                                >
                                  {chainStatus.unavailable ? 'OFFLINE' : chainStatus.valid ? '✓ INTACT' : '! BROKEN'}
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => verifyCase(l.case_id!)}
                                  disabled={verifyingCase === l.case_id}
                                  className="font-mono text-[10px] font-bold uppercase border border-[#dedede] bg-white rounded-[4px] px-2 py-0.5 hover:border-[#15be74] hover:text-[#0d7a4a] transition-colors"
                                >
                                  {verifyingCase === l.case_id ? '…' : 'Verify'}
                                </button>
                              )}
                            </div>
                          ) : l.alert_id ? (
                            <Link to={`/alerts?search=${encodeURIComponent(l.alert_id)}`} className="font-mono font-bold text-[#009bbe] hover:underline">
                              {l.alert_id}
                            </Link>
                          ) : (
                            <span className="font-mono text-[#898989]">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-bold text-[#070707] whitespace-nowrap">{l.actor}</td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded-[5px] border font-mono text-[10px] font-bold uppercase ${actionChipStyle(l.action_type)}`}>
                            {l.action_type}
                          </span>
                        </td>
                        <td className="py-3 px-3 max-w-xs truncate text-[#4d4d4d]" title={l.description}>
                          {l.description}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right text-[#696969] whitespace-nowrap">
                          {l.execution_time_ms.toFixed(1)} ms
                        </td>
                        <td
                          className="py-3 px-3 font-mono text-[10px] text-[#898989] max-w-[120px] truncate"
                          title={l.verification_hash}
                        >
                          {l.verification_hash}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[11px] text-[#696969] whitespace-nowrap">
                          {formatDateTime(l.timestamp)}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-[#f5f5f5]/70">
                          <td colSpan={8} className="px-8 py-4 space-y-2.5 text-xs border-t border-[#dedede]">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 font-mono text-[11px] text-[#333333]">
                              <div className="break-all">
                                <strong className="text-[#070707]">HASH: </strong>
                                {l.verification_hash}
                              </div>
                              <div className="break-all">
                                <strong className="text-[#070707]">PREV: </strong>
                                {l.prev_hash || 'GENESIS'}
                              </div>
                            </div>
                            {l.output_payload && (
                              <pre className="p-3 rounded-lg border border-[#dedede] bg-white font-mono text-[11px] overflow-x-auto max-h-60">
                                {JSON.stringify(l.output_payload, null, 2)}
                              </pre>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
