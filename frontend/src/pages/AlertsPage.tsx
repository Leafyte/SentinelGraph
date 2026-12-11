import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Search, RefreshCw, Play } from 'lucide-react';
import {
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  ZAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import { apiClient, isOffline, subscribeOffline } from '../api/client';
import { Alert } from '../types';
import { RiskBadge } from '../components/RiskBadge';
import { ALERT_TYPE_LABEL, alertTypeLabel, getPlannerMode } from '../labels';
import { InvestigationCaseSummary } from '../types';

const STATUS_STYLE: Record<string, string> = {
  PENDING: 'border-[#ffe071] bg-[#fff4ce] text-[#854d0e]',
  TRIAGED: 'border-[#b1f8ff] bg-[#f0fbfe] text-[#005870]',
  INVESTIGATING: 'border-[#009bbe] bg-[#009bbe] text-white font-bold',
  ESCALATED: 'border-[#e74a44] bg-[#e74a44] text-white font-bold',
  CLOSED: 'border-[#15be74]/40 bg-[#15be74]/10 text-[#0d7a4a]',
};

/** Raw alerts from monitoring, styled in pure B&W rounded neo-brutalism. */
export const AlertsPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [investigatingId, setInvestigatingId] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [search, setSearch] = useState(() => searchParams.get('search') || '');
  const [statusFilter, setStatusFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [cases, setCases] = useState<InvestigationCaseSummary[]>([]);
  const [offline, setOffline] = useState(isOffline());

  useEffect(() => subscribeOffline(setOffline), []);

  const fetchAlerts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [alertRows, caseRows] = await Promise.all([apiClient.getAlerts({
          severity: severityFilter || undefined,
          alert_type: typeFilter || undefined,
          status: statusFilter || undefined,
          limit: 100,
        }), apiClient.getInvestigations({ limit: 200 })]);
      setAlerts(alertRows);
      setCases(caseRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [severityFilter, typeFilter, statusFilter]);

  useEffect(() => {
    fetchAlerts();
  }, [fetchAlerts]);

  const investigate = async (alertId: string) => {
    setInvestigatingId(alertId);
    setActionError(null);
    try {
      const res = await apiClient.startInvestigation(alertId, getPlannerMode());
      navigate(`/investigations/${res.case_id}`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
      setInvestigatingId(null);
    }
  };

  const q = search.trim().toLowerCase();
  const shown = alerts.filter(
    (a) =>
      !q ||
      [a.alert_id, a.entity_id, a.trigger_reason, alertTypeLabel(a.alert_type)].some((v) =>
        v.toLowerCase().includes(q),
      ),
  ).filter((a) => (!fromDate || a.created_at.slice(0, 10) >= fromDate) && (!toDate || a.created_at.slice(0, 10) <= toDate));

  const caseForAlert = (alertId: string) => cases.find((c) => c.alert_id === alertId);

  const SEVERITY_DOT_COLOR: Record<string, string> = {
    CRITICAL: '#e74a44',
    HIGH: '#ff6158',
    MEDIUM: '#f59e0b',
    LOW: '#15be74',
  };

  const scatterData = useMemo(
    () =>
      shown.slice(0, 80).map((a, i) => ({
        x: a.priority_rank || i + 1,
        y: Math.round(Number(a.raw_score || 0) * (Number(a.raw_score || 0) <= 1 ? 100 : 1)),
        z: a.severity === 'CRITICAL' ? 140 : a.severity === 'HIGH' ? 110 : 80,
        alert_id: a.alert_id,
        entity_id: a.entity_id,
        severity: a.severity,
        pattern: alertTypeLabel(a.alert_type),
      })),
    [shown],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#dedede]">
        <div className="flex items-center gap-2.5">
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#070707]">Alerts</h1>
          <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-[5px] bg-[#ffece8] text-[#ba2c2a] border border-[#ffccc4] tabular-nums">
            {shown.length} SHOWN
          </span>
        </div>
        <button
          type="button"
          onClick={fetchAlerts}
          disabled={loading}
          className="px-3.5 py-1.5 rounded-[6px] bg-white border border-[#dedede] text-[#333333] hover:border-[#009bbe] hover:text-[#070707] font-mono text-xs font-bold uppercase inline-flex items-center gap-1.5 transition-colors"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {(error || actionError) && (
        <div className="px-4 py-2.5 rounded-lg border border-[#ffccc4] bg-[#ffece8] text-[#ba2c2a] font-mono text-xs flex items-center justify-between gap-3">
          <span>
            <strong>[{actionError ? 'INVESTIGATION FAILED' : 'LOAD ERROR'}]</strong> {actionError || error}
          </span>
          {error && (
            <button
              type="button"
              onClick={fetchAlerts}
              className="px-3 py-0.5 rounded bg-[#e74a44] text-white font-bold uppercase"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Interactive Alert Risk Scatter Plot */}
      {!loading && scatterData.length > 0 && (
        <section className="brutal-card p-5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ebebeb] pb-2">
            <h2 className="font-display text-sm font-bold uppercase text-[#070707]">
              Alert Risk Landscape ({scatterData.length} plotted)
            </h2>
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] font-bold">
              <span className="px-2 py-0.5 rounded bg-[#e74a44] text-white">CRITICAL</span>
              <span className="px-2 py-0.5 rounded bg-[#ff6158] text-white">HIGH</span>
              <span className="px-2 py-0.5 rounded bg-[#f59e0b] text-white">MEDIUM</span>
              <span className="px-2 py-0.5 rounded bg-[#15be74] text-white">LOW</span>
              <span className="text-[#898989]">CLICK DOT TO FILTER</span>
            </div>
          </div>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
                <XAxis
                  type="number"
                  dataKey="x"
                  name="Rank"
                  stroke="#696969"
                  fontSize={10}
                  tickLine={false}
                  label={{ value: 'Priority Rank', position: 'insideBottomRight', offset: -4, fontSize: 10, fill: '#696969' }}
                />
                <YAxis
                  type="number"
                  dataKey="y"
                  name="Score"
                  stroke="#696969"
                  fontSize={10}
                  tickLine={false}
                  domain={[0, 100]}
                />
                <ZAxis type="number" dataKey="z" range={[55, 160]} />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3', stroke: '#898989' }}
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    border: '1px solid #dedede',
                    borderRadius: '10px',
                    boxShadow: 'rgba(0,0,0,0.08) 0px 2px 10px',
                    fontSize: '11px',
                    color: '#070707',
                  }}
                  formatter={(_v: any, _n: any, props: any) => {
                    const p = props?.payload;
                    return [`Score ${p?.y} · ${p?.severity} · ${p?.pattern}`, `${p?.alert_id} (${p?.entity_id})`];
                  }}
                />
                <Scatter
                  data={scatterData}
                  onClick={(point: any) => {
                    if (point?.alert_id) setSearch(point.alert_id);
                  }}
                  className="cursor-pointer"
                >
                  {scatterData.map((d) => (
                    <Cell
                      key={d.alert_id}
                      fill={SEVERITY_DOT_COLOR[d.severity] || '#009bbe'}
                      stroke="#ffffff"
                      strokeWidth={1.5}
                    />
                  ))}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-[220px] relative">
          <Search className="h-3.5 w-3.5 text-[#898989] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Filter by account ID, alert ID, pattern…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 rounded-[6px] bg-white border border-[#dedede] font-mono text-xs text-[#070707] focus:outline-none focus:ring-2 focus:ring-[#009bbe]/30 focus:border-[#009bbe]"
          />
        </div>
        <select
          aria-label="Filter by severity"
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value)}
          className="px-3 py-2 rounded-[6px] bg-white border border-[#dedede] font-mono text-xs font-bold uppercase text-[#333333]"
        >
          <option value="">All severities</option>
          <option value="CRITICAL">Critical</option>
          <option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
        </select>
        <select
          aria-label="Filter by alert status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-[6px] bg-white border border-[#dedede] font-mono text-xs font-bold uppercase text-[#333333]"
        >
          <option value="">All statuses</option>
          <option value="PENDING">Pending</option>
          <option value="TRIAGED">Triaged</option>
          <option value="INVESTIGATING">Investigating</option>
          <option value="ESCALATED">Escalated</option>
          <option value="CLOSED">Closed</option>
        </select>
        <label className="flex items-center gap-1.5 rounded-[6px] border border-[#dedede] bg-white px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-[#696969]">
          From
          <input aria-label="Alerts from date" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="bg-transparent text-xs text-[#070707]" />
        </label>
        <label className="flex items-center gap-1.5 rounded-[6px] border border-[#dedede] bg-white px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-[#696969]">
          To
          <input aria-label="Alerts to date" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="bg-transparent text-xs text-[#070707]" />
        </label>
        <select
          aria-label="Filter by detection pattern"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3 py-2 rounded-[6px] bg-white border border-[#dedede] font-mono text-xs font-bold uppercase text-[#333333]"
        >
          <option value="">All patterns</option>
          {Object.entries(ALERT_TYPE_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="brutal-card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center font-mono text-xs text-[#898989]">LOADING ALERTS…</div>
        ) : shown.length === 0 ? (
          <div className="p-10 text-center font-mono text-xs text-[#898989]">NO ALERTS MATCH THE CURRENT FILTERS.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="u21-dark-surface text-white font-mono uppercase tracking-wider text-[10px]">
                  <th className="py-3 px-5 font-bold">Pattern</th>
                  <th className="py-3 px-4 font-bold">Trigger summary</th>
                  <th className="py-3 px-4 font-bold">Entity</th>
                  <th className="py-3 px-4 font-bold">Severity</th>
                  <th className="py-3 px-4 font-bold">Status</th>
                  <th className="py-3 px-4 font-bold">Related case</th>
                  <th className="py-3 px-5 text-right font-bold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ebebeb]">
                {shown.map((a) => {
                  const relatedCase = caseForAlert(a.alert_id);
                  return (
                    <tr key={a.id} className="bg-white hover:bg-[#f5f5f5] transition-colors">
                      <td className="py-3 px-5 whitespace-nowrap">
                        <div className="font-display font-bold text-[#070707]">{alertTypeLabel(a.alert_type)}</div>
                        <div className="font-mono text-[10px] text-[#898989]">{a.alert_id}</div>
                      </td>
                      <td className="py-3 px-4 max-w-md leading-snug text-[#4d4d4d]" title={a.trigger_reason}>
                        <span className="line-clamp-2">{a.trigger_reason}</span>
                      </td>
                      <td className="py-3 px-4 font-mono font-bold whitespace-nowrap">
                        {a.entity_type === 'ACCOUNT' || a.entity_type === 'CUSTOMER' ? (
                          <Link to={`/entities/${encodeURIComponent(a.entity_id)}`} className="text-[#009bbe] hover:underline">
                            {a.entity_id}
                          </Link>
                        ) : (
                          a.entity_id
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <RiskBadge band={a.severity} score={a.raw_score} size="sm" />
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-[5px] border text-[10px] font-mono uppercase ${
                            STATUS_STYLE[a.status] || 'border-[#dedede] bg-[#f5f5f5] text-[#4d4d4d]'
                          }`}
                        >
                          {a.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {relatedCase ? (
                          <button
                            type="button"
                            onClick={() => navigate(`/investigations/${relatedCase.case_id}`)}
                            className="font-mono font-bold text-[#009bbe] hover:underline"
                          >
                            {relatedCase.case_id}
                          </button>
                        ) : (
                          <span className="font-mono text-[10px] text-[#898989]">—</span>
                        )}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        {relatedCase ? (
                          <button
                            type="button"
                            onClick={() => navigate(`/investigations/${relatedCase.case_id}`)}
                            className="px-3 py-1.5 rounded-[6px] bg-white border border-[#dedede] text-[#070707] font-mono text-[11px] font-bold uppercase hover:border-[#009bbe] hover:text-[#009bbe] transition-colors"
                          >
                            Open case
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => investigate(a.alert_id)}
                            disabled={investigatingId !== null || offline}
                            title={offline ? 'Unavailable in offline snapshot mode' : 'Run investigation'}
                            className="px-3 py-1.5 rounded-[6px] bg-[#e74a44] text-white font-mono text-[11px] font-bold uppercase hover:bg-[#ba2c2a] disabled:opacity-40 inline-flex items-center gap-1.5 transition-colors"
                          >
                            <Play className="h-3 w-3 fill-current" />
                            {investigatingId === a.alert_id ? 'Running…' : 'Investigate'}
                          </button>
                        )}
                      </td>
                    </tr>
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
