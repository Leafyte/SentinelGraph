import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Play, Download, ArrowRight } from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import { apiClient } from '../api/client';
import { NetworkGraphView } from '../components/NetworkGraphView';
import { formatDateTime } from '../labels';

interface FundFlowPageProps {
  embedded?: boolean;
  initialAccountId?: string;
  initialOriginTxn?: string;
}

/** Modules B, C & E: Multi-Layer Fund Flow Reconstruction, Interactive Graph & Chronological Timeline. */
export const FundFlowPage: React.FC<FundFlowPageProps> = ({
  embedded = false,
  initialAccountId = '',
  initialOriginTxn = '',
}) => {
  const [params] = useSearchParams();
  const [originTxn, setOriginTxn] = useState(initialOriginTxn || params.get('txn') || '');
  const [accountId, setAccountId] = useState(initialAccountId || params.get('account') || '');
  const [maxHops, setMaxHops] = useState(4);
  const [windowHours, setWindowHours] = useState(72);
  const [method, setMethod] = useState<'PROPORTIONAL' | 'FIFO'>('PROPORTIONAL');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<any | null>(null);
  const [timeline, setTimeline] = useState<any | null>(null);
  const [subTab, setSubTab] = useState<'swimlanes' | 'burst' | 'graph' | 'paths' | 'timeline'>('swimlanes');
  const [sampleTxns, setSampleTxns] = useState<any[]>([]);

  // Build horizontal hop swimlane columns from reconstructed paths
  const hopLanes = useMemo(() => {
    if (!result?.paths?.length) return [];
    const byHop: Record<number, Record<string, { account: string; amount: number; paths: number }>> = {};
    for (const p of result.paths) {
      const amt = Number(p.amount_attributed || 0);
      const chain: string[] = p.account_path || [];
      chain.forEach((acc, hopIdx) => {
        byHop[hopIdx] ??= {};
        if (!byHop[hopIdx][acc]) {
          byHop[hopIdx][acc] = { account: acc, amount: 0, paths: 0 };
        }
        byHop[hopIdx][acc].amount += amt;
        byHop[hopIdx][acc].paths += 1;
      });
    }
    const labels = ['Hop 0 · Origin', 'Hop 1 · Mule Hub', 'Hop 2 · Layering', 'Hop 3 · Dispersion', 'Hop 4+ · Exit'];
    const bgs = ['bg-[#102e44] text-white', 'bg-[#e74a44] text-white', 'bg-[#f59e0b] text-white', 'bg-[#009bbe] text-white', 'bg-[#15be74] text-white'];
    return Object.keys(byHop)
      .map(Number)
      .sort((a, b) => a - b)
      .map((hop) => ({
        hop,
        title: labels[Math.min(hop, labels.length - 1)],
        bg: bgs[hop % bgs.length],
        nodes: Object.values(byHop[hop]).sort((a, b) => b.amount - a.amount),
      }));
  }, [result]);

  // Build credit (+)/debit (-) burst chart from chronological timeline events
  const burstData = useMemo(() => {
    const events: any[] = timeline?.events || [];
    const focusAcc = result?.origin_transaction?.receiver_account_id || accountId;
    return events
      .filter((ev) => ev.amount !== undefined && ev.amount !== null && Number(ev.amount) > 0)
      .slice(-24)
      .map((ev, idx) => {
        const amt = Number(ev.amount);
        const isOut =
          ev.direction === 'OUTGOING' ||
          ev.event_type === 'OUTGOING_TRANSFER' ||
          (focusAcc && ev.sender_account_id === focusAcc);
        return {
          idx: idx + 1,
          label: ev.timestamp ? String(ev.timestamp).slice(11, 16) : `#${idx + 1}`,
          signed: isOut ? -amt : amt,
          absAmount: amt,
          direction: isOut ? 'OUTFLOW' : 'INFLOW',
          txn: ev.txn_id || ev.title || `Event ${idx + 1}`,
        };
      });
  }, [timeline, result, accountId]);

  useEffect(() => {
    apiClient
      .getTransactions({ limit: 8 })
      .then((res) => {
        const list = res.transactions || [];
        setSampleTxns(list);
        if (!originTxn && !accountId && list.length > 0) {
          setOriginTxn(list[0].txn_id);
        }
      })
      .catch(() => {});
  }, []);

  const runTrace = useCallback(async () => {
    if (!originTxn.trim() && !accountId.trim()) {
      setError('Enter an Originating Transaction ID or Account ID.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.reconstructFundFlow({
        origin_txn_id: originTxn.trim() || undefined,
        account_id: accountId.trim() || undefined,
        max_hops: maxHops,
        time_window_hours: windowHours,
        allocation_method: method,
      });
      setResult(data);
      const tl = await apiClient.getTimeline({
        account_id: data.origin_transaction?.receiver_account_id,
      });
      setTimeline(tl);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [originTxn, accountId, maxHops, windowHours, method]);

  useEffect(() => {
    if (initialOriginTxn || initialAccountId || params.get('txn') || params.get('account')) {
      runTrace();
    }
  }, [params, initialOriginTxn, initialAccountId]);

  const exportSnapshotJson = () => {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SUSHEVA_FUND_FLOW_${result.origin_transaction.txn_id}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {!embedded && (
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-[#dedede]">
          <div>
            <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-2.5 py-0.5 rounded-[5px] bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff] mb-1.5">
              EXACT DECIMAL RECONSTRUCTION
            </span>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#070707]">
              Fund Flow Reconstruction
            </h1>
            <p className="font-mono text-xs text-[#696969] mt-0.5">
              Multi-hop conservation · Split &amp; consolidation detection · Chronological timeline
            </p>
          </div>
          {result && (
            <button
              type="button"
              onClick={exportSnapshotJson}
              className="px-3.5 py-2 bg-white text-[#070707] border border-[#dedede] rounded-[6px] font-mono text-xs font-bold uppercase hover:border-[#009bbe] hover:text-[#007795] transition-colors inline-flex items-center gap-1.5 self-start sm:self-auto"
            >
              <Download className="h-3.5 w-3.5" />
              Export JSON
            </button>
          )}
        </div>
      )}

      {/* Parameter Form */}
      <div className="brutal-card p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <div>
            <label className="block font-mono text-[10px] font-bold uppercase text-[#696969] mb-1">Origin Txn ID</label>
            <input
              type="text"
              value={originTxn}
              onChange={(e) => setOriginTxn(e.target.value)}
              placeholder="TXN_..."
              className="w-full px-3 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs text-[#070707] focus:border-[#009bbe] focus:outline-none"
            />
          </div>
          <div>
            <label className="block font-mono text-[10px] font-bold uppercase text-[#696969] mb-1">Or Seed Account</label>
            <input
              type="text"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              placeholder="ACC_..."
              className="w-full px-3 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs text-[#070707] focus:border-[#009bbe] focus:outline-none"
            />
          </div>
          <div>
            <label className="block font-mono text-[10px] font-bold uppercase text-[#696969] mb-1">Max Hops</label>
            <select
              value={maxHops}
              onChange={(e) => setMaxHops(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs font-bold text-[#070707]"
            >
              {[1, 2, 3, 4, 5, 6].map((h) => (
                <option key={h} value={h}>
                  {h} hops
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-mono text-[10px] font-bold uppercase text-[#696969] mb-1">Time Window</label>
            <select
              value={windowHours}
              onChange={(e) => setWindowHours(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs font-bold text-[#070707]"
            >
              <option value={6}>6 hours</option>
              <option value={24}>24 hours</option>
              <option value={72}>72 hours</option>
              <option value={168}>7 days</option>
            </select>
          </div>
          <div>
            <label className="block font-mono text-[10px] font-bold uppercase text-[#696969] mb-1">Allocation</label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as 'PROPORTIONAL' | 'FIFO')}
              className="w-full px-3 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs font-bold text-[#070707]"
            >
              <option value="PROPORTIONAL">PROPORTIONAL</option>
              <option value="FIFO">FIFO</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[10px] font-bold uppercase text-[#898989]">Quick pick:</span>
            {sampleTxns.slice(0, 4).map((t) => (
              <button
                key={t.txn_id}
                type="button"
                onClick={() => {
                  setOriginTxn(t.txn_id);
                  setAccountId('');
                }}
                className="px-2.5 py-1 rounded-[5px] border border-[#dedede] bg-[#f5f5f5] text-[#4d4d4d] font-mono text-[10px] font-bold hover:border-[#009bbe] hover:bg-[#f0fbfe] hover:text-[#005870] transition-colors"
              >
                {t.txn_id}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={runTrace}
            className="px-4 py-2 bg-[#e74a44] text-white rounded-[6px] font-mono text-xs font-bold uppercase hover:bg-[#ba2c2a] transition-colors disabled:opacity-40 inline-flex items-center gap-1.5"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            {loading ? 'Reconstructing…' : 'Reconstruct Flow'}
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-xl border border-[#ffccc4] bg-[#ffece8] text-[#920d13] font-mono text-xs">
          <strong>[ERROR]</strong> {error}
        </div>
      )}

      {result && (
        <div className="space-y-5">
          {/* Conservation Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="brutal-card p-4 border-t-4 border-t-[#102e44]">
              <div className="font-mono text-[10px] font-bold uppercase text-[#898989]">Originating Amount</div>
              <div className="font-mono text-2xl font-bold tabular-nums text-[#070707] mt-1">
                ₹{Number(result.summary.original_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </div>
              <div className="font-mono text-[10px] text-[#696969] mt-1">{result.origin_transaction.txn_id}</div>
            </div>
            <div className="rounded-2xl u21-dark-surface text-white p-4 shadow-md border-t-4 border-t-[#e74a44]">
              <div className="font-mono text-[10px] font-bold uppercase text-white/70">Traced Downstream</div>
              <div className="font-mono text-2xl font-bold tabular-nums mt-1">
                ₹{Number(result.summary.traced_downstream_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </div>
              <div className="font-mono text-[10px] text-[#46daff] mt-1">
                {result.summary.intermediary_count} INTERMEDIARIES · {result.summary.path_count} PATHS
              </div>
            </div>
            <div className="brutal-card p-4 border-t-4 border-t-[#15be74]">
              <div className="font-mono text-[10px] font-bold uppercase text-[#898989]">Untraced / Retained</div>
              <div className="font-mono text-2xl font-bold tabular-nums text-[#070707] mt-1">
                ₹{Number(result.summary.untraced_or_retained_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </div>
              <div className="font-mono text-[10px] text-[#0d7a4a] font-bold mt-1">
                CONSERVATION: {result.summary.conservation_verified ? 'VERIFIED ✓' : 'CHECK'}
              </div>
            </div>
            <div className="brutal-card p-4 border-t-4 border-t-[#009bbe]">
              <div className="font-mono text-[10px] font-bold uppercase text-[#898989]">Splits / Consolidations</div>
              <div className="font-mono text-2xl font-bold tabular-nums text-[#070707] mt-1">
                {result.summary.split_events_count} / {result.summary.consolidation_events_count}
              </div>
              <div className="font-mono text-[10px] text-[#696969] mt-1">
                MAX-FLOW BOUND: ₹{Number(result.summary.max_flow_upper_bound).toLocaleString('en-IN')}
              </div>
            </div>
          </div>

          {/* Epistemic Disclaimer */}
          <div className="px-4 py-2.5 rounded-xl border border-[#fde68a] bg-[#fff4ce] text-[#854d0e] font-mono text-xs">
            <strong>[ATTRIBUTION NOTICE]</strong> {result.methodology_disclaimer}
          </div>

          {/* Subtabs */}
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['swimlanes', `Hop Swimlanes (${hopLanes.length})`],
                ['burst', `In/Out Burst Chart (${burstData.length})`],
                ['graph', 'Radial Flow Graph'],
                ['paths', `Paths (${result.paths.length})`],
                ['timeline', `Timeline (${timeline?.total_events ?? 0})`],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSubTab(k)}
                className={`px-4 py-1.5 rounded-[6px] border font-mono text-xs font-bold uppercase transition-colors ${
                  subTab === k
                    ? 'bg-[#070707] text-white border-[#070707]'
                    : 'bg-white text-[#4d4d4d] border-[#dedede] hover:border-[#009bbe] hover:text-[#070707]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          {subTab === 'swimlanes' && (
            <div className="brutal-card p-5 space-y-4">
              {hopLanes.length === 0 ? (
                <div className="p-8 text-center font-mono text-xs">NO MULTI-HOP PATHS RECONSTRUCTED.</div>
              ) : (
                <div className="flex items-stretch gap-3 overflow-x-auto pb-2">
                  {hopLanes.map((lane, lIdx) => (
                    <React.Fragment key={lane.hop}>
                      <div className="min-w-[210px] flex-1 rounded-xl border border-[#dedede] bg-white overflow-hidden flex flex-col">
                        <div className={`px-3.5 py-2.5 ${lane.bg} flex items-center justify-between`}>
                          <span className="font-display text-xs font-bold uppercase">{lane.title}</span>
                          <span className="px-2 py-0.5 rounded bg-black/25 text-white font-mono text-[10px] font-bold">
                            {lane.nodes.length}
                          </span>
                        </div>
                        <div className="p-3 space-y-2 flex-1 bg-[#f5f5f5]/50">
                          {lane.nodes.slice(0, 8).map((n) => (
                            <div
                              key={n.account}
                              className="p-2.5 rounded-lg border border-[#dedede] bg-white space-y-1"
                            >
                              <div className="font-mono text-xs font-bold text-[#070707] truncate" title={n.account}>
                                {n.account}
                              </div>
                              <div className="flex items-center justify-between font-mono text-[10px]">
                                <span className="px-2 py-0.5 rounded bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff] font-bold tabular-nums">
                                  ₹{Math.round(n.amount).toLocaleString('en-IN')}
                                </span>
                                <span className="text-[#898989]">{n.paths} path{n.paths === 1 ? '' : 's'}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                      {lIdx < hopLanes.length - 1 && (
                        <div className="flex items-center justify-center shrink-0">
                          <span className="h-7 w-7 rounded-full border border-[#dedede] bg-[#070707] text-[#46daff] flex items-center justify-center shadow-sm">
                            <ArrowRight className="h-3.5 w-3.5" />
                          </span>
                        </div>
                      )}
                    </React.Fragment>
                  ))}
                </div>
              )}
            </div>
          )}

          {subTab === 'burst' && (
            <div className="brutal-card p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ebebeb] pb-2">
                <h3 className="font-display text-sm font-bold uppercase text-[#070707]">Credit / Debit Velocity Burst</h3>
                <div className="flex items-center gap-2 font-mono text-[10px] font-bold">
                  <span className="px-2 py-0.5 rounded bg-[#15be74]/15 text-[#0d7a4a]">▲ INFLOW</span>
                  <span className="px-2 py-0.5 rounded bg-[#ffece8] text-[#ba2c2a]">▼ OUTFLOW</span>
                </div>
              </div>
              {burstData.length === 0 ? (
                <div className="h-56 flex items-center justify-center font-mono text-xs text-[#898989]">
                  NO TIMELINE TRANSFERS AVAILABLE FOR BURST CHART.
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={burstData} margin={{ top: 10, right: 20, left: 10, bottom: 5 }}>
                      <XAxis dataKey="label" stroke="#696969" fontSize={10} tickLine={false} />
                      <YAxis
                        stroke="#696969"
                        fontSize={10}
                        tickLine={false}
                        tickFormatter={(v) => `₹${Math.abs(Math.round(v / 1000))}k`}
                      />
                      <ReferenceLine y={0} stroke="#070707" strokeWidth={1.5} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#ffffff',
                          border: '1px solid #dedede',
                          borderRadius: '10px',
                          boxShadow: 'rgba(0,0,0,0.08) 0px 2px 10px',
                          fontSize: '11px',
                          color: '#070707',
                        }}
                        formatter={(_v: any, _n: any, props: any) => [
                          `${props?.payload?.direction} · ₹${Number(props?.payload?.absAmount || 0).toLocaleString('en-IN')}`,
                          props?.payload?.txn || 'Transfer',
                        ]}
                      />
                      <Bar dataKey="signed" barSize={18} radius={[4, 4, 4, 4]}>
                        {burstData.map((entry, idx) => (
                          <Cell key={`burst-${idx}`} fill={entry.signed >= 0 ? '#15be74' : '#e74a44'} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          )}

          {subTab === 'graph' && (
            <div className="brutal-card p-5 space-y-4">
              <NetworkGraphView graphData={result.graph} />
              {(result.splits.length > 0 || result.consolidations.length > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                  <div className="p-4 rounded-xl border border-[#dedede] bg-[#f5f5f5]/60 space-y-2">
                    <div className="font-mono text-xs font-bold uppercase text-[#070707]">
                      Split Events ({result.splits.length})
                    </div>
                    {result.splits.length === 0 ? (
                      <div className="font-mono text-xs text-[#898989]">None detected.</div>
                    ) : (
                      result.splits.map((s: any, i: number) => (
                        <div key={i} className="font-mono text-xs text-[#4d4d4d] border-t border-[#dedede] pt-1.5">
                          <strong className="text-[#070707]">{s.account_id}</strong> → {s.outbound_count} targets (₹{s.total_split_amount})
                        </div>
                      ))
                    )}
                  </div>
                  <div className="p-4 rounded-xl border border-[#dedede] bg-[#f5f5f5]/60 space-y-2">
                    <div className="font-mono text-xs font-bold uppercase text-[#070707]">
                      Consolidation Events ({result.consolidations.length})
                    </div>
                    {result.consolidations.length === 0 ? (
                      <div className="font-mono text-xs text-[#898989]">None detected.</div>
                    ) : (
                      result.consolidations.map((c: any, i: number) => (
                        <div key={i} className="font-mono text-xs text-[#4d4d4d] border-t border-[#dedede] pt-1.5">
                          <strong className="text-[#070707]">{c.account_id}</strong> ← {c.inbound_count} sources (₹{c.total_consolidated_amount})
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {subTab === 'paths' && (
            <div className="space-y-3">
              {result.paths.map((p: any, idx: number) => (
                <div key={idx} className="brutal-card p-5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-[#070707]">{p.account_path.join(' → ')}</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-[5px] bg-[#102e44] text-white font-mono text-xs font-bold">
                        ₹{p.amount_attributed}
                      </span>
                      <span className="px-2 py-0.5 rounded-[5px] border border-[#b1f8ff] bg-[#f0fbfe] text-[#005870] font-mono text-[10px] font-bold uppercase">
                        {p.attribution_method} · CONF: {p.confidence_level}
                      </span>
                      {p.is_uncertain && (
                        <span className="px-2 py-0.5 rounded-[5px] border border-[#fde68a] bg-[#fff4ce] text-[#854d0e] font-mono text-[10px] font-bold uppercase">
                          UNCERTAIN LEAD
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="font-mono text-[11px] text-[#696969]">TXNS: {p.related_txn_ids.join(', ')}</div>
                  {p.uncertainty_indicators?.length > 0 && (
                    <ul className="list-disc pl-5 text-xs text-[#4d4d4d] space-y-0.5 pt-1.5 border-t border-[#ebebeb]">
                      {p.uncertainty_indicators.map((u: string, i: number) => (
                        <li key={i}>{u}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}

          {subTab === 'timeline' && (
            <div className="brutal-card overflow-hidden">
              <div className="px-5 py-3.5 u21-dark-surface text-white font-mono text-xs font-bold uppercase">
                Chronological Movement Timeline
              </div>
              {!timeline?.events?.length ? (
                <div className="p-8 text-center font-mono text-xs text-[#898989]">NO TIMELINE EVENTS AVAILABLE.</div>
              ) : (
                <ul className="divide-y divide-[#ebebeb]">
                  {timeline.events.map((ev: any, idx: number) => (
                    <li key={idx} className="px-5 py-3.5 flex flex-wrap items-start justify-between gap-3 hover:bg-[#f5f5f5]/50 transition-colors">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded-[5px] border border-[#dedede] bg-[#f5f5f5] text-[#4d4d4d] font-mono text-[10px] font-bold uppercase">
                            {ev.category}
                          </span>
                          <span className="font-display text-sm font-bold text-[#070707]">{ev.title}</span>
                        </div>
                        <p className="text-xs font-mono text-[#696969]">{ev.description}</p>
                      </div>
                      <span className="font-mono text-[11px] text-[#898989] tabular-nums">{formatDateTime(ev.timestamp)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
