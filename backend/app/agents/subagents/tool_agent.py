"""
Phase 3: LLM Evidence-Gathering Agent with Tool-Calling (`agents/subagents/tool_agent.py`).

Uses the shared `services/investigation_tools.py` registry (`ledger_query`, `baseline_45d`,
`fund_flow_trace`, `cycle_detection`, `kyc_lookup`, `watchlist_screening`, `linked_cases`).
  * In live LLM mode: the LLM decides which tools to invoke next based on the alert,
    plan, hypotheses, and prior observations, strictly bounded by `max_steps` (default 8).
  * In mock/fallback mode: runs a compact deterministic follow-up sweep (`fund_flow_trace`
    + `linked_cases` + `cycle_detection`) so downstream reasoning and case assembly always
    receive enriched tool observations with `mode="fallback"`.
  * Every single tool call is logged with arguments, latency, and cited IDs.
"""
from __future__ import annotations

import datetime
import time
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field

from app.agents.state import InvestigationState
from app.db.session import SessionLocal
from app.security import UserContext
from app.services.investigation_tools import TOOL_DESCRIPTIONS, execute_tool
from app.services.llm import LLMService, llm_service as default_llm_service, wrap_untrusted_data

MAX_EVIDENCE_TOOL_STEPS = 3

EVIDENCE_TOOLS_ALLOWED = (
    "ledger_query",
    "baseline_45d",
    "fund_flow_trace",
    "cycle_detection",
    "kyc_lookup",
    "watchlist_screening",
    "linked_cases",
)


class EvidenceToolStepSchema(BaseModel):
    action: Literal["call_tool", "finish"]
    tool_name: Optional[str] = None
    arguments: Dict[str, Any] = Field(default_factory=dict)
    rationale: str = ""
    findings_summary: str = ""
    cited_evidence_ids: List[str] = Field(default_factory=list)


def _resolve_subject_account(state: InvestigationState) -> Optional[str]:
    ev = state.get("evidence_data") or {}
    accs = ev.get("account_ids") or []
    if accs:
        return accs[0]
    alert = state.get("alert_data") or {}
    if alert.get("entity_type") == "ACCOUNT" and alert.get("entity_id"):
        return alert["entity_id"]
    feats = alert.get("features_json") or {}
    return feats.get("account_id") or alert.get("entity_id")


def evidence_tool_agent_node(
    state: InvestigationState,
    *,
    llm: Optional[LLMService] = None,
    max_steps: int = MAX_EVIDENCE_TOOL_STEPS,
) -> InvestigationState:
    """LangGraph node: LLM-driven tool-calling evidence investigator with strict step budget."""
    t_node = time.time()
    client = llm or default_llm_service
    budget = max(1, int(max_steps))

    alert = state.get("alert_data") or {}
    cust = state.get("customer_data") or {}
    plan = state.get("plan") or {}
    hypotheses = state.get("hypotheses") or []
    subject_acc = _resolve_subject_account(state)
    system_user = UserContext(user_id="EvidenceToolAgent", role="INVESTIGATOR")

    tool_calls_log: List[Dict[str, Any]] = []
    cited_ids: List[str] = []
    findings_summary = ""
    mode = "fallback"

    db = SessionLocal()
    try:
        if not client.is_mock:
            sys_prompt = (
                "You are SentinelGraph's Evidence-Gathering Agent. Choose investigation tools to gather "
                "all facts needed to test the competing hypotheses. Stop early with action='finish' once "
                "you have sufficient evidence. Never exceed the step budget.\n\n"
                "Allowed tools:\n"
                + "\n".join(f"- {k}: {TOOL_DESCRIPTIONS[k]}" for k in EVIDENCE_TOOLS_ALLOWED)
                + '\n\nReturn JSON: {"action":"call_tool","tool_name":"...","arguments":{...},"rationale":"..."} '
                  'OR {"action":"finish","findings_summary":"...","cited_evidence_ids":["TXN_..."]}.'
            )
            pii_ctx = {
                "names": [cust.get("full_name", "")] if cust.get("full_name") else [],
                "accounts": [subject_acc] if subject_acc else [],
            }

            for step_i in range(budget + 1):
                remaining = budget - step_i
                compact_prior = [
                    {
                        "tool": c.get("tool"),
                        "summary": str(c.get("summary") or "")[:180],
                        "cited": (c.get("cited_txn_ids") or [])[:6],
                    }
                    for c in tool_calls_log
                ]
                usr_prompt = (
                    f"Subject Account: {subject_acc}\n"
                    f"Alert Type: {alert.get('alert_type')} · Severity: {alert.get('severity')}\n"
                    f"Remaining tool call budget: {remaining}\n"
                    f"{wrap_untrusted_data('PLAN_AND_HYPOTHESES', {'plan_objective': plan.get('primary_objective'), 'hypotheses': [h.get('title') for h in hypotheses[:3]]})}\n"
                    f"{wrap_untrusted_data('PRIOR_TOOL_CALLS', compact_prior)}\n"
                    + ("Tool budget is 0 — you MUST return action='finish'." if remaining <= 0 else "")
                )
                decision, rec = client.complete_structured(
                    step=f"evidence_tool_step_{step_i + 1}",
                    system_prompt=sys_prompt,
                    user_prompt=usr_prompt,
                    response_model=EvidenceToolStepSchema,
                    fallback_fn=lambda: {"action": "finish", "findings_summary": "", "cited_evidence_ids": []},
                    pii_context=pii_ctx,
                    audit_trail=state.setdefault("llm_calls", []),
                )
                if rec["mode"] in {"llm", "cached"}:
                    mode = rec["mode"]
                else:
                    break

                if decision.get("action") == "call_tool" and remaining > 0:
                    t_name = str(decision.get("tool_name") or "")
                    if t_name not in EVIDENCE_TOOLS_ALLOWED:
                        tool_calls_log.append({
                            "step": step_i + 1,
                            "tool_name": t_name,
                            "arguments": decision.get("arguments") or {},
                            "rationale": decision.get("rationale", ""),
                            "found": False,
                            "error": f"Tool '{t_name}' is not in the allowed evidence toolset.",
                            "duration_ms": 0.0,
                        })
                        continue
                    t_args = dict(decision.get("arguments") or {})
                    t0 = time.time()
                    result = execute_tool(db, system_user, t_name, t_args)
                    dur = round((time.time() - t0) * 1000, 2)
                    txns = list(result.get("supporting_txn_ids") or [])
                    cited_ids.extend(txns)
                    tool_calls_log.append({
                        "step": step_i + 1,
                        "tool_name": t_name,
                        "arguments": t_args,
                        "rationale": decision.get("rationale", ""),
                        "found": bool(result.get("found")),
                        "supporting_txn_ids": txns[:10],
                        "summary_keys": [k for k in result.keys() if k not in {"transactions", "cycles"}][:8],
                        "duration_ms": dur,
                    })
                    continue

                findings_summary = decision.get("findings_summary") or ""
                cited_ids.extend(decision.get("cited_evidence_ids") or [])
                break

        # Deterministic fallback sweep when mock mode or no tool calls executed
        if not tool_calls_log and subject_acc:
            mode = "fallback"
            fallback_plan = [
                ("fund_flow_trace", {"account_id": subject_acc, "max_hops": 3}),
                ("linked_cases", {"account_id": subject_acc, "min_shared_cases": 1}),
            ]
            for idx, (t_name, t_args) in enumerate(fallback_plan[:budget], start=1):
                t0 = time.time()
                res = execute_tool(db, system_user, t_name, t_args)
                dur = round((time.time() - t0) * 1000, 2)
                txns = list(res.get("supporting_txn_ids") or [])
                cited_ids.extend(txns)
                tool_calls_log.append({
                    "step": idx,
                    "tool_name": t_name,
                    "arguments": t_args,
                    "rationale": f"Deterministic fallback enrichment via {t_name}.",
                    "found": bool(res.get("found")),
                    "supporting_txn_ids": txns[:10],
                    "duration_ms": dur,
                })
    finally:
        db.close()

    dedup_cited = list(dict.fromkeys(cited_ids))[:30]
    if not findings_summary:
        found_tools = [c["tool_name"] for c in tool_calls_log if c.get("found")]
        findings_summary = (
            f"Executed {len(tool_calls_log)}/{budget} tool call(s) ({mode}); "
            f"evidence returned by: {', '.join(found_tools) if found_tools else 'none'}."
        )

    tool_agent_output = {
        "mode": mode,
        "max_step_budget": budget,
        "steps_used": len(tool_calls_log),
        "tool_calls": tool_calls_log,
        "cited_evidence_ids": dedup_cited,
        "findings_summary": findings_summary,
    }

    # Attach to assembled_case if already present, and store on evidence_data for downstream reasoning
    ev_data = dict(state.get("evidence_data") or {})
    ev_data["tool_agent"] = tool_agent_output
    state["evidence_data"] = ev_data

    if state.get("assembled_case"):
        assembled = dict(state["assembled_case"])
        assembled["tool_agent_findings"] = tool_agent_output
        state["assembled_case"] = assembled

    state["agent_trail"].append(
        {
            "agent_name": "EvidenceToolAgent",
            "action": "TOOL_EVIDENCE_GATHERED",
            "status": "COMPLETED",
            "duration_ms": round((time.time() - t_node) * 1000, 2),
            "summary": findings_summary,
            "details": tool_agent_output,
            "timestamp": datetime.datetime.utcnow().isoformat(),
        }
    )
    return state
