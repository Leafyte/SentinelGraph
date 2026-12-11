import React, { useCallback, useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { apiClient, isOffline, subscribeOffline } from '../api/client';
import { EvaluationMetric } from '../types';
import { RiskAnomalyPage } from './RiskAnomalyPage';
import { alertTypeLabel } from '../labels';

const pct = (x?: number) => (x === undefined || x === null ? '—' : `${(x * 100).toFixed(1)}%`);
const humanize = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

const StatCell: React.FC<{
  title: string;
  value: string;
  hint?: string;
  inverted?: boolean;
}> = ({ title, value, hint, inverted = false }) => (
  <div
    className={`p-5 rounded-3xl border-2 border-[#1f5757] shadow-brutal-sm ${
      inverted ? 'bg-[#1f5757] text-[#5cfbb0]' : 'bg-[#c2f6ff]/45 text-[#1f5757]'
    }`}
  >
    <div className="font-mono text-[10px] font-bold uppercase tracking-wider">{title}</div>
    <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums">{value}</div>
    {hint && <div className="text-[11px] mt-1 leading-snug opacity-85">{hint}</div>}
  </div>
);

export const EvaluationPage: React.FC = () => {
  const [section, setSection] = useState<'benchmark' | 'risk_ml'>('benchmark');
  const [ev, setEv] = useState<EvaluationMetric | null>(null);
  const [history, setHistory] = useState<EvaluationMetric[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [runningAblation, setRunningAblation] = useState(false);
  const [ablation, setAblation] = useState<any | null>(null);
  const [offline, setOffline] = useState(isOffline());

  useEffect(() => subscribeOffline(setOffline), []);

  const loadLatest = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [latest, runs] = await Promise.all([apiClient.getLatestEvaluation(), apiClient.getEvaluationHistory()]);
      setEv(latest);
      setHistory(runs);
      if (latest?.metrics_json?.ablation) {
        setAblation(latest.metrics_json.ablation);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLatest();
  }, [loadLatest]);

  const run = async () => {
    setRunning(true);
    setError(null);
    try {
      const result = await apiClient.triggerEvaluation('TEST', 42, 120);
      setEv(result);
      setHistory(await apiClient.getEvaluationHistory());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const runAblation = async () => {
    setRunningAblation(true);
    setError(null);
    try {
      const res = await apiClient.triggerAblation('TEST', 42, 60);
      setAblation(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunningAblation(false);
    }
  };

  const m = ev?.metrics_json;
  const activeAblation = ablation || m?.ablation;

  return (
    <div className="space-y-7">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b-2 border-dashed border-black">
        <div>
          <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-3 py-0.5 rounded-full border-2 border-black bg-white mb-1.5">
            SUSHEVA BANK · MODEL VALIDATION
          </span>
          <h1 className="font-display text-2xl font-bold uppercase tracking-tight">Evaluation</h1>
          <p className="font-mono text-xs mt-1 max-w-2xl">
            MEASURED END-TO-END ON HELD-OUT ALERTS ACROSS DETECTION, FILING, AND CORRUPTION TESTS
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={runAblation}
            disabled={runningAblation || offline}
            title={offline ? 'Unavailable in offline snapshot mode' : 'Run 4-stage ablation on held-out alerts'}
            className="px-4 py-2.5 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white disabled:opacity-40 inline-flex items-center gap-1.5"
          >
            <Play className="h-3.5 w-3.5" />
            {runningAblation ? 'Running 4-stage ablation…' : 'Run 4-stage ablation (60)'}
          </button>
          <button
            type="button"
            onClick={run}
            disabled={running || offline}
            title={offline ? 'Unavailable in offline snapshot mode' : 'Run held-out evaluation'}
            className="px-5 py-2.5 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black disabled:opacity-40 inline-flex items-center gap-1.5"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            {running ? 'Running on 120 alerts…' : 'Run evaluation (120)'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={section === 'benchmark'}
          onClick={() => setSection('benchmark')}
          className={`px-5 py-2 rounded-full border-2 border-black font-mono text-xs font-bold uppercase transition-colors ${
            section === 'benchmark'
              ? 'bg-black text-white shadow-brutal-sm'
              : 'bg-white text-black hover:bg-black hover:text-white'
          }`}
        >
          Held-Out Benchmark &amp; Ablation
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'risk_ml'}
          onClick={() => setSection('risk_ml')}
          className={`px-5 py-2 rounded-full border-2 border-black font-mono text-xs font-bold uppercase transition-colors ${
            section === 'risk_ml'
              ? 'bg-black text-white shadow-brutal-sm'
              : 'bg-white text-black hover:bg-black hover:text-white'
          }`}
        >
          Risk &amp; ML Models
        </button>
      </div>

      {section === 'risk_ml' ? (
        <RiskAnomalyPage />
      ) : (
        <>

      {error && (
        <div className="px-5 py-3 rounded-full border-2 border-black bg-black text-white font-mono text-xs flex items-center justify-between gap-3">
          <span>[EVALUATION ERROR] {error}</span>
          <button
            type="button"
            onClick={loadLatest}
            className="px-3.5 py-1 rounded-full border border-white bg-white text-black font-bold uppercase"
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="p-12 text-center font-mono text-xs">LOADING EVALUATION RESULTS…</div>
      ) : !m ? (
        <div className="p-12 text-center font-mono text-xs border-2 border-dashed border-black rounded-3xl bg-white">
          NO STAGED EVALUATION RECORDED YET. RUN AN EVALUATION TO GENERATE METRICS.
        </div>
      ) : (
        <>
          <section className="brutal-card p-5 space-y-3">
            <div><h2 className="font-display font-bold uppercase">Reading these results</h2><p className="text-xs mt-1">Precision answers “of the cases flagged, how many were correct?” Recall answers “of the suspicious cases, how many were caught?” A false positive is a benign case flagged; a false negative is a suspicious case missed. Results describe the selected held-out dataset, not live performance guarantees.</p></div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 font-mono text-xs"><div className="rounded-xl border-2 border-black p-3"><b>True positives</b><div>{m?.filing.confusion.true_positives}</div></div><div className="rounded-xl border-2 border-black p-3"><b>False positives</b><div>{m?.filing.confusion.false_positives}</div></div><div className="rounded-xl border-2 border-black p-3"><b>False negatives</b><div>{m?.filing.confusion.false_negatives}</div></div><div className="rounded-xl border-2 border-black p-3"><b>True negatives</b><div>{m?.filing.confusion.true_negatives}</div></div></div>
          </section>

          {/* 4-Stage Ablation Grouped Bar Chart + Comparison Table */}
          {activeAblation && activeAblation.stages?.length > 0 && (
            <section className="brutal-card overflow-hidden">
              <div className="px-5 py-3.5 bg-[#1f5757] text-white flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-sm font-bold uppercase">
                    4-Stage Ablation on Identical Held-Out Alerts
                  </h2>
                  <p className="font-mono text-[10px] text-[#c2f6ff]">
                    {activeAblation.dataset} · {activeAblation.split} · {activeAblation.cases_per_stage} alerts/stage ·
                    LLM={activeAblation.llm_provider} ({activeAblation.runtime_seconds}s)
                  </p>
                </div>
              </div>

              {/* Grouped Bar Chart */}
              <div className="p-5 border-b-2 border-[#1f5757] bg-[#f8faff]">
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={activeAblation.stages.map((s: any, idx: number) => ({
                        stage: `S${idx + 1}: ${s.mode === 'rules_only' ? 'Rules' : s.mode === 'ml_no_llm' ? 'ML Only' : s.mode === 'full_ai_no_gate' ? 'Full AI' : 'AI + Gate'}`,
                        detF1: Math.round(Number(s.detection_f1 || 0) * 1000) / 10,
                        filingF1: Math.round(Number(s.filing_f1 || 0) * 1000) / 10,
                        caughtPct: Math.round(Number(s.hallucination_catch_rate || 0) * 1000) / 10,
                      }))}
                      margin={{ top: 8, right: 20, left: 0, bottom: 5 }}
                    >
                      <XAxis dataKey="stage" stroke="#1f5757" fontSize={11} tickLine={false} />
                      <YAxis stroke="#1f5757" fontSize={10} domain={[0, 100]} unit="%" tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#FFFFFF',
                          border: '2px solid #1f5757',
                          borderRadius: '14px',
                          boxShadow: '3px 3px 0px #1f5757',
                          fontSize: '11px',
                          color: '#1f5757',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px', fontFamily: 'Comic Relief, monospace' }} />
                      <Bar dataKey="detF1" name="Detection F1 (%)" fill="#c2cdff" stroke="#1f5757" strokeWidth={1.5} radius={[6, 6, 0, 0]} />
                      <Bar dataKey="filingF1" name="Filing F1 (%)" fill="#5cfbb0" stroke="#1f5757" strokeWidth={1.5} radius={[6, 6, 0, 0]} />
                      <Bar dataKey="caughtPct" name="Hallucinations Caught (%)" fill="#1f5757" stroke="#1f5757" strokeWidth={1.5} radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b-2 border-black font-mono text-[10px] uppercase">
                      <th className="p-3">Configuration</th>
                      <th className="p-3 text-right">Detection P / R / F1</th>
                      <th className="p-3 text-right">Filing P / R / F1</th>
                      <th className="p-3 text-right">Closed w/ memo</th>
                      <th className="p-3 text-right">Hallucinations caught</th>
                      <th className="p-3 text-right">Avg time</th>
                      <th className="p-3 text-right">LLM cost / case</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y-2 divide-black font-mono">
                    {activeAblation.stages.map((s: any) => (
                      <tr key={s.mode}>
                        <td className="p-3 font-sans font-bold">{s.label}</td>
                        <td className="p-3 text-right tabular-nums">
                          {pct(s.detection_precision)} / {pct(s.detection_recall)} / {s.detection_f1.toFixed(3)}
                        </td>
                        <td className="p-3 text-right tabular-nums">
                          {pct(s.filing_precision)} / {pct(s.filing_recall)} / {s.filing_f1.toFixed(3)}
                        </td>
                        <td className="p-3 text-right tabular-nums">{pct(s.closed_with_written_reason_rate)}</td>
                        <td className="p-3 text-right tabular-nums">
                          {s.hallucinations_caught}/{s.corrupted_claims_tested} ({pct(s.hallucination_catch_rate)})
                        </td>
                        <td className="p-3 text-right tabular-nums">{s.avg_investigation_seconds.toFixed(3)}s</td>
                        <td className="p-3 text-right tabular-nums">${s.avg_llm_cost_usd.toFixed(4)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {history.length > 0 && <section className="brutal-card overflow-hidden"><div className="px-5 py-3 bg-black text-white"><h2 className="font-display font-bold uppercase">Evaluation history</h2><p className="font-mono text-[10px]">Compare held-out runs; changing dataset or split can change the results.</p></div><div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr className="text-left font-mono uppercase border-b-2 border-black"><th className="p-3">Run</th><th className="p-3">Dataset · split</th><th className="p-3 text-right">Precision</th><th className="p-3 text-right">Recall</th><th className="p-3 text-right">F1</th><th className="p-3 text-right">FP / FN</th></tr></thead><tbody className="divide-y-2 divide-black">{history.map((run) => <tr key={run.run_id}><td className="p-3"><span className="font-mono font-bold">{run.run_id}</span><span className="block text-[10px]">{new Date(run.timestamp).toLocaleString()}</span></td><td className="p-3">{run.metrics_json?.dataset || run.dataset_name || 'Unknown'} · {run.metrics_json?.split || run.split_type}</td><td className="p-3 text-right font-mono">{pct(run.metrics_json?.filing.precision ?? run.precision_score)}</td><td className="p-3 text-right font-mono">{pct(run.metrics_json?.filing.recall ?? run.recall_score)}</td><td className="p-3 text-right font-mono">{(run.metrics_json?.filing.f1 ?? run.f1_score).toFixed(3)}</td><td className="p-3 text-right font-mono">{run.metrics_json?.filing.confusion.false_positives ?? run.false_positives} / {run.metrics_json?.filing.confusion.false_negatives ?? run.false_negatives}</td></tr>)}</tbody></table></div></section>}
          <div className="p-5 brutal-card font-mono text-xs space-y-1.5">
            <div>
              <strong>DATASET:</strong> {m.dataset} / <strong>SPLIT:</strong> HELD-OUT {m.split} /{' '}
              <span>
                {ev?.run_id} ({m.runtime_seconds}s)
              </span>
            </div>
            <div>
              <strong>GROUND TRUTH:</strong> {m.ground_truth}
            </div>
            <div>
              Includes legitimate look-alikes (kirana shops, payroll, rent splits, cash businesses) as hard negatives.
              External IBM AML evaluation: <code>python run_eval.py --ibm …</code>.
            </div>
          </div>

          {/* Stage 1: Detection */}
          <section className="space-y-3.5">
            <div className="flex items-center gap-2.5">
              <span className="h-7 w-7 rounded-full bg-black text-white font-mono text-xs font-bold flex items-center justify-center shrink-0">
                1
              </span>
              <div>
                <h2 className="font-display text-base font-bold uppercase leading-none">Detection</h2>
                <p className="font-mono text-[11px] mt-0.5">
                  Precision and coverage of monitoring rules plus Isolation Forest before investigation.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <StatCell title="Alerts evaluated" value={String(m.detection.alerts_evaluated)} />
              <StatCell
                title="Alert precision"
                value={pct(m.detection.alert_precision)}
                hint="Share of alerts whose subject is controlled by the criminal network"
              />
              <StatCell
                title="Criminal accounts alerted"
                value={pct(m.detection.controlled_account_coverage)}
                hint={`of ${m.detection.controlled_accounts} controlled accounts`}
                inverted
              />
            </div>
            <div className="overflow-x-auto brutal-card">
              <table className="w-full text-xs">
                <thead className="bg-black text-white font-mono uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="text-left py-3 px-5 font-bold">Pattern</th>
                    <th className="text-right py-3 px-4 font-bold">Alerts</th>
                    <th className="text-right py-3 px-4 font-bold">Truly suspicious</th>
                    <th className="text-right py-3 px-5 font-bold">Precision</th>
                  </tr>
                </thead>
                <tbody className="divide-y-2 divide-black">
                  {Object.entries(m.detection.by_alert_type).map(([k, v]) => (
                    <tr key={k} className="bg-white">
                      <td className="py-3 px-5 font-bold">{alertTypeLabel(k)}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{v.alerts}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{v.true_suspicious}</td>
                      <td className="py-3 px-5 text-right font-mono font-bold tabular-nums">{pct(v.precision)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Stage 2: Filing Decision */}
          <section className="space-y-3.5">
            <div className="flex items-center gap-2.5">
              <span className="h-7 w-7 rounded-full bg-black text-white font-mono text-xs font-bold flex items-center justify-center shrink-0">
                2
              </span>
              <div>
                <h2 className="font-display text-base font-bold uppercase leading-none">Filing decision</h2>
                <p className="font-mono text-[11px] mt-0.5">
                  Accuracy of filing an STR vs. closing with a written memo after full investigation.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
              <StatCell title="Precision" value={pct(m.filing.precision)} inverted hint="Filed STRs truly suspicious" />
              <StatCell title="Recall" value={pct(m.filing.recall)} inverted hint="Suspicious alerts filed" />
              <StatCell title="F1 score" value={m.filing.f1.toFixed(3)} />
              <StatCell
                title="Closed with memo"
                value={pct(m.filing.alert_reduction_rate)}
                hint="Alerts resolved without defensive filing"
              />
              <StatCell
                title="Look-alikes wrongly filed"
                value={pct(m.filing.hard_negative_false_file_rate)}
                hint={`of ${m.filing.hard_negative_cases} legitimate look-alike accounts`}
              />
              <StatCell
                title="Score-only ROC-AUC"
                value={m.filing.risk_score_roc_auc.toFixed(3)}
                hint="Weighted score is for tiering; evidence rules decide filing"
              />
              <StatCell title="Cases investigated" value={String(m.filing.cases_investigated)} />
              <StatCell title="Avg time per case" value={`${m.filing.avg_seconds_per_case.toFixed(2)}s`} />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 brutal-card p-5">
                <div className="font-mono text-xs font-bold uppercase tracking-wider mb-3.5 border-b-2 border-dashed border-black pb-2">
                  Filing confusion matrix
                </div>
                <div className="grid grid-cols-3 gap-2.5 text-xs text-center items-center font-mono">
                  <div />
                  <div className="font-bold uppercase">Filed STR</div>
                  <div className="font-bold uppercase">Closed</div>
                  <div className="text-left font-bold uppercase">Suspicious</div>
                  <div className="p-3.5 rounded-2xl border-2 border-black bg-black text-white font-bold tabular-nums">
                    {m.filing.confusion.true_positives}
                  </div>
                  <div className="p-3.5 rounded-2xl border-2 border-dashed border-black bg-white font-bold tabular-nums">
                    {m.filing.confusion.false_negatives}
                  </div>
                  <div className="text-left font-bold uppercase">Benign</div>
                  <div className="p-3.5 rounded-2xl border-2 border-dashed border-black bw-hatch font-bold tabular-nums">
                    <span className="bg-white px-2.5 py-0.5 rounded-full border border-black">
                      {m.filing.confusion.false_positives}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-2xl border-2 border-black bg-white font-bold tabular-nums">
                    {m.filing.confusion.true_negatives}
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7 overflow-x-auto brutal-card">
                <table className="w-full text-xs">
                  <thead className="bg-black text-white font-mono uppercase tracking-wider text-[11px]">
                    <tr>
                      <th className="text-left py-3 px-5 font-bold">Pattern</th>
                      <th className="text-right py-3 px-3 font-bold">Cases</th>
                      <th className="text-right py-3 px-3 font-bold">Filed</th>
                      <th className="text-right py-3 px-3 font-bold">Suspicious</th>
                      <th className="text-right py-3 px-5 font-bold">Correct</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y-2 divide-black">
                    {Object.entries(m.filing.by_alert_type).map(([k, v]) => (
                      <tr key={k} className="bg-white">
                        <td className="py-3 px-5 font-bold">{alertTypeLabel(k)}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">{v.cases}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">{v.filed}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">{v.true_suspicious}</td>
                        <td className="py-3 px-5 text-right font-mono font-bold tabular-nums">
                          {pct(v.correct / Math.max(1, v.cases))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* Stage 3: Fact Checking */}
          <section className="space-y-3.5">
            <div className="flex items-center gap-2.5">
              <span className="h-7 w-7 rounded-full bg-black text-white font-mono text-xs font-bold flex items-center justify-center shrink-0">
                3
              </span>
              <div>
                <h2 className="font-display text-base font-bold uppercase leading-none">Fact checking</h2>
                <p className="font-mono text-[11px] mt-0.5">
                  Ledger grounding on genuine reports and catch rate on deliberately corrupted reports.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
              <StatCell title="Genuine reports verified" value={pct(m.fact_check.genuine_reports_ready)} inverted />
              <StatCell title="Claims grounded" value={pct(m.fact_check.mean_grounding_rate)} inverted />
              <StatCell title="5W1H completeness" value={pct(m.fact_check.mean_completeness_5w1h)} />
              <StatCell
                title="Corrupted reports caught"
                value={pct(m.fact_check.corruption_catch_rate)}
                hint={`${m.fact_check.corrupted_reports_tested} corrupted test cases`}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-5 gap-3">
              {Object.entries(m.fact_check.catch_rate_by_corruption).map(([k, v]) => (
                <div key={k} className="p-4 rounded-2xl border-2 border-black bg-white shadow-brutal-sm">
                  <div className="font-mono text-[10px] font-bold uppercase">{humanize(k)}</div>
                  <div className="text-lg font-bold font-mono tabular-nums mt-1">{pct(v)}</div>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
        </>
      )}
    </div>
  );
};
