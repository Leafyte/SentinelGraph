import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, RefreshCw } from 'lucide-react';
import { apiClient } from '../api/client';

interface CrossCasePageProps {
  embedded?: boolean;
  initialAccountQuery?: string;
}

/** Module I: Cross-Case Account Intelligence (strictly scoped to authorized cases). */
export const CrossCasePage: React.FC<CrossCasePageProps> = ({
  embedded = false,
  initialAccountQuery = '',
}) => {
  const [query, setQuery] = useState(initialAccountQuery);
  const [minShared, setMinShared] = useState(1);
  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(
        await apiClient.getCrossCase({
          account_query: query.trim() || undefined,
          min_shared_cases: minShared,
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [query, minShared]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-5">
      {!embedded && (
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-[#dedede]">
          <div>
            <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-2.5 py-0.5 rounded-[5px] bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff] mb-1.5">
              MULTI-INVESTIGATION INTELLIGENCE
            </span>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#070707]">Cross-Case Intelligence</h1>
            <p className="font-mono text-xs text-[#696969] mt-0.5">
              Recurring intermediaries · Overlapping networks · Shared payment references
            </p>
          </div>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="px-3.5 py-2 bg-[#070707] text-white rounded-[6px] font-mono text-xs font-bold uppercase hover:bg-[#1b1b1b] transition-colors inline-flex items-center gap-1.5 self-start sm:self-auto"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      )}

      {error && (
        <div className="px-4 py-3 rounded-xl border border-[#ffccc4] bg-[#ffece8] text-[#920d13] font-mono text-xs">
          <strong>[ERROR]</strong> {error}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex-1 min-w-[240px] relative">
          <Search className="h-4 w-4 text-[#898989] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search account ID across authorized cases…"
            className="w-full pl-9 pr-3.5 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs text-[#070707] focus:border-[#009bbe] focus:outline-none"
          />
        </div>
        <select
          value={minShared}
          onChange={(e) => setMinShared(Number(e.target.value))}
          className="px-3.5 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs font-bold uppercase text-[#070707]"
        >
          <option value={1}>1+ authorized cases</option>
          <option value={2}>2+ shared cases only</option>
        </select>
      </div>

      {data && (
        <>
          <div className="px-4 py-2.5 rounded-xl border border-[#b1f8ff] bg-[#f0fbfe] text-[#005870] font-mono text-xs flex flex-wrap items-center justify-between gap-2">
            <span>{data.access_policy_note}</span>
            <span className="font-bold">
              SCANNED: {data.authorized_cases_scanned} · EXCLUDED: {data.restricted_cases_excluded}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section className="lg:col-span-7 brutal-card overflow-hidden">
              <div className="px-5 py-3.5 u21-dark-surface text-white font-mono text-xs font-bold uppercase">
                Accounts Across Authorized Cases ({data.recurring_accounts?.length || 0})
              </div>
              {!data.recurring_accounts?.length ? (
                <div className="p-8 text-center font-mono text-xs text-[#898989]">
                  NO MATCHING CROSS-CASE ACCOUNTS FOUND.
                </div>
              ) : (
                <ul className="divide-y divide-[#ebebeb]">
                  {data.recurring_accounts.map((item: any) => (
                    <li key={item.account_id} className="p-4 space-y-2 hover:bg-[#f5f5f5]/50 transition-colors">
                      <div className="flex items-center justify-between gap-2">
                        <Link
                          to={`/entities/${item.account_id}`}
                          className="font-mono text-sm font-bold text-[#007795] hover:underline"
                        >
                          {item.account_id}
                        </Link>
                        <span className="px-2.5 py-0.5 rounded-[5px] bg-[#e74a44] text-white font-mono text-[11px] font-bold">
                          {item.case_count} CASE(S)
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {item.cases.map((c: any) => (
                          <Link
                            key={c.case_id}
                            to={`/investigations/${c.case_id}`}
                            className="px-2.5 py-1 rounded-[5px] border border-[#dedede] bg-[#f5f5f5] text-[#070707] font-mono text-[10px] font-bold hover:border-[#009bbe] hover:bg-[#f0fbfe] hover:text-[#005870] transition-colors"
                          >
                            {c.case_id} ({c.risk_band})
                          </Link>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="lg:col-span-5 space-y-5">
              <div className="brutal-card p-5 space-y-3">
                <h2 className="font-display text-sm font-bold uppercase text-[#070707] border-b border-[#ebebeb] pb-2">
                  Overlapping Case Networks ({data.overlapping_networks?.length || 0})
                </h2>
                {!data.overlapping_networks?.length ? (
                  <p className="font-mono text-xs text-[#898989]">No overlapping authorized case pairs yet.</p>
                ) : (
                  data.overlapping_networks.map((ov: any, idx: number) => (
                    <div key={idx} className="p-3 rounded-xl border border-[#dedede] bg-[#f5f5f5]/50 font-mono text-xs space-y-1">
                      <div className="font-bold text-[#070707]">
                        {ov.case_a} ⇄ {ov.case_b}{' '}
                        <span className="text-[#007795]">({ov.shared_account_count} shared)</span>
                      </div>
                      <div className="text-[10px] text-[#696969]">{ov.shared_accounts.join(', ')}</div>
                    </div>
                  ))
                )}
              </div>

              <div className="brutal-card p-5 space-y-3">
                <h2 className="font-display text-sm font-bold uppercase text-[#070707] border-b border-[#ebebeb] pb-2">
                  Shared Payment References ({data.shared_payment_references?.length || 0})
                </h2>
                {!data.shared_payment_references?.length ? (
                  <p className="font-mono text-xs text-[#898989]">
                    No shared UTR/payment references observed across authorized accounts.
                  </p>
                ) : (
                  data.shared_payment_references.map((ref: any) => (
                    <div
                      key={ref.payment_reference}
                      className="p-3 rounded-xl border border-[#dedede] bg-[#f5f5f5]/50 font-mono text-xs space-y-1"
                    >
                      <div className="font-bold text-[#070707]">
                        {ref.payment_reference}{' '}
                        <span className="text-[#e74a44]">({ref.transaction_count} txns)</span>
                      </div>
                      <div className="text-[10px] text-[#696969]">{ref.txn_ids.join(', ')}</div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
};
