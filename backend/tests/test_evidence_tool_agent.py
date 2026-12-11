"""Phase 3 tests: Evidence tool-calling agent, strict step budget enforcement, and logged tool calls."""
import json

from app.agents.subagents.tool_agent import evidence_tool_agent_node
from app.config import Settings
from app.db.models import Account
from app.db.session import SessionLocal, init_db
from app.services.llm import LLMService


def test_evidence_tool_agent_enforces_step_budget_and_logs_every_call():
    init_db()
    db = SessionLocal()
    try:
        acc = db.query(Account).first()
        assert acc is not None
        acc_id = acc.account_id
    finally:
        db.close()

    # Transport that keeps asking for tools forever — budget=3 must cap tool calls at 3
    def greedy_transport(messages, temp, max_tok):
        return json.dumps({
            "action": "call_tool",
            "tool_name": "ledger_query",
            "arguments": {"account_id": "ACC_A", "limit": 5},
            "rationale": "Inspect more ledger entries.",
        }), {"prompt_tokens": 60, "completion_tokens": 20, "total_tokens": 80}

    cfg = Settings(LLM_PROVIDER="groq", LLM_API_KEY="test-key", LLM_CACHE_ENABLED=False, USE_MOCK_LLM=False)
    svc = LLMService(cfg=cfg, transport_fn=greedy_transport)

    state = {
        "case_id": "CASE_BUDGET_TEST",
        "alert_id": "ALT_BUDGET",
        "alert_data": {"alert_type": "UPI_MULE_CHAIN", "severity": "HIGH", "entity_type": "ACCOUNT", "entity_id": acc_id},
        "customer_data": {"full_name": "Test Customer"},
        "plan": {"primary_objective": "Investigate mule pattern"},
        "hypotheses": [{"hypothesis_id": "H1", "title": "Mule"}],
        "evidence_data": {"account_ids": [acc_id]},
        "agent_trail": [],
        "llm_calls": [],
    }

    out = evidence_tool_agent_node(state, llm=svc, max_steps=3)
    ta = out["evidence_data"]["tool_agent"]
    assert ta["mode"] == "llm"
    assert ta["max_step_budget"] == 3
    assert ta["steps_used"] == 3
    assert len(ta["tool_calls"]) == 3
    assert len(out["llm_calls"]) >= 3
    assert any(s["action"] == "TOOL_EVIDENCE_GATHERED" for s in out["agent_trail"])
