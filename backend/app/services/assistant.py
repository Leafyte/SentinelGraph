"""
Phase 2: LLM + Tool-Calling Investigation Assistant (`services/assistant.py`).

Uses the shared `investigation_tools.py` registry and provider-agnostic `llm_service`.
  * When an LLM provider is configured, the LLM dynamically selects which tools to call
    (within a strict max step budget) and synthesizes a grounded answer citing tool outputs.
  * When running in mock/fallback mode (or on provider error), uses deterministic tool routing
    over the exact same tools (`mode="fallback"`).
  * If no tool returns relevant evidence, explicitly says it does not know instead of fabricating.
  * Respects case-level authorization (`UserContext`) and persists conversation history.
"""
from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db.models import AssistantMessage, InvestigationCase
from app.security import UserContext, assert_case_access
from app.services.investigation_tools import TOOL_DESCRIPTIONS, execute_tool
from app.services.llm import LLMService, llm_service as default_llm_service, wrap_untrusted_data
from app.services.money import fmt_money, to_decimal

MAX_ASSISTANT_TOOL_STEPS = 5

_ACCT_RE = re.compile(r"\b(?:ACC|SB|IBM)_[A-Z0-9_]+\b", re.IGNORECASE)
_TXN_RE = re.compile(r"\b(?:TXN|ING|API_DEMO|IBM_TXN|TX_DV)_[A-Z0-9_]+\b", re.IGNORECASE)
_AMOUNT_RE = re.compile(r"(?:above|over|greater than|exceeding|>=|>)\s*₹?\s*([\d,]+(?:\.\d+)?)", re.IGNORECASE)


class AssistantStepSchema(BaseModel):
    action: Literal["call_tool", "final_answer"]
    tool_name: Optional[str] = None
    arguments: Dict[str, Any] = Field(default_factory=dict)
    answer: Optional[str] = None
    uncertainty_notes: List[str] = Field(default_factory=list)


def _resolve_case_context(db: Session, case_id: Optional[str], user: UserContext) -> Dict[str, Any]:
    if not case_id:
        return {"case": None, "subject_account": None, "origin_txn_id": None, "subject_name": None}
    case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
    if not case_obj:
        raise ValueError(f"Investigation case '{case_id}' not found.")
    assert_case_access(user, case_id, case_obj.allowed_roles_json)

    subject_account = None
    subject_name = None
    if case_obj.sar_narrative_json:
        accs = case_obj.sar_narrative_json.get("subject_accounts") or []
        if accs:
            subject_account = accs[0]
        subject_name = case_obj.sar_narrative_json.get("subject_name")
    if not subject_account and case_obj.alert:
        subject_account = case_obj.alert.entity_id

    return {
        "case": case_obj,
        "subject_account": subject_account,
        "origin_txn_id": case_obj.origin_txn_id,
        "subject_name": subject_name,
    }


def _plan_fallback_tools(
    question: str,
    target_account: Optional[str],
    target_txn: Optional[str],
    case_id: Optional[str],
) -> List[Dict[str, Any]]:
    """Deterministic tool plan used when running in mock/fallback mode."""
    q_lower = question.lower()
    planned: List[Dict[str, Any]] = []

    amt_match = _AMOUNT_RE.search(question)
    if amt_match:
        planned.append({
            "tool_name": "ledger_query",
            "arguments": {"account_id": target_account, "min_amount": float(to_decimal(amt_match.group(1))), "limit": 20},
        })
    if any(k in q_lower for k in ("multiple case", "cross-case", "cross case", "other case", "shared account", "recurring", "linked case")):
        planned.append({"tool_name": "linked_cases", "arguments": {"account_id": target_account, "min_shared_cases": 2 if not target_account else 1}})
    if any(k in q_lower for k in ("circular", "cycle", "loop", "round trip", "round-trip")):
        planned.append({"tool_name": "cycle_detection", "arguments": {"account_id": target_account}})
    if any(k in q_lower for k in ("where did", "money go", "fund flow", "trace", "intermediar", "highest", "top receiver", "path")):
        if target_txn or target_account:
            planned.append({"tool_name": "fund_flow_trace", "arguments": {"origin_txn_id": target_txn, "account_id": target_account}})
        else:
            planned.append({"tool_name": "ledger_query", "arguments": {"limit": 25}})
    if any(k in q_lower for k in ("kyc", "occupation", "customer", "profile", "who is")) and target_account:
        planned.append({"tool_name": "kyc_lookup", "arguments": {"account_id": target_account}})
    if any(k in q_lower for k in ("pep", "sanction", "watchlist", "screen")) and target_account:
        planned.append({"tool_name": "watchlist_screening", "arguments": {"account_id": target_account}})
    if any(k in q_lower for k in ("baseline", "45-day", "45 day", "behavior", "behaviour", "velocity")) and target_account:
        planned.append({"tool_name": "baseline_45d", "arguments": {"account_id": target_account}})
    if any(k in q_lower for k in ("risk", "score", "why")) and target_account:
        planned.append({"tool_name": "account_risk", "arguments": {"account_id": target_account}})
    if any(k in q_lower for k in ("summary", "summarize", "overview", "status")) and case_id:
        planned.append({"tool_name": "case_summary", "arguments": {"case_id": case_id}})

    if not planned:
        if case_id:
            planned.append({"tool_name": "case_summary", "arguments": {"case_id": case_id}})
        if target_account:
            planned.append({"tool_name": "ledger_query", "arguments": {"account_id": target_account, "limit": 15}})
    return planned[:MAX_ASSISTANT_TOOL_STEPS]


def _format_fallback_answer(tool_trace: List[Dict[str, Any]]) -> str:
    parts: List[str] = []
    any_found = False
    for entry in tool_trace:
        name = entry["tool_name"]
        res = entry["result"]
        if res.get("found"):
            any_found = True
        if name == "ledger_query" and res.get("found"):
            parts.append(
                f"Found {res['count']} ledger transaction(s) totaling ₹{res['total_amount_inr']} "
                f"(in ₹{res['incoming_amount_inr']}, out ₹{res['outgoing_amount_inr']}) across {res['distinct_counterparties']} counterparties."
            )
        elif name == "fund_flow_trace" and res.get("found"):
            s = res["summary"]
            orig = res["origin_transaction"]
            top_terms = ", ".join(f"{t['account_id']} (₹{t['attributed_amount']})" for t in res.get("terminal_accounts", [])[:4]) or "none"
            parts.append(
                f"From {orig['txn_id']} (₹{s['original_amount']} {orig['sender_account_id']} → {orig['receiver_account_id']}), "
                f"₹{s['traced_downstream_amount']} moved downstream across {s['intermediary_count']} intermediary account(s) "
                f"and {s['path_count']} path(s); ₹{s['untraced_or_retained_amount']} remained retained/untraced. Top destinations: {top_terms}."
            )
        elif name == "cycle_detection":
            if res.get("found"):
                parts.append(f"Detected {res['total_cycles_detected']} time-ordered circular movement(s).")
            else:
                parts.append("No time-ordered circular fund movements were detected within the 72-hour window.")
        elif name == "linked_cases":
            rec = res.get("recurring_accounts") or []
            if rec:
                top = ", ".join(f"{r['account_id']} ({r['case_count']} cases)" for r in rec[:5])
                parts.append(f"Across {res['authorized_cases_scanned']} authorized case(s), recurring accounts found: {top}.")
            else:
                parts.append(f"Scanned {res['authorized_cases_scanned']} authorized case(s); no shared accounts matched.")
        elif name == "account_risk" and res.get("found"):
            parts.append(f"Account {res['account_id']} dynamic AML risk score: {res['risk_score']}/100 ({res['risk_category']}). {res['explanation']}")
        elif name == "baseline_45d" and res.get("found"):
            parts.append(
                f"45-day baseline for {res['account_id']}: {res['recent_7d_count']} recent txns vs {res['baseline_45d_count']} baseline txns "
                f"(velocity z={res['velocity_z_score']}, outbound ratio={res['outbound_ratio']}, first-time payers={res['first_time_payers_count']})."
            )
        elif name == "kyc_lookup" and res.get("found"):
            parts.append(
                f"KYC profile for {res.get('full_name')} ({res.get('customer_id')}): status={res.get('kyc_status')}, "
                f"occupation={res.get('occupation')}, risk_tier={res.get('risk_tier')}."
            )
        elif name == "watchlist_screening" and res.get("found"):
            parts.append(f"Screening ({res['customer_id']}): {res['flag_summary']}")
        elif name == "case_summary" and res.get("found"):
            parts.append(
                f"Case {res['case_id']} ({res['title']}): status={res['status']}, filing={res['filing_decision']}, "
                f"risk={res['risk_band']} ({res['risk_score']}), verified claims={res['verified_claims']}/{res['total_claims']}."
            )

    if not parts or not any_found:
        return (
            "I do not know — no verified ledger, KYC, or case records matched this question in your authorized scope. "
            "Try specifying a valid account ID (e.g. ACC_0001), transaction ID, or opening this assistant inside a specific case."
        )
    return " ".join(parts)


def answer_investigation_question(
    db: Session,
    question: str,
    user: UserContext,
    case_id: Optional[str] = None,
    session_id: str = "default",
    llm: Optional[LLMService] = None,
    max_steps: int = MAX_ASSISTANT_TOOL_STEPS,
) -> Dict[str, Any]:
    """Execute an LLM + tool-calling loop over verified investigation tools."""
    q_clean = question.strip()
    if not q_clean:
        raise ValueError("Question cannot be empty.")

    client = llm or default_llm_service
    ctx = _resolve_case_context(db, case_id, user)
    mentioned_accounts = _ACCT_RE.findall(q_clean)
    mentioned_txns = _TXN_RE.findall(q_clean)
    target_account = mentioned_accounts[0] if mentioned_accounts else ctx["subject_account"]
    target_txn = mentioned_txns[0] if mentioned_txns else ctx["origin_txn_id"]

    tool_trace: List[Dict[str, Any]] = []
    tools_executed: List[str] = []
    supporting_txn_ids: List[str] = []
    supporting_accounts: List[str] = []
    uncertainty_notes: List[str] = []
    structured_data: Dict[str, Any] = {}
    final_answer: Optional[str] = None
    mode = "fallback"

    def _record_tool_output(t_name: str, t_args: Dict[str, Any], result: Dict[str, Any]) -> None:
        label = f"{t_name}({', '.join(f'{k}={v}' for k, v in t_args.items() if v is not None)})"
        tools_executed.append(label)
        tool_trace.append({"tool_name": t_name, "arguments": t_args, "result": result})
        structured_data[t_name] = result
        supporting_txn_ids.extend(result.get("supporting_txn_ids") or [])
        supporting_accounts.extend(result.get("supporting_accounts") or [])
        if result.get("uncertainty"):
            uncertainty_notes.append(str(result["uncertainty"]))

    if not client.is_mock:
        # Live LLM tool-calling loop with strict budget `max_steps`
        sys_prompt = (
            "You are SentinelGraph's AML Investigation Assistant. Answer the investigator's question using ONLY "
            "verified results from the available tools. Never invent transaction IDs, account IDs, or rupee amounts. "
            "If the tools return no relevant evidence, explicitly say you do not know.\n\n"
            "Available tools:\n"
            + "\n".join(f"- {k}: {v}" for k, v in TOOL_DESCRIPTIONS.items())
            + '\n\nReturn JSON: {"action":"call_tool","tool_name":"...","arguments":{...}} '
              'OR {"action":"final_answer","answer":"...","uncertainty_notes":["..."]}.'
        )
        pii_ctx = {
            "names": [ctx["subject_name"]] if ctx.get("subject_name") else [],
            "accounts": [a for a in [target_account] + mentioned_accounts if a],
        }
        for step_idx in range(max_steps + 1):
            remaining = max_steps - step_idx
            usr_prompt = (
                f"Context: case_id={case_id}, subject_account={target_account}, origin_txn_id={target_txn}\n"
                f"Remaining tool budget: {remaining}\n"
                f"{wrap_untrusted_data('INVESTIGATOR_QUESTION', q_clean)}\n"
                f"{wrap_untrusted_data('TOOL_OBSERVATIONS_SO_FAR', tool_trace)}\n"
                + ("Tool budget exhausted; you MUST return action='final_answer' now." if remaining <= 0 else "")
            )
            step_res, rec = client.complete_structured(
                step=f"assistant_step_{step_idx + 1}",
                system_prompt=sys_prompt,
                user_prompt=usr_prompt,
                response_model=AssistantStepSchema,
                fallback_fn=lambda: {"action": "final_answer", "answer": "", "uncertainty_notes": []},
                pii_context=pii_ctx,
            )
            if rec["mode"] in {"llm", "cached"}:
                mode = rec["mode"]
            else:
                # LLM errored mid-loop -> break cleanly to deterministic fallback
                break

            if step_res.get("action") == "call_tool" and remaining > 0 and step_res.get("tool_name"):
                t_name = str(step_res["tool_name"])
                t_args = dict(step_res.get("arguments") or {})
                result = execute_tool(db, user, t_name, t_args)
                _record_tool_output(t_name, t_args, result)
                continue

            if step_res.get("answer"):
                final_answer = step_res["answer"]
                uncertainty_notes.extend(step_res.get("uncertainty_notes") or [])
            break

    # Deterministic fallback when mock mode OR LLM returned no grounded answer
    if not final_answer:
        if not tool_trace:
            for item in _plan_fallback_tools(q_clean, target_account, target_txn, case_id):
                res = execute_tool(db, user, item["tool_name"], item["arguments"])
                _record_tool_output(item["tool_name"], item["arguments"], res)
        final_answer = _format_fallback_answer(tool_trace)
        mode = "fallback"

    # Guard: if zero tools succeeded with `found=True`, never pretend we know
    has_any_evidence = any(e["result"].get("found") for e in tool_trace)
    if not has_any_evidence and "do not know" not in final_answer.lower() and "don't know" not in final_answer.lower():
        final_answer = (
            "I do not know — no tool returned verified evidence for this query. " + final_answer
        )
        uncertainty_notes.append("No matching ledger or case records were returned by investigation tools.")

    dedup_txns = list(dict.fromkeys(supporting_txn_ids))[:25]
    dedup_accounts = list(dict.fromkeys(supporting_accounts))[:20]
    dedup_uncertainty = list(dict.fromkeys(uncertainty_notes)) or [
        "All analytical outputs are derived strictly from verified database tools and require human review."
    ]

    db.add(AssistantMessage(case_id=case_id, session_id=session_id, actor=user.user_id, role="user", content=q_clean))
    db.add(
        AssistantMessage(
            case_id=case_id,
            session_id=session_id,
            actor="SentinelGraph Assistant",
            role="assistant",
            content=final_answer,
            tools_used_json=tools_executed,
            citations_json={"txn_ids": dedup_txns, "accounts": dedup_accounts, "uncertainty_notes": dedup_uncertainty, "mode": mode},
        )
    )
    db.commit()

    return {
        "case_id": case_id,
        "session_id": session_id,
        "question": q_clean,
        "answer": final_answer,
        "mode": mode,
        "tools_executed": tools_executed,
        "tool_trace": [{"tool_name": t["tool_name"], "arguments": t["arguments"], "found": bool(t["result"].get("found"))} for t in tool_trace],
        "supporting_txn_ids": dedup_txns,
        "supporting_accounts": dedup_accounts,
        "uncertainty_notes": dedup_uncertainty,
        "structured_data": structured_data,
    }
