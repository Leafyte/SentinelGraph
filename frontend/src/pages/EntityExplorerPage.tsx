import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Search, UserRound, Network, Activity } from 'lucide-react';
import { apiClient, isOffline } from '../api/client';
import { EntityProfile } from '../types';
import { NetworkGraphView } from '../components/NetworkGraphView';
import { alertTypeLabel, formatDateTime } from '../labels';

const money = (amount: number, currency: string) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency || 'INR', maximumFractionDigits: 0 }).format(amount);

interface QuickEntity {
  customer_id: string;
  full_name: string;
  risk_tier: string;
  kyc_status: string;
  primary_account_id: string | null;
  account_ids: string[];
}

export const EntityExplorerPage: React.FC = () => {
  const { entityId } = useParams();
  const navigate = useNavigate();
  const [term, setTerm] = useState(entityId || '');
  const [entity, setEntity] = useState<EntityProfile | null>(null);
  const [quickEntities, setQuickEntities] = useState<QuickEntity[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);

  const loadEntity = useCallback(async (rawId: string) => {
    const id = rawId.trim();
    if (!id) return;
    setTerm(id);
    setLoading(true);
    setError('');
    setSearched(true);
    try {
      const data = await apiClient.getEntity(id);
      setEntity(data);
    } catch (err) {
      setEntity(null);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    apiClient
      .listEntities('', 8)
      .then((res) => setQuickEntities(res.items || []))
      .catch(() => setQuickEntities([]));
  }, []);

  useEffect(() => {
    if (!entityId) return;
    void loadEntity(entityId);
  }, [entityId, loadEntity]);

  const handleSubmitSearch = (value = term) => {
    const id = value.trim();
    if (!id) return;
    if (entityId) {
      if (id !== entityId) {
        navigate(`/entities/${encodeURIComponent(id)}`);
      } else {
        void loadEntity(id);
      }
    } else {
      void loadEntity(id);
    }
  };

  return (
    <div className="space-y-5">
      {entityId && (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => navigate('/search')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[#dedede] bg-white hover:border-[#009bbe] hover:text-[#007795] font-mono text-xs font-bold uppercase text-[#4d4d4d] transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Search
          </button>
          <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-1 rounded-[5px] bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff]">
            ENTITY EXPLORER
          </span>
        </div>
      )}

      <div className="space-y-2.5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSubmitSearch();
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#898989]" />
            <input
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="Search by Customer Name, Customer ID (CUST_0001), Account ID, or Txn ID…"
              className="w-full pl-10 pr-4 py-2.5 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs text-[#070707] focus:outline-none focus:ring-2 focus:ring-[#009bbe]/30 focus:border-[#009bbe]"
            />
          </div>
          <button
            type="submit"
            disabled={!term.trim() || loading}
            className="px-5 py-2.5 rounded-[6px] bg-[#009bbe] hover:bg-[#007795] text-white font-mono text-xs font-bold uppercase disabled:opacity-40 transition-colors"
          >
            {loading ? 'Searching…' : 'Explore Entity'}
          </button>
        </form>

        {quickEntities.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[10px] font-bold uppercase text-[#898989] mr-1">Quick pick:</span>
            {quickEntities.map((q) => {
              const targetId = q.primary_account_id || q.customer_id;
              return (
                <button
                  key={q.customer_id}
                  type="button"
                  onClick={() => handleSubmitSearch(targetId)}
                  className="px-2.5 py-1 rounded-[5px] border border-[#dedede] bg-white hover:border-[#009bbe] hover:bg-[#f0fbfe] text-[11px] font-mono text-[#333333] hover:text-[#005870] transition-colors"
                >
                  <span className="font-bold">{q.full_name}</span>{' '}
                  <span className="text-[#898989]">({q.customer_id})</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {isOffline() && (
        <div className="rounded-xl border border-[#ffccc4] bg-[#ffece8] p-4 text-[#ba2c2a] font-mono text-xs">
          OFFLINE SNAPSHOT: Entity Explorer requires a live backend connection.
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-[#ffccc4] bg-[#ffece8] p-4 text-[#ba2c2a] font-mono text-xs">
          <strong>LOOKUP FAILED:</strong> {error}
        </div>
      )}
      {searched && !loading && !entity && !error && (
        <div className="rounded-xl border border-dashed border-[#c7c7c7] bg-white p-8 text-center font-mono text-xs text-[#898989]">
          No entity data returned for this identifier.
        </div>
      )}

      {entity && (
        <div className="space-y-5">
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="brutal-card border-t-4 border-t-[#102e44] p-4">
              <div className="font-mono text-[10px] uppercase text-[#696969]">Customer</div>
              <div className="mt-1 font-bold text-[#070707]">{entity.customer?.full_name || 'Account only'}</div>
              <div className="font-mono text-[10px] text-[#898989]">{entity.customer?.customer_id || '—'}</div>
            </div>
            <div className="brutal-card border-t-4 border-t-[#009bbe] p-4">
              <div className="font-mono text-[10px] uppercase text-[#696969]">Accounts</div>
              <div className="mt-1 text-2xl font-bold font-mono text-[#070707]">{entity.accounts.length}</div>
            </div>
            <div className="brutal-card border-t-4 border-t-[#15be74] p-4">
              <div className="font-mono text-[10px] uppercase text-[#696969]">Transactions</div>
              <div className="mt-1 text-2xl font-bold font-mono text-[#070707]">
                {entity.transaction_count.toLocaleString('en-IN')}
              </div>
            </div>
            <div className="brutal-card border-t-4 border-t-[#e74a44] p-4">
              <div className="font-mono text-[10px] uppercase text-[#696969]">High-Risk Links</div>
              <div className="mt-1 text-2xl font-bold font-mono text-[#e74a44]">
                {entity.network.high_risk_connections_count ?? '—'}
              </div>
            </div>
          </section>

          {entity.customer && (
            <section className="brutal-card p-5">
              <h2 className="flex items-center gap-2 font-display text-sm font-bold uppercase text-[#070707] pb-2 border-b border-[#ebebeb]">
                <UserRound className="h-4 w-4 text-[#009bbe]" /> Customer Profile
              </h2>
              <div className="mt-3 grid grid-cols-2 md:grid-cols-6 gap-3 text-xs">
                <div><div className="font-mono text-[10px] text-[#898989] uppercase">Risk Tier</div><div className="font-bold mt-0.5">{entity.customer.risk_tier}</div></div>
                <div><div className="font-mono text-[10px] text-[#898989] uppercase">KYC</div><div className="font-bold mt-0.5">{entity.customer.kyc_status}</div></div>
                <div><div className="font-mono text-[10px] text-[#898989] uppercase">Occupation</div><div className="font-bold mt-0.5">{entity.customer.occupation}</div></div>
                <div><div className="font-mono text-[10px] text-[#898989] uppercase">Country</div><div className="font-bold mt-0.5">{entity.customer.country}</div></div>
                <div><div className="font-mono text-[10px] text-[#898989] uppercase">PEP</div><div className="font-bold mt-0.5">{entity.customer.is_pep ? 'Yes' : 'No'}</div></div>
                <div><div className="font-mono text-[10px] text-[#898989] uppercase">Sanctioned</div><div className="font-bold mt-0.5">{entity.customer.is_sanctioned ? 'Yes' : 'No'}</div></div>
              </div>
            </section>
          )}

          <section className="brutal-card p-5 space-y-3">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold uppercase text-[#070707]">
              <Network className="h-4 w-4 text-[#009bbe]" /> 2-Hop Transaction Network
            </h2>
            <NetworkGraphView graphData={entity.network} />
          </section>

          <div className="grid lg:grid-cols-2 gap-5">
            <section className="brutal-card overflow-hidden">
              <div className="px-5 py-3 u21-dark-surface text-white font-mono text-xs font-bold uppercase">
                Related Alerts ({entity.alerts.length})
              </div>
              <div className="divide-y divide-[#ebebeb] max-h-80 overflow-y-auto">
                {entity.alerts.length ? (
                  entity.alerts.map((a) => (
                    <Link key={a.alert_id} to={`/alerts?search=${encodeURIComponent(a.alert_id)}`} className="block p-4 hover:bg-[#f5f5f5] transition-colors">
                      <div className="flex justify-between gap-2 text-xs font-bold">
                        <span className="text-[#070707]">{alertTypeLabel(a.alert_type)} · <span className="font-mono text-[#009bbe]">{a.alert_id}</span></span>
                        <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#ffece8] text-[#ba2c2a]">{a.severity}</span>
                      </div>
                    </Link>
                  ))
                ) : (
                  <p className="p-4 text-xs text-[#898989] font-mono">No related alerts.</p>
                )}
              </div>
            </section>

            <section className="brutal-card overflow-hidden">
              <div className="px-5 py-3 u21-dark-surface text-white font-mono text-xs font-bold uppercase">
                Investigations ({entity.cases.length})
              </div>
              <div className="divide-y divide-[#ebebeb] max-h-80 overflow-y-auto">
                {entity.cases.length ? (
                  entity.cases.map((c) => (
                    <Link key={c.case_id} to={`/investigations/${c.case_id}`} className="p-4 flex items-center justify-between gap-2 hover:bg-[#f5f5f5] transition-colors">
                      <span>
                        <b className="font-mono text-xs text-[#009bbe]">{c.case_id}</b>
                        <span className="block text-[11px] text-[#696969]">{c.alert_id} · {c.risk_band} · {c.decision}</span>
                      </span>
                      <ArrowRight className="h-4 w-4 text-[#898989]" />
                    </Link>
                  ))
                ) : (
                  <p className="p-4 text-xs text-[#898989] font-mono">No related investigations.</p>
                )}
              </div>
            </section>
          </div>

          <section className="brutal-card overflow-hidden">
            <div className="px-5 py-3 u21-dark-surface text-white font-mono text-xs font-bold uppercase flex gap-2 items-center">
              <Activity className="h-4 w-4 text-[#46daff]" /> Recent Transactions ({entity.transactions.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="font-mono text-[10px] uppercase text-left border-b border-[#dedede] bg-[#f5f5f5] text-[#696969]">
                    <th className="p-3">Transaction</th>
                    <th className="p-3">Flow</th>
                    <th className="p-3">Amount</th>
                    <th className="p-3">Channel</th>
                    <th className="p-3">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ebebeb]">
                  {entity.transactions.map((t) => (
                    <tr key={t.txn_id} className="hover:bg-[#f5f5f5]">
                      <td className="p-3 font-mono font-bold text-[#070707]">{t.txn_id}</td>
                      <td className="p-3 font-mono text-[#333333]">
                        <button
                          type="button"
                          onClick={() => handleSubmitSearch(t.sender_account_id)}
                          className="hover:text-[#009bbe] hover:underline"
                        >
                          {t.sender_account_id}
                        </button>
                        <span className="mx-1 text-[#009bbe] font-bold">→</span>
                        <button
                          type="button"
                          onClick={() => handleSubmitSearch(t.receiver_account_id)}
                          className="hover:text-[#009bbe] hover:underline"
                        >
                          {t.receiver_account_id}
                        </button>
                      </td>
                      <td className="p-3 font-mono font-bold text-[#070707]">{money(t.amount, t.currency)}</td>
                      <td className="p-3 text-[#4d4d4d]">{t.channel} · {t.txn_type}</td>
                      <td className="p-3 font-mono text-[11px] text-[#696969] whitespace-nowrap">{t.timestamp ? formatDateTime(t.timestamp) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
