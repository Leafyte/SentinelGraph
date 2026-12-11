import time
import datetime
from typing import Dict, Any, Tuple
from app.agents.state import InvestigationState
from app.config import settings


def compute_deterministic_risk_score(
    alert_raw_score: float,
    graph_data: Dict[str, Any],
    behavior_data: Dict[str, Any],
    intel_data: Dict[str, Any],
    doc_data: Dict[str, Any]
) -> Tuple[float, str, str, str, Dict[str, float]]:
    """
    Deterministic Python Risk Assignment Engine.
    Strictly mathematical, auditable, and rule-bounded (Zero LLM hallucinations).
    """
    # 1. Raw Alert Signal (0 - 100)
    s_raw = min(100.0, max(0.0, float(alert_raw_score)))

    # 2. Graph Risk Component (0 - 100)
    hr_hops = graph_data.get("high_risk_connections_count", 0)
    has_cycles = 1.0 if graph_data.get("has_cycles", False) else 0.0
    deg_cent = min(1.0, float(graph_data.get("degree_centrality", 0.0)) * 5)
    s_graph = min(100.0, (hr_hops * 35.0) + (has_cycles * 25.0) + (deg_cent * 20.0))

    # 3. Behavioral Anomaly Component (0 - 100)
    vel_z = max(0.0, float(behavior_data.get("velocity_z_score", 0.0)))
    amt_z = max(0.0, float(behavior_data.get("amount_z_score", 0.0)))
    out_ratio = max(0.0, min(1.0, float(behavior_data.get("outbound_ratio", 0.5))))
    s_behavior = min(100.0, (vel_z * 15.0) + (amt_z * 12.0) + (out_ratio * 30.0))

    # 4. External Intelligence Component (0 - 100)
    s_intel = min(100.0, float(intel_data.get("intelligence_risk_score", 0.0)))

    # 5. Document Risk Component (0 - 100)
    s_doc = min(100.0, float(doc_data.get("document_risk_score", 15.0)))

    # Multi-Factor Weighted Combination
    # Weights: Raw Alert (25%), Graph (25%), Behavior (20%), Intel (20%), Docs (10%)
    w_raw = 0.25
    w_graph = 0.25
    w_behavior = 0.20
    w_intel = 0.20
    w_doc = 0.10

    weighted_score = (
        (w_raw * s_raw) +
        (w_graph * s_graph) +
        (w_behavior * s_behavior) +
        (w_intel * s_intel) +
        (w_doc * s_doc)
    )

    final_score = round(min(100.0, max(0.0, weighted_score)), 1)

    # Risk Band Assignment
    if final_score <= settings.RISK_BAND_LOW_MAX:
        band = "LOW"
    elif final_score <= settings.RISK_BAND_MEDIUM_MAX:
        band = "MEDIUM"
    elif final_score <= settings.RISK_BAND_HIGH_MAX:
        band = "HIGH"
    else:
        band = "CRITICAL"

    # Decision Policy Assignment
    if final_score <= settings.DECISION_ALLOW_MAX:
        decision = "ALLOW"
    elif final_score <= settings.DECISION_REVIEW_MAX:
        decision = "REVIEW"
    else:
        decision = "BLOCK"

    rationale = (
        f"Deterministic risk evaluation computed composite score of {final_score:.1f}/100 ({band}) "
        f"via weighted features: Raw Alert ({s_raw:.1f} × {w_raw}), Graph Network ({s_graph:.1f} × {w_graph}), "
        f"Behavioral Outlier ({s_behavior:.1f} × {w_behavior}), Watchlist Intel ({s_intel:.1f} × {w_intel}), "
        f"KYC Document Flags ({s_doc:.1f} × {w_doc}). Recommended policy action: {decision}."
    )

    breakdown = {
        "raw_alert_score": round(s_raw, 1),
        "graph_risk_score": round(s_graph, 1),
        "behavior_risk_score": round(s_behavior, 1),
        "intel_risk_score": round(s_intel, 1),
        "doc_risk_score": round(s_doc, 1)
    }

    return final_score, band, decision, rationale, breakdown


def risk_scoring_node(state: InvestigationState) -> InvestigationState:
    t0 = time.time()
    alert = state.get("alert_data", {})
    graph = state.get("graph_data", {})
    behavior = state.get("behavior_data", {})
    intel = state.get("intelligence_data", {})
    doc = state.get("document_data", {})
    evidence = state.get("evidence_data", {})

    raw_score = alert.get("raw_score", 50.0)
    det_score, band, decision, rationale, breakdown = compute_deterministic_risk_score(
        raw_score, graph, behavior, intel, doc
    )

    # Phase 5: Supervised ML probability + Top-5 SHAP plain-English reasons
    ml_pred: Dict[str, Any] = {"available": False, "mode": "fallback", "top_reasons": []}
    subj_accs = evidence.get("account_ids") or ([alert.get("entity_id")] if alert.get("entity_type") == "ACCOUNT" else [])
    if subj_accs and not state.get("rules_only_mode", False):
        try:
            from app.db.session import SessionLocal
            from app.services.ml_models import aml_model_registry
            db = SessionLocal()
            try:
                ml_pred = aml_model_registry.predict_account(db, subj_accs[0])
            finally:
                db.close()
        except Exception:
            ml_pred = {"available": False, "mode": "fallback", "top_reasons": []}

    if ml_pred.get("available"):
        score = float(ml_pred["score_0_100"])
        if score <= settings.RISK_BAND_LOW_MAX:
            band = "LOW"
        elif score <= settings.RISK_BAND_MEDIUM_MAX:
            band = "MEDIUM"
        elif score <= settings.RISK_BAND_HIGH_MAX:
            band = "HIGH"
        else:
            band = "CRITICAL"
        decision = "ALLOW" if score <= settings.DECISION_ALLOW_MAX else ("REVIEW" if score <= settings.DECISION_REVIEW_MAX else "BLOCK")
        top_txt = "; ".join(r["plain_english"] for r in ml_pred.get("top_reasons", [])[:3])
        rationale = (
            f"ML risk model ({ml_pred.get('model_version')}) predicted {score:.1f}/100 ({band}, "
            f"probability {ml_pred.get('probability', 0.0):.2f}). Top SHAP drivers: {top_txt}"
        )
        score_mode = ml_pred.get("mode", "ml")
    else:
        score = det_score
        score_mode = "fallback"

    risk_evaluation = {
        "final_risk_score": score,
        "final_risk_band": band,
        "final_decision": decision,
        "decision_rationale": rationale,
        "feature_score_breakdown": breakdown,
        "deterministic_baseline_score": det_score,
        "ml_probability": ml_pred.get("probability") if ml_pred.get("available") else None,
        "ml_model_version": ml_pred.get("model_version") if ml_pred.get("available") else None,
        "shap_top_reasons": ml_pred.get("top_reasons", []),
        "mode": score_mode,
        "is_deterministic": not bool(ml_pred.get("available")),
    }

    duration_ms = round((time.time() - t0) * 1000, 2)
    step_record = {
        "agent_name": f"RiskAssignmentAgent ({score_mode})",
        "action": "RISK_CALCULATED",
        "status": "COMPLETED",
        "duration_ms": duration_ms,
        "summary": f"Calculated risk score: {score:.1f}/100 [{band}] ({score_mode}) -> Action: {decision}.",
        "details": risk_evaluation,
        "timestamp": datetime.datetime.utcnow().isoformat()
    }

    state["risk_evaluation"] = risk_evaluation
    state["agent_trail"].append(step_record)
    return state
