"""Phase 2 tests: LLM + tool-calling assistant, tool budget enforcement, and no-evidence 'I don't know' guard."""
import json

from app.config import Settings
from app.db.models import Account
from app.db.session import SessionLocal, init_db
from app.security import UserContext
from app.services.assistant import answer_investigation_question
from app.services.llm import LLMService


def test_assistant_llm_tool_calling_loop_and_budget_enforcement():
    init_db()
    db = SessionLocal()
    try:
        acc = db.query(Account).first()
        assert acc is not None
        acc_id = acc.account_id
        user = UserContext(user_id="tester", role="INVESTIGATOR")

        # 1. LLM calls ledger_query then returns final_answer citing the tool result
        step_counter = {"n": 0}

        def two_step_transport(messages, temp, max_tok):
            step_counter["n"] += 1
            if step_counter["n"] == 1:
                return json.dumps({
                    "action": "call_tool",
                    "tool_name": "ledger_query",
                    "arguments": {"account_id": "ACC_A", "limit": 5},
                }), {"prompt_tokens": 50, "completion_tokens": 20, "total_tokens": 70}
            return json.dumps({
                "action": "final_answer",
                "answer": "Based on ledger_query, ACC_A has verified transaction history on file.",
                "uncertainty_notes": ["Verify counterparty invoices manually."],
            }), {"prompt_tokens": 80, "completion_tokens": 30, "total_tokens": 110}

        cfg = Settings(LLM_PROVIDER="groq", LLM_API_KEY="test-key", USE_MOCK_LLM=False)
        svc = LLMService(cfg=cfg, transport_fn=two_step_transport)

        res = answer_investigation_question(
            db, f"Summarize transactions for {acc_id}", user=user, llm=svc, max_steps=4
        )
        assert res["mode"] == "llm"
        assert len(res["tools_executed"]) == 1
        assert res["tools_executed"][0].startswith("ledger_query(")
        assert acc_id in res["answer"]

        # 2. Tool budget enforcement: even if LLM keeps requesting tools, stops at max_steps=2
        def endless_tool_transport(messages, temp, max_tok):
            return json.dumps({
                "action": "call_tool",
                "tool_name": "kyc_lookup",
                "arguments": {"account_id": "ACC_A"},
            }), {"prompt_tokens": 40, "completion_tokens": 15, "total_tokens": 55}

        svc2 = LLMService(cfg=cfg, transport_fn=endless_tool_transport)
        res2 = answer_investigation_question(
            db, f"Check KYC for {acc_id}", user=user, llm=svc2, max_steps=2
        )
        assert len(res2["tools_executed"]) <= 2

        # 3. Unknown entity -> no tool returns evidence -> assistant explicitly says it doesn't know
        res3 = answer_investigation_question(
            db, "What happened on ACC_NONEXISTENT_999999?", user=user
        )
        assert "do not know" in res3["answer"].lower()
        assert res3["mode"] == "fallback"
    finally:
        db.close()
