import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient, getAdminToken, setAdminToken, isOffline, subscribeOffline } from '../api/client';
import { getPlannerMode, setPlannerMode } from '../labels';

/** Administrative and demo controls, pure B&W rounded neo-brutalism. */
export const AdminPage: React.FC = () => {
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [planner, setPlanner] = useState(getPlannerMode());
  const [token, setToken] = useState(getAdminToken());
  const [confirmReset, setConfirmReset] = useState(false);
  const [offline, setOffline] = useState(isOffline());

  useEffect(() => subscribeOffline(setOffline), []);

  const run = async (key: string, action: () => Promise<unknown>, done: string) => {
    setBusy(key);
    setStatus(null);
    try {
      const result = await action();
      const detail = result && typeof result === 'object'
        ? ('message' in result && typeof result.message === 'string' ? result.message : Array.isArray(result) ? `${result.length} records returned.` : '')
        : '';
      setStatus({ kind: 'ok', text: detail || done });
      setConfirmReset(false);
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="pb-4 border-b border-[#dedede]">
        <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-2.5 py-0.5 rounded-[5px] bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff] mb-1.5">
          SUSHEVA BANK · ENVIRONMENT CONTROLS
        </span>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#070707]">Demo controls</h1>
        <p className="font-mono text-xs text-[#696969] mt-0.5">
          Dataset regeneration, queue re-ranking, and investigation planner selection
        </p>
      </div>

      {status && (
        <div
          className={`px-4 py-3 rounded-xl border font-mono text-xs ${
            status.kind === 'ok'
              ? 'border-[#15be74]/40 bg-[#15be74]/10 text-[#0d7a4a]'
              : 'border-[#ffccc4] bg-[#ffece8] text-[#920d13]'
          }`}
        >
          <strong>[{status.kind === 'ok' ? 'OK' : 'FAILED'}]</strong> {status.text}
        </div>
      )}

      <div className="brutal-card divide-y divide-[#ebebeb] overflow-hidden">
        {/* Admin token */}
        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-md">
            <h2 className="font-display text-sm font-bold uppercase text-[#070707]">Admin token</h2>
            <p className="text-xs text-[#696969] leading-relaxed">
              Required when <code className="font-mono font-bold text-[#070707]">ADMIN_TOKEN</code> is configured on the
              backend to protect dataset resets and evaluations. Stored in{' '}
              <code className="font-mono">sessionStorage</code> for this tab only.
            </p>
          </div>
          <input
            type="password"
            value={token}
            placeholder="X-Admin-Token"
            autoComplete="off"
            onChange={(e) => {
              setToken(e.target.value);
              setAdminToken(e.target.value);
            }}
            className="px-3.5 py-2 rounded-[6px] bg-white border border-[#dedede] font-mono text-xs text-[#070707] w-full sm:w-56 focus:outline-none focus:border-[#009bbe]"
          />
        </div>

        {/* Investigation planner mode */}
        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-md">
            <h2 className="font-display text-sm font-bold uppercase text-[#070707]">Investigation planner</h2>
            <p className="text-xs text-[#696969] leading-relaxed">
              Standard SOP checklist (deterministic, no LLM key needed) or adaptive planning when an LLM API key is
              configured. Saved in this browser.
            </p>
          </div>
          <select
            aria-label="Investigation planner mode"
            value={planner}
            onChange={(e) => {
              const m = e.target.value as 'static' | 'adaptive';
              setPlanner(m);
              setPlannerMode(m);
              setStatus({
                kind: 'ok',
                text: `Planner set to ${m === 'static' ? 'Standard checklist' : 'Adaptive (LLM)'}.`,
              });
            }}
            className="px-3.5 py-2 rounded-[6px] bg-white border border-[#dedede] font-mono text-xs font-bold uppercase text-[#070707] w-full sm:w-56 focus:outline-none focus:border-[#009bbe]"
          >
            <option value="static">Standard checklist</option>
            <option value="adaptive">Adaptive (LLM)</option>
          </select>
        </div>

        {/* Re-rank queue */}
        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-md">
            <h2 className="font-display text-sm font-bold uppercase text-[#070707]">Re-rank alert queue</h2>
            <p className="text-xs text-[#696969] leading-relaxed">
              Re-computes triage priority ranks across pending alerts based on severity and customer risk tier.
            </p>
          </div>
          <button
            type="button"
            disabled={busy !== null || offline}
            onClick={() => run('rank', () => apiClient.prioritizeAlerts(100), 'Alert queue re-ranked.')}
            className="px-4 py-2 bg-[#009bbe] text-white rounded-[6px] font-mono text-xs font-bold uppercase hover:bg-[#007795] transition-colors disabled:opacity-40 shrink-0"
          >
            {busy === 'rank' ? 'Ranking…' : 'Re-rank alerts'}
          </button>
        </div>

        {/* Evaluation shortcut */}
        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-md">
            <h2 className="font-display text-sm font-bold uppercase text-[#070707]">Held-out benchmark</h2>
            <p className="text-xs text-[#696969] leading-relaxed">
              Inspect or re-run the staged detection, filing decision, and fact-check corruption evaluation.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/evaluation')}
            className="px-4 py-2 bg-white text-[#070707] border border-[#dedede] rounded-[6px] font-mono text-xs font-bold uppercase hover:border-[#009bbe] hover:text-[#007795] transition-colors shrink-0"
          >
            Open evaluation
          </button>
        </div>

        {/* Destructive dataset reset with inline confirmation */}
        <div className="p-6 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 max-w-md">
              <h2 className="font-display text-sm font-bold uppercase text-[#070707]">Reset synthetic dataset</h2>
              <p className="text-xs text-[#696969] leading-relaxed">
                Generates a fresh synthetic INR ledger and runs monitoring.{' '}
                <strong className="text-[#ba2c2a]">
                  Permanently replaces all current alerts, cases, and audit logs.
                </strong>
              </p>
            </div>
            {!confirmReset && (
              <button
                type="button"
                disabled={busy !== null || offline}
                onClick={() => setConfirmReset(true)}
                className="px-4 py-2 bg-[#e74a44] text-white rounded-[6px] font-mono text-xs font-bold uppercase hover:bg-[#ba2c2a] transition-colors disabled:opacity-40 shrink-0"
              >
                Reset dataset…
              </button>
            )}
          </div>

          {confirmReset && (
            <div className="px-4 py-3.5 rounded-xl border border-[#ffccc4] bg-[#ffece8] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="font-mono text-xs font-bold text-[#920d13]">
                CONFIRM: REPLACE ALL ALERTS, CASES, AND AUDIT LOGS?
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => setConfirmReset(false)}
                  className="px-3.5 py-1.5 bg-white text-[#070707] border border-[#dedede] rounded-[6px] font-mono text-xs font-bold uppercase hover:border-[#070707]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy !== null || offline}
                  onClick={() =>
                    run(
                      'gen',
                      () => apiClient.generateSyntheticAlerts(200, 1500, 42),
                      'New synthetic dataset generated. Open Alerts to inspect.',
                    )
                  }
                  className="px-3.5 py-1.5 bg-[#e74a44] text-white rounded-[6px] font-mono text-xs font-bold uppercase hover:bg-[#ba2c2a] disabled:opacity-40"
                >
                  {busy === 'gen' ? 'Generating…' : 'Confirm reset'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
