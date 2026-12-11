import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiClient } from '../api/client';

interface NetworkIntelligencePageProps {
  embedded?: boolean;
  initialAccountId?: string;
}

/** Modules D & H: Circular Transaction Detection & Hidden Network Discovery. */
export const NetworkIntelligencePage: React.FC<NetworkIntelligencePageProps> = ({
  embedded = false,
  initialAccountId = '',
}) => {
  const [tab, setTab] = useState<'cycles' | 'hidden'>('cycles');
  const [accountFilter, setAccountFilter] = useState(initialAccountId);
  const [windowHours, setWindowHours] = useState(72);
  const [cyclesData, setCyclesData] = useState<any | null>(null);
  const [hiddenData, setHiddenData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cyc, hid] = await Promise.all([
        apiClient.getCircularFlows({
          account_id: accountFilter.trim() || undefined,
          window_hours: windowHours,
          limit: 25,
        }),
        apiClient.getHiddenNetworks(3, 12),
      ]);
      setCyclesData(cyc);
      setHiddenData(hid);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [accountFilter, windowHours]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  return (
    <div className="space-y-5">
      {!embedded && (
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-[#dedede]">
          <div>
            <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-2.5 py-0.5 rounded-[5px] bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff] mb-1.5">
              GRAPH INTELLIGENCE
            </span>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#070707]">Network Intelligence</h1>
            <p className="font-mono text-xs text-[#696969] mt-0.5">
              Time-ordered circular flows · Communities · Common intermediaries &amp; hubs
            </p>
          </div>
          <button
            type="button"
            onClick={loadAll}
            disabled={loading}
            className="px-3.5 py-2 bg-[#070707] text-white rounded-[6px] font-mono text-xs font-bold uppercase hover:bg-[#1b1b1b] transition-colors inline-flex items-center gap-1.5 self-start sm:self-auto"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Re-scan Network
          </button>
        </div>
      )}

      {error && (
        <div className="px-4 py-3 rounded-xl border border-[#ffccc4] bg-[#ffece8] text-[#920d13] font-mono text-xs">
          <strong>[ERROR]</strong> {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5 bg-[#ebebeb] p-1 rounded-[8px]">
          <button
            type="button"
            onClick={() => setTab('cycles')}
            className={`px-3.5 py-1.5 rounded-[6px] font-mono text-xs font-bold uppercase transition-colors ${
              tab === 'cycles'
                ? 'bg-white text-[#070707] shadow-sm'
                : 'text-[#696969] hover:text-[#070707]'
            }`}
          >
            Circular Flows ({cyclesData?.total_cycles_detected ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setTab('hidden')}
            className={`px-3.5 py-1.5 rounded-[6px] font-mono text-xs font-bold uppercase transition-colors ${
              tab === 'hidden'
                ? 'bg-white text-[#070707] shadow-sm'
                : 'text-[#696969] hover:text-[#070707]'
            }`}
          >
            Hidden Networks ({hiddenData?.common_intermediaries?.length ?? 0} bridges)
          </button>
        </div>

        {tab === 'cycles' && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              placeholder="Filter account ID (optional)"
              className="px-3 py-1.5 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs text-[#070707] focus:border-[#009bbe] focus:outline-none"
            />
            <select
              value={windowHours}
              onChange={(e) => setWindowHours(Number(e.target.value))}
              className="px-3 py-1.5 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs font-bold text-[#070707]"
            >
              <option value={24}>24h window</option>
              <option value={72}>72h window</option>
              <option value={168}>7d window</option>
            </select>
          </div>
        )}
      </div>

      {loading ? (
        <div className="p-10 text-center font-mono text-xs text-[#898989]">ANALYZING TRANSACTION NETWORK…</div>
      ) : tab === 'cycles' ? (
        <div className="space-y-4">
          <div className="px-4 py-2.5 rounded-xl border border-[#fde68a] bg-[#fff4ce] text-[#854d0e] font-mono text-xs">
            <strong>[ANALYTICAL NOTICE]</strong> {cyclesData?.analytical_notice}
          </div>

          {!cyclesData?.cycles?.length ? (
            <div className="brutal-card p-10 text-center font-mono text-xs text-[#898989]">
              NO TIME-ORDERED CIRCULAR TRANSFERS DETECTED WITHIN {windowHours}H.
            </div>
          ) : (
            cyclesData.cycles.map((c: any) => (
              <div key={c.cycle_id} className="brutal-card p-5 space-y-3 border-l-4 border-l-[#e74a44]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ebebeb] pb-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-[5px] bg-[#e74a44] text-white font-mono text-xs font-bold">
                      {c.cycle_id}
                    </span>
                    <span className="font-mono text-xs font-bold text-[#070707]">{c.accounts_involved.join(' → ')}</span>
                  </div>
                  <div className="flex flex-wrap gap-2 font-mono text-xs">
                    <span className="px-2.5 py-0.5 rounded-[5px] border border-[#dedede] bg-[#f5f5f5] text-[#070707] font-bold">
                      TURNOVER: ₹{c.total_transaction_amount}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-[5px] border border-[#b1f8ff] bg-[#f0fbfe] text-[#005870] font-bold">
                      DURATION: {c.duration_hours}h
                    </span>
                  </div>
                </div>
                <p className="text-xs text-[#4d4d4d] leading-relaxed">{c.explanation}</p>
                <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                  {c.transactions.map((t: any) => (
                    <span key={t.txn_id} className="px-2 py-0.5 rounded-[5px] border border-[#dedede] bg-[#f5f5f5] text-[#4d4d4d]">
                      {t.txn_id} (₹{t.amount})
                    </span>
                  ))}
                </div>
                <p className="font-mono text-[11px] text-[#898989]">{c.caution_note}</p>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Epistemic Legend */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {Object.entries(hiddenData?.classification_legend || {}).map(([k, v]) => (
              <div key={k} className="p-4 rounded-xl border border-[#dedede] bg-white">
                <span
                  className={`inline-block px-2 py-0.5 rounded-[5px] font-mono text-[10px] font-bold uppercase ${
                    k === 'DIRECTLY_OBSERVED'
                      ? 'bg-[#070707] text-white'
                      : 'bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff]'
                  }`}
                >
                  {k}
                </span>
                <p className="font-mono text-[11px] text-[#696969] mt-1.5">{String(v)}</p>
              </div>
            ))}
          </div>

          {/* Common Intermediaries */}
          <section className="brutal-card overflow-hidden">
            <div className="px-5 py-3.5 u21-dark-surface text-white font-mono text-xs font-bold uppercase">
              Common Intermediary Bridges ({hiddenData?.common_intermediaries?.length || 0})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-[#dedede] bg-[#f5f5f5] font-mono text-[11px] uppercase text-[#696969]">
                    <th className="py-2.5 px-4 font-bold">Account</th>
                    <th className="py-2.5 px-4 font-bold">Senders → Receivers</th>
                    <th className="py-2.5 px-4 font-bold text-right">In / Out (INR)</th>
                    <th className="py-2.5 px-4 font-bold text-right">Pass-Through</th>
                    <th className="py-2.5 px-4 font-bold">Classification</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ebebeb]">
                  {(hiddenData?.common_intermediaries || []).map((item: any) => (
                    <tr key={item.account_id} className="hover:bg-[#f5f5f5]/50 transition-colors">
                      <td className="py-2.5 px-4">
                        <div className="font-bold text-[#070707]">{item.label}</div>
                        <div className="font-mono text-[11px] text-[#898989]">{item.account_id}</div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[#4d4d4d]">
                        {item.distinct_senders} → {item.distinct_receivers}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-right tabular-nums text-[#070707]">
                        ₹{item.inbound_volume} / ₹{item.outbound_volume}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-right font-bold tabular-nums text-[#e74a44]">
                        {(item.pass_through_ratio * 100).toFixed(0)}%
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="px-2 py-0.5 rounded-[5px] border border-[#dedede] bg-[#f5f5f5] text-[#4d4d4d] font-mono text-[10px] font-bold uppercase">
                          {item.relationship_class}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Communities & Hubs */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="brutal-card p-5 space-y-3">
              <h2 className="font-display text-sm font-bold uppercase text-[#070707] border-b border-[#ebebeb] pb-2">
                Algorithmic Communities ({hiddenData?.communities?.length || 0})
              </h2>
              {(hiddenData?.communities || []).map((c: any) => (
                <div key={c.community_id} className="p-3.5 rounded-xl border border-[#dedede] bg-[#f5f5f5]/50 space-y-1">
                  <div className="flex items-center justify-between font-mono text-xs font-bold text-[#070707]">
                    <span className="text-[#007795]">{c.community_id}</span>
                    <span>
                      {c.member_count} ACCOUNTS · ₹{c.internal_volume}
                    </span>
                  </div>
                  <div className="font-mono text-[10px] text-[#696969]">{c.sample_members.join(', ')}</div>
                </div>
              ))}
            </section>

            <section className="brutal-card p-5 space-y-3">
              <h2 className="font-display text-sm font-bold uppercase text-[#070707] border-b border-[#ebebeb] pb-2">
                High-Connectivity Hubs
              </h2>
              {(hiddenData?.high_connectivity_hubs || []).slice(0, 8).map((h: any) => (
                <div
                  key={h.account_id}
                  className="px-3.5 py-2.5 rounded-xl border border-[#dedede] bg-white flex items-center justify-between text-xs font-mono hover:border-[#009bbe] transition-colors"
                >
                  <span className="font-bold text-[#070707] truncate">
                    {h.account_id} · {h.label}
                  </span>
                  <span className="shrink-0 text-[#696969] text-[11px]">
                    IN:{h.in_degree} / OUT:{h.out_degree} · BTW:{h.betweenness_centrality}
                  </span>
                </div>
              ))}
            </section>
          </div>
        </div>
      )}
    </div>
  );
};
