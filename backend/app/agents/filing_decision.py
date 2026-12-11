"""
Filing Decision Agent (deterministic, no LLM).

Answers the question the vendors skip: *should* this alert become an STR to FIU-IND?
  * FILE_STR  → with a severity tier so FIU-IND / the Principal Officer can prioritise
  * NO_FILE   → with a documented closure memo (a non-filing decision must be recorded
                as carefully as a filing decision)

Inputs: the deterministic risk score and the evidence-linked red flags from the fact sheet.
"""
import time
import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

from app.agents.state import InvestigationState
from app.agents.fact_sheet import build_fact_sheet
from app.services.llm import llm_service, wrap_untrusted_data


class FilingNarrativeSchema(BaseModel):
    grounds_summary: str = Field(min_length=5)
    recommended_action: str = Field(min_length=5)


def compute_file_by_date(from_dt: Optional[datetime.datetime] = None, working_days: int = 7) -> str:
    """Compute statutory FIU-IND 'file by' date: 7 working days (Mon–Fri) from AI conclusion."""
    cur = (from_dt or datetime.datetime.utcnow()).date()
    added = 0
    while added < working_days:
        cur += datetime.timedelta(days=1)
        if cur.weekday() < 5:
            added += 1
    return cur.isoformat()

# Policy thresholds — kept here so a compliance team can read and change them.
FILE_SCORE_THRESHOLD = 60.0      # HIGH / CRITICAL risk band (used for tiering)
STRONG_ALONE_SCORE = 75.0        # one strong red flag is enough only with a high risk score
TIER1_SCORE_THRESHOLD = 80.0


# Short plain-English names for red flags, used in analyst-facing reasons.
FLAG_PLAIN = {
    "RAPID_PASS_THROUGH": "money passed straight through the account",
    "MANY_UNRELATED_PAYERS": "many first-time payers in one day",
    "CASH_BELOW_PAN_THRESHOLD": "cash deposits kept just under ₹50,000",
    "SPLIT_PAYMENTS_SAME_BENEFICIARY": "repeated split payments to one person",
    "HIGH_VELOCITY": "a quick burst of transactions",
    "BEHAVIOUR_OUTLIER": "activity unusual for this account",
    "ONWARD_LAYERING": "the next account passed the money on too",
    "DORMANT_ACCOUNT_ACTIVATED": "a quiet account suddenly became busy",
    "NEW_ACCOUNT_HIGH_ACTIVITY": "a new account moving money for others",
    "PERSONAL_ACCOUNT_COLLECTION": "a personal account collecting from many people",
    "CIRCULAR_FLOW": "money going round in a circle",
    "REPEAT_ALERTS": "earlier alerts on the same account",
    "PEP_MATCH": "a politically exposed person",
    "SANCTIONS_MATCH": "a sanctions-list match",
}


def plain(code: str) -> str:
    return FLAG_PLAIN.get(code, code.replace("_", " ").lower())


def decide_filing(risk_score: float, red_flags: List[Dict[str, Any]]) -> Dict[str, Any]:
    strong = [f for f in red_flags if f.get("strength") == "STRONG"]
    codes = {f["code"] for f in red_flags}

    moderate = [f for f in red_flags if f.get("strength") != "STRONG"]
    # Grounds of suspicion must rest on evidence, not on the score alone:
    #   two strong flags, or one strong flag corroborated by a moderate one, or one strong flag
    #   with a high risk score. Moderate flags alone (velocity, PEP, repeat alerts) never file.
    file_str = (
        "SANCTIONS_MATCH" in codes
        or len(strong) >= 2
        or (len(strong) == 1 and len(moderate) >= 1)
        or (len(strong) == 1 and risk_score >= STRONG_ALONE_SCORE)
    )

    if not file_str:
        reasons = []
        if not red_flags:
            reasons.append("No suspicious pattern was confirmed in the transactions around this alert.")
        else:
            found = "; ".join(plain(f["code"]) for f in red_flags)
            reasons.append(f"Only weaker signs were found ({found}).")
        if not strong:
            reasons.append("None of the strong warning signs (money passed straight through, many first-time "
                           "payers, cash just under ₹50,000, split payments) is present.")
        elif risk_score < STRONG_ALONE_SCORE:
            reasons.append("One warning sign on its own, with nothing to back it up, fits normal activity too — "
                           "for example a shop or friends splitting rent.")
        return {
            "decision": "NO_FILE",
            "tier": None,
            "reasons": reasons,
            "recommended_action": "Close the alert with this memo on file and continue routine monitoring. "
                                  "Re-open automatically if a new alert is raised on the same account.",
        }

    live_mule = {"RAPID_PASS_THROUGH", "MANY_UNRELATED_PAYERS"} <= codes
    if "SANCTIONS_MATCH" in codes or risk_score >= TIER1_SCORE_THRESHOLD or live_mule:
        tier = "TIER_1_URGENT"
        action = ("File the STR without delay and consider an immediate debit freeze/lien so "
                  "remaining funds can be traced back to victims.")
    elif risk_score >= FILE_SCORE_THRESHOLD or len(strong) >= 2:
        tier = "TIER_2_PRIORITY"
        action = "File the STR within the statutory timeline and place the account under enhanced monitoring."
    else:
        tier = "TIER_3_ROUTINE"
        action = "File the STR within the statutory timeline."

    reasons = [f"{f['code']}: {f['description']}" for f in red_flags]
    return {"decision": "FILE_STR", "tier": tier, "reasons": reasons, "recommended_action": action}


def decide_filing_with_ml(
    risk_score: float,
    red_flags: List[Dict[str, Any]],
    ml_probability: Optional[float] = None,
) -> Dict[str, Any]:
    """ML recommends FILE_STR (Tier 1/2/3) or NO_FILE with confidence; existing corroborated-red-flag
    rule acts as a safety check that can DOWNGRADE an uncorroborated ML FILE_STR recommendation.
    """
    rule_res = decide_filing(risk_score, red_flags)

    if ml_probability is None:
        return {
            **rule_res,
            "ai_confidence": round(min(0.95, max(0.50, risk_score / 100.0)), 3),
            "ml_initial_recommendation": None,
            "downgraded_by_corroboration_rule": False,
            "downgrade_reason": None,
            "decision_mode": "fallback",
            "file_by_date": compute_file_by_date() if rule_res["decision"] == "FILE_STR" else None,
        }

    prob = max(0.0, min(1.0, float(ml_probability)))
    if prob >= 0.80:
        ml_rec, ml_tier = "FILE_STR", "TIER_1_URGENT"
    elif prob >= 0.60:
        ml_rec, ml_tier = "FILE_STR", "TIER_2_PRIORITY"
    elif prob >= 0.45:
        ml_rec, ml_tier = "FILE_STR", "TIER_3_ROUTINE"
    else:
        ml_rec, ml_tier = "NO_FILE", None

    # Corroboration check: a score/probability alone is NEVER enough to file an STR.
    if ml_rec == "FILE_STR" and rule_res["decision"] == "NO_FILE":
        downgrade_note = (
            f"ML model recommended {ml_rec} ({ml_tier}, confidence {prob:.0%}), but the corroborated-red-flags "
            f"policy downgraded it to NO_FILE because no corroborated evidence-linked red flags were confirmed."
        )
        return {
            **rule_res,
            "reasons": [downgrade_note] + list(rule_res.get("reasons") or []),
            "ai_confidence": round(1.0 - prob, 3),
            "ml_probability": round(prob, 4),
            "ml_initial_recommendation": f"{ml_rec}:{ml_tier}",
            "downgraded_by_corroboration_rule": True,
            "downgrade_reason": downgrade_note,
            "decision_mode": "ml+corroboration_downgrade",
            "file_by_date": None,
        }

    # Both agree on FILE_STR or rule confirmed strong evidence (e.g. sanctions / live mule)
    if rule_res["decision"] == "FILE_STR":
        final_tier = rule_res["tier"]
        if ml_tier == "TIER_1_URGENT":
            final_tier = "TIER_1_URGENT"
        return {
            **rule_res,
            "tier": final_tier,
            "ai_confidence": round(max(prob, 0.65), 3),
            "ml_probability": round(prob, 4),
            "ml_initial_recommendation": f"{ml_rec}:{ml_tier}" if ml_tier else ml_rec,
            "downgraded_by_corroboration_rule": False,
            "downgrade_reason": None,
            "decision_mode": "ml",
            "file_by_date": compute_file_by_date(),
        }

    return {
        **rule_res,
        "ai_confidence": round(max(0.55, 1.0 - prob), 3),
        "ml_probability": round(prob, 4),
        "ml_initial_recommendation": ml_rec,
        "downgraded_by_corroboration_rule": False,
        "downgrade_reason": None,
        "decision_mode": "ml",
        "file_by_date": None,
    }


def filing_decision_node(state: InvestigationState) -> InvestigationState:
    t0 = time.time()
    fact_sheet = build_fact_sheet(state)
    risk = state.get("risk_evaluation", {})
    score = float(risk.get("final_risk_score", 0.0))
    ml_prob = None if state.get("rules_only_mode") else risk.get("ml_probability")

    decision = decide_filing_with_ml(score, fact_sheet["red_flags"], ml_probability=ml_prob)
    decision["risk_score"] = score
    decision["red_flags"] = fact_sheet["red_flags"]

    # Optional LLM narrative polish for grounds of suspicion / closure memo (no numbers invented)
    if not state.get("no_llm_mode") and not llm_service.is_mock:
        narrative, rec = llm_service.complete_structured(
            step="filing_decision",
            system_prompt=(
                "You are a compliance officer writing a concise 2-sentence grounds-of-suspicion or closure memo "
                "summary for FIU-IND. Do NOT invent any numbers, dates, or transaction IDs."
            ),
            user_prompt=(
                f"Decision: {decision['decision']} (tier={decision.get('tier')})\n"
                f"{wrap_untrusted_data('REASONS', decision.get('reasons') or [])}\n"
                'Respond in JSON: {"grounds_summary":"...","recommended_action":"..."}'
            ),
            response_model=FilingNarrativeSchema,
            fallback_fn=lambda: {
                "grounds_summary": "; ".join(decision.get("reasons") or [])[:300] or "No grounds recorded.",
                "recommended_action": decision.get("recommended_action") or "Review case.",
            },
            audit_trail=state.setdefault("llm_calls", []),
        )
        if rec["mode"] in {"llm", "cached"}:
            decision["grounds_summary"] = narrative["grounds_summary"]
            decision["narrative_mode"] = rec["mode"]
        else:
            decision["narrative_mode"] = "fallback"
    else:
        decision["narrative_mode"] = "fallback"

    state["fact_sheet"] = fact_sheet
    state["filing_decision"] = decision

    label = decision["decision"] + (f" ({decision['tier']})" if decision["tier"] else "")
    state["agent_trail"].append({
        "agent_name": f"FilingDecisionAgent ({decision.get('decision_mode', 'fallback')})",
        "action": "FILING_DECISION_MADE",
        "status": "COMPLETED",
        "duration_ms": round((time.time() - t0) * 1000, 2),
        "summary": (
            f"Decision: {label} (conf {decision.get('ai_confidence', 0):.0%}). "
            f"{len(fact_sheet['red_flags'])} evidence-backed red flag(s); risk score {score:.1f}."
            + (" [Downgraded by corroboration rule]" if decision.get("downgraded_by_corroboration_rule") else "")
        ),
        "details": decision,
        "timestamp": datetime.datetime.utcnow().isoformat(),
    })
    return state
