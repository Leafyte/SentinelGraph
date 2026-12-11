"""Phase 6 tests: LLM fact-sheet claim filtering drops unverifiable claims, FIU-IND STR structure,
and unchanged deterministic fact_checker still blocks any LLM-invented number.
"""
import json

from app.agents.fact_checker import fact_check_report
from app.agents.fact_sheet import propose_and_filter_llm_claims
from app.config import Settings
from app.db.models import Transaction
from app.db.session import SessionLocal, init_db
from app.services.llm import LLMService


def test_llm_proposed_unverifiable_claims_are_dropped_and_verified_claims_kept():
    init_db()
    db = SessionLocal()
    try:
        txn = db.query(Transaction).first()
        assert txn is not None
        real_id = txn.txn_id
    finally:
        db.close()

    def proposing_transport(messages, temp, max_tok):
        return json.dumps({
            "claims": [
                # Valid claim matching real DB row (count == 1)
                {
                    "claim_id": "C_LLM_GOOD",
                    "category": "WHAT",
                    "text": f"The ledger records 1 transaction ({real_id}).",
                    "evidence_ids": [real_id],
                    "assertions": [{"metric": "txn_count", "op": "==", "value": 1}],
                },
                # Hallucinated claim with fabricated record ID and wrong total -> MUST be dropped!
                {
                    "claim_id": "C_LLM_FAKE",
                    "category": "WHAT",
                    "text": "The subject moved ₹99,99,999 across 42 offshore accounts.",
                    "evidence_ids": ["TXN_DOES_NOT_EXIST_999"],
                    "assertions": [{"metric": "count", "op": "==", "value": 42}],
                },
            ]
        }), {"prompt_tokens": 60, "completion_tokens": 40, "total_tokens": 100}

    cfg = Settings(LLM_PROVIDER="groq", LLM_API_KEY="test-key", USE_MOCK_LLM=False)
    svc = LLMService(cfg=cfg, transport_fn=proposing_transport)

    accepted, dropped, mode = propose_and_filter_llm_claims([], {"llm_calls": []}, llm=svc)
    assert mode == "llm+verified"
    assert dropped == 1
    assert len(accepted) == 1
    assert accepted[0]["claim_id"] == "C_LLM_GOOD"


def test_fact_checker_still_blocks_llm_invented_number_in_drafted_str():
    """If an LLM injects an invented number into a rewritten claim, fact_checker MUST block sign-off."""
    init_db()
    db = SessionLocal()
    try:
        txn = db.query(Transaction).first()
        assert txn is not None
        real_id = txn.txn_id
    finally:
        db.close()

    # Claim has valid assertion count==1, but LLM snuck an unbacked number "98765" into text
    report = {
        "report_type": "STR_DRAFT",
        "subject_name": "Test Subject",
        "subject_accounts": ["ACC_0001"],
        "window_label": "last 24 hours",
        "filing_decision": {"decision": "FILE_STR", "tier": "TIER_1_URGENT", "reasons": ["Mule"]},
        "grounds_of_suspicion": [{"code": "RAPID_PASS_THROUGH", "description": "Pass through"}],
        "modus_operandi": "Funds moved rapidly through account.",
        "claims": [
            {
                "claim_id": "C_INVENTED_NUM",
                "category": "WHAT",
                "text": "1 transaction was linked to 98765 offshore shells.",
                "evidence_ids": [real_id],
                "assertions": [{"metric": "count", "op": "==", "value": 1}],
            }
        ],
    }
    _, ver = fact_check_report(report)
    assert ver["approval_status"] == "BLOCKED_UNVERIFIED_CLAIMS"
    assert ver["unverified_claims"] == 1
