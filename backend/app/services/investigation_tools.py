"""
Shared Deterministic Investigation Tool Registry (Phases 2 & 3).

Used identically by:
  * Phase 2: The LLM + tool-calling Investigation Assistant (`services/assistant.py`)
  * Phase 3: The LLM + tool-calling Evidence Gathering Agent (`agents/subagents/tool_agent.py`)

Every tool wraps existing verified SentinelGraph functions, uses exact Decimal money math,
never reads synthetic ground-truth labels (`fraud_role`, `is_fraud_injected`, `fraud_pattern_type`),
and enforces case-level authorization via `UserContext`.
"""
from __future__ import annotations

import datetime
import statistics
from collections import defaultdict
from decimal import Decimal
from typing import Any, Callable, Dict, List, Optional

from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.db.models import Account, Alert, Customer, DigitalEvidence, InvestigationCase, Transaction
from app.security import UserContext, assert_case_access
from app.services.cross_case import analyze_cross_case_intelligence
from app.services.fund_flow import reconstruct_fund_flow
from app.services.money import ZERO, fmt_money, to_decimal
from app.services.network_discovery import detect_circular_flows
from app.services.risk_engine import score_account_risk
from app.services.round_trip import find_round_trip


TOOL_DESCRIPTIONS: Dict[str, str] = {
    "ledger_query": "Query ledger transactions for an account_id (and/or min_amount). Args: {account_id?: str, min_amount?: float, limit?: int}",
    "baseline_45d": "Compare an account's recent activity against its own 45-day historical baseline (velocity & amount z-scores, pass-through). Args: {account_id: str}",
    "fund_flow_trace": "Reconstruct multi-hop Decimal fund flow from an origin_txn_id or account_id. Args: {origin_txn_id?: str, account_id?: str, max_hops?: int}",
    "cycle_detection": "Detect time-ordered circular transfers / round trips involving an account_id (or globally). Args: {account_id?: str, max_hops?: int, window_hours?: int}",
    "kyc_lookup": "Look up customer & account KYC profile (occupation, KYC status, account type, opened date, KYC notes). Args: {account_id?: str, customer_id?: str}",
    "watchlist_screening": "Run mock PEP/sanctions watchlist screening for an account or customer. Args: {account_id?: str, customer_id?: str}",
    "linked_cases": "Find authorized cases sharing accounts or references with an account_id. Args: {account_id?: str, min_shared_cases?: int}",
    "case_summary": "Retrieve authorized investigation case summary, decision, verified claims, and documents. Args: {case_id: str}",
    "account_risk": "Compute existing explainable dynamic account risk breakdown for an account_id. Args: {account_id: str}",
}


def tool_ledger_query(
    db: Session,
    user: UserContext,
    account_id: Optional[str] = None,
    min_amount: Optional[float] = None,
    limit: int = 30,
) -> Dict[str, Any]:
    q = db.query(Transaction)
    if account_id:
        q = q.filter(
            or_(
                Transaction.sender_account_id == account_id,
                Transaction.receiver_account_id == account_id,
            )
        )
    if min_amount is not None:
        thresh = to_decimal(min_amount)
        q = q.filter(Transaction.amount >= float(thresh))
    rows = q.order_by(Transaction.timestamp.desc()).limit(min(max(1, int(limit)), 100)).all()

    in_vol = ZERO
    out_vol = ZERO
    total_vol = ZERO
    txns_out = []
    counterparties = set()
    for t in rows:
        amt = to_decimal(t.amount)
        total_vol += amt
        if account_id:
            if t.receiver_account_id == account_id:
                in_vol += amt
                counterparties.add(t.sender_account_id)
            else:
                out_vol += amt
                counterparties.add(t.receiver_account_id)
        else:
            counterparties.add(t.sender_account_id)
            counterparties.add(t.receiver_account_id)
        txns_out.append(
            {
                "txn_id": t.txn_id,
                "sender": t.sender_account_id,
                "receiver": t.receiver_account_id,
                "amount": fmt_money(amt),
                "currency": t.currency or "INR",
                "txn_type": t.txn_type,
                "channel": t.channel,
                "timestamp": t.timestamp.isoformat() if t.timestamp else None,
            }
        )

    return {
        "found": len(txns_out) > 0,
        "account_id": account_id,
        "count": len(txns_out),
        "total_amount_inr": fmt_money(total_vol),
        "incoming_amount_inr": fmt_money(in_vol),
        "outgoing_amount_inr": fmt_money(out_vol),
        "distinct_counterparties": len(counterparties),
        "transactions": txns_out,
        "supporting_txn_ids": [t["txn_id"] for t in txns_out],
        "supporting_accounts": sorted(counterparties)[:15],
    }


def tool_baseline_45d(db: Session, user: UserContext, account_id: str) -> Dict[str, Any]:
    acc = db.query(Account).filter(Account.account_id == account_id).first()
    if not acc:
        return {"found": False, "error": f"Account '{account_id}' not found."}
    txns = (
        db.query(Transaction)
        .filter(
            or_(
                Transaction.sender_account_id == account_id,
                Transaction.receiver_account_id == account_id,
            )
        )
        .order_by(Transaction.timestamp.asc())
        .all()
    )
    if not txns:
        return {"found": False, "account_id": account_id, "message": "No transactions found for baseline."}

    latest_ts = txns[-1].timestamp
    recent_cut = latest_ts - datetime.timedelta(days=7)
    base_start = recent_cut - datetime.timedelta(days=45)

    recent = [t for t in txns if t.timestamp >= recent_cut]
    baseline = [t for t in txns if base_start <= t.timestamp < recent_cut]

    recent_in = sum((to_decimal(t.amount) for t in recent if t.receiver_account_id == account_id), ZERO)
    recent_out = sum((to_decimal(t.amount) for t in recent if t.sender_account_id == account_id), ZERO)
    pass_through = float(recent_out / recent_in) if recent_in > ZERO else 0.0

    # Daily counts in baseline vs recent
    base_days: Dict[str, int] = defaultdict(int)
    for t in baseline:
        base_days[t.timestamp.date().isoformat()] += 1
    daily_vals = list(base_days.values()) + [0] * max(0, 10 - len(base_days))
    mean_daily = statistics.mean(daily_vals) if daily_vals else 0.0
    std_daily = statistics.pstdev(daily_vals) if len(daily_vals) > 1 else 0.0
    recent_daily = len(recent) / 7.0
    vel_z = round((recent_daily - mean_daily) / (std_daily if std_daily > 0.1 else 1.0), 2)

    base_amts = [float(t.amount) for t in baseline]
    rec_amts = [float(t.amount) for t in recent]
    mean_amt = statistics.mean(base_amts) if base_amts else 0.0
    std_amt = statistics.pstdev(base_amts) if len(base_amts) > 1 else 0.0
    amt_z = round(((statistics.mean(rec_amts) if rec_amts else 0.0) - mean_amt) / (std_amt if std_amt > 1.0 else max(1.0, mean_amt * 0.25)), 2)

    prior_senders = {t.sender_account_id for t in baseline if t.receiver_account_id == account_id}
    recent_senders = {t.sender_account_id for t in recent if t.receiver_account_id == account_id}
    first_time_senders = recent_senders - prior_senders

    return {
        "found": True,
        "account_id": account_id,
        "recent_7d_count": len(recent),
        "baseline_45d_count": len(baseline),
        "recent_in_inr": fmt_money(recent_in),
        "recent_out_inr": fmt_money(recent_out),
        "outbound_ratio": round(pass_through, 3),
        "velocity_z_score": vel_z,
        "amount_z_score": amt_z,
        "first_time_payers_count": len(first_time_senders),
        "supporting_txn_ids": [t.txn_id for t in recent[-15:]],
        "supporting_accounts": [account_id] + sorted(first_time_senders)[:10],
    }


def tool_fund_flow_trace(
    db: Session,
    user: UserContext,
    origin_txn_id: Optional[str] = None,
    account_id: Optional[str] = None,
    max_hops: int = 4,
) -> Dict[str, Any]:
    if not origin_txn_id and not account_id:
        return {"found": False, "error": "Provide origin_txn_id or account_id."}
    try:
        flow = reconstruct_fund_flow(
            db,
            origin_txn_id=origin_txn_id,
            account_id=account_id,
            max_hops=min(max(1, int(max_hops)), 5),
        )
    except ValueError as exc:
        return {"found": False, "error": str(exc)}

    txns = [e["txn_id"] for e in flow.get("chronological_flow", [])[:20]]
    accs = list(flow.get("intermediary_accounts", [])[:10]) + [
        t["account_id"] for t in flow.get("terminal_accounts", [])[:8]
    ]
    return {
        "found": True,
        "origin_transaction": flow.get("origin_transaction"),
        "summary": flow.get("summary"),
        "intermediary_accounts": flow.get("intermediary_accounts", [])[:10],
        "terminal_accounts": flow.get("terminal_accounts", [])[:8],
        "supporting_txn_ids": txns,
        "supporting_accounts": list(dict.fromkeys(accs)),
        "uncertainty": (
            "One or more hops involved commingled funds or splits; attributed amounts are analytical bounds."
            if (flow.get("summary") or {}).get("has_uncertain_attributions")
            else None
        ),
    }


def tool_cycle_detection(
    db: Session,
    user: UserContext,
    account_id: Optional[str] = None,
    max_hops: int = 4,
    window_hours: int = 72,
) -> Dict[str, Any]:
    cyc = detect_circular_flows(
        db,
        account_id=account_id,
        max_hops=min(max(2, int(max_hops)), 5),
        window_hours=min(max(1, int(window_hours)), 720),
        limit=10,
    )
    rt = find_round_trip(db, account_id) if account_id else None
    txns: List[str] = list(rt or [])
    accs: List[str] = [account_id] if account_id else []
    for c in cyc.get("cycles", []):
        txns.extend(t["txn_id"] for t in c.get("transactions", []))
        accs.extend(c.get("accounts_involved", []))
    return {
        "found": cyc.get("total_cycles_detected", 0) > 0 or bool(rt),
        "total_cycles_detected": cyc.get("total_cycles_detected", 0),
        "round_trip_txn_ids": rt or [],
        "cycles": cyc.get("cycles", [])[:5],
        "supporting_txn_ids": list(dict.fromkeys(txns))[:20],
        "supporting_accounts": list(dict.fromkeys(accs))[:15],
    }


def tool_kyc_lookup(
    db: Session,
    user: UserContext,
    account_id: Optional[str] = None,
    customer_id: Optional[str] = None,
) -> Dict[str, Any]:
    acc = None
    cust = None
    if account_id:
        acc = db.query(Account).filter(Account.account_id == account_id).first()
        if acc:
            cust = db.query(Customer).filter(Customer.customer_id == acc.customer_id).first()
    if not cust and customer_id:
        cust = db.query(Customer).filter(Customer.customer_id == customer_id).first()
    if not acc and not cust:
        return {"found": False, "error": "Account or customer not found."}

    all_accs = (
        db.query(Account).filter(Account.customer_id == cust.customer_id).all()
        if cust
        else ([acc] if acc else [])
    )
    return {
        "found": True,
        "customer_id": cust.customer_id if cust else None,
        "full_name": cust.full_name if cust else None,
        "kyc_status": cust.kyc_status if cust else "UNKNOWN",
        "risk_tier": cust.risk_tier if cust else "UNKNOWN",
        "occupation": cust.occupation if cust else None,
        "country": cust.country if cust else None,
        "kyc_notes": cust.kyc_notes if cust else None,
        "accounts": [
            {
                "account_id": a.account_id,
                "account_type": a.account_type,
                "status": a.status,
                "opened_at": a.opened_at.isoformat() if a.opened_at else None,
            }
            for a in all_accs
        ],
        "supporting_txn_ids": [],
        "supporting_accounts": [a.account_id for a in all_accs],
    }


def tool_watchlist_screening(
    db: Session,
    user: UserContext,
    account_id: Optional[str] = None,
    customer_id: Optional[str] = None,
) -> Dict[str, Any]:
    cust = None
    if account_id:
        acc = db.query(Account).filter(Account.account_id == account_id).first()
        if acc:
            cust = db.query(Customer).filter(Customer.customer_id == acc.customer_id).first()
    if not cust and customer_id:
        cust = db.query(Customer).filter(Customer.customer_id == customer_id).first()
    if not cust:
        return {"found": False, "error": "Subject not found for watchlist screening."}
    flags = []
    if cust.is_pep:
        flags.append("PEP_MATCH (mock)")
    if cust.is_sanctioned:
        flags.append("SANCTIONS_MATCH (mock)")
    return {
        "found": True,
        "is_mocked_feed": True,
        "customer_id": cust.customer_id,
        "pep_match": bool(cust.is_pep),
        "sanctions_match": bool(cust.is_sanctioned),
        "flags": flags,
        "flag_summary": ", ".join(flags) if flags else "No PEP or sanctions matches (mock feed).",
        "supporting_txn_ids": [],
        "supporting_accounts": [account_id] if account_id else [],
    }


def tool_linked_cases(
    db: Session,
    user: UserContext,
    account_id: Optional[str] = None,
    min_shared_cases: int = 1,
) -> Dict[str, Any]:
    cc = analyze_cross_case_intelligence(
        db,
        user=user,
        account_query=account_id,
        min_shared_cases=max(1, int(min_shared_cases)),
    )
    rec = cc.get("recurring_accounts", [])[:10]
    return {
        "found": len(rec) > 0,
        "authorized_cases_scanned": cc.get("authorized_cases_scanned", 0),
        "restricted_cases_excluded": cc.get("restricted_cases_excluded", 0),
        "recurring_accounts": rec,
        "supporting_txn_ids": [],
        "supporting_accounts": [r["account_id"] for r in rec],
        "uncertainty": (
            f"{cc['restricted_cases_excluded']} restricted case(s) outside caller scope were excluded."
            if cc.get("restricted_cases_excluded", 0) > 0
            else None
        ),
    }


def tool_case_summary(db: Session, user: UserContext, case_id: str) -> Dict[str, Any]:
    case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
    if not case_obj:
        return {"found": False, "error": f"Case '{case_id}' not found."}
    assert_case_access(user, case_id, case_obj.allowed_roles_json)
    nar = case_obj.sar_narrative_json or {}
    ver = nar.get("verification") or {}
    claims = nar.get("claims") or []
    txn_ids = [
        e
        for c in claims
        for e in (c.get("evidence_ids") or [])
        if str(e).startswith(("TXN_", "ING_", "API_", "IBM_"))
    ]
    docs = db.query(DigitalEvidence).filter(DigitalEvidence.case_id == case_id).all()
    return {
        "found": True,
        "case_id": case_obj.case_id,
        "title": case_obj.title or case_obj.subject_name or case_obj.case_id,
        "status": case_obj.status,
        "filing_decision": case_obj.filing_decision or "PENDING",
        "filing_tier": case_obj.filing_tier,
        "risk_score": case_obj.final_risk_score,
        "risk_band": case_obj.final_risk_band,
        "verified_claims": ver.get("verified_claims", 0),
        "total_claims": ver.get("total_claims", 0),
        "approval_status": ver.get("approval_status"),
        "subject_accounts": nar.get("subject_accounts") or [],
        "documents_count": len(docs),
        "supporting_txn_ids": list(dict.fromkeys(txn_ids))[:20],
        "supporting_accounts": list(nar.get("subject_accounts") or []),
    }


def tool_account_risk(db: Session, user: UserContext, account_id: str) -> Dict[str, Any]:
    try:
        r = score_account_risk(db, account_id)
    except ValueError as exc:
        return {"found": False, "error": str(exc)}
    txns = []
    for ind in r.get("indicators", []):
        if ind.get("triggered"):
            txns.extend(ind.get("supporting_txn_ids") or [])
    return {
        "found": True,
        "account_id": account_id,
        "risk_score": r["risk_score"],
        "risk_category": r["risk_category"],
        "confidence": r["confidence"],
        "explanation": r["explanation"],
        "supporting_txn_ids": list(dict.fromkeys(txns))[:15],
        "supporting_accounts": [account_id],
        "uncertainty": r.get("governance_notice"),
    }


TOOL_REGISTRY: Dict[str, Callable[..., Dict[str, Any]]] = {
    "ledger_query": tool_ledger_query,
    "baseline_45d": tool_baseline_45d,
    "fund_flow_trace": tool_fund_flow_trace,
    "cycle_detection": tool_cycle_detection,
    "kyc_lookup": tool_kyc_lookup,
    "watchlist_screening": tool_watchlist_screening,
    "linked_cases": tool_linked_cases,
    "case_summary": tool_case_summary,
    "account_risk": tool_account_risk,
}


def execute_tool(
    db: Session,
    user: UserContext,
    tool_name: str,
    arguments: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Safely invoke a registered investigation tool by name with validated kwargs."""
    fn = TOOL_REGISTRY.get(tool_name)
    if not fn:
        return {"found": False, "error": f"Unknown tool '{tool_name}'."}
    args = dict(arguments or {})
    try:
        return fn(db, user, **args)
    except TypeError as exc:
        return {"found": False, "error": f"Invalid arguments for tool '{tool_name}': {exc}"}
    except Exception as exc:
        return {"found": False, "error": f"Tool '{tool_name}' error: {exc}"}
