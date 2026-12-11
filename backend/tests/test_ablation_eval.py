"""Phase 9 tests: 4-stage ablation evaluation on identical held-out alerts."""

from app.db.session import SessionLocal
from app.db.models import Alert
from app.services.data_generator import SyntheticAMLDataGenerator
from app.services.monitor import transaction_monitor
from app.utils.evaluation_runner import evaluation_runner


def test_four_stage_ablation_runs_on_same_held_out_alerts():
    db = SessionLocal()
    try:
        if db.query(Alert).count() == 0:
            SyntheticAMLDataGenerator(seed=42).generate_and_seed_database(
                db, num_customers=80, num_transactions=700
            )
            transaction_monitor.scan_and_generate_alerts(db)

        res = evaluation_runner.run_ablation_evaluation(
            db, split_type="TEST", seed=42, max_cases=12
        )
        assert len(res["stages"]) == 4
        modes = [s["mode"] for s in res["stages"]]
        assert modes == [
            "rules_only",
            "ml_no_llm",
            "full_ai_no_gate",
            "full_ai_with_fact_checker",
        ]
        # Same held-out alert count across all 4 stages
        counts = {s["cases_evaluated"] for s in res["stages"]}
        assert len(counts) == 1
        assert res["cases_per_stage"] > 0

        stage_no_gate = res["stages"][2]
        stage_with_gate = res["stages"][3]
        assert stage_no_gate["hallucination_catch_rate"] == 0.0
        assert stage_with_gate["corrupted_claims_tested"] > 0
        assert stage_with_gate["hallucination_catch_rate"] == 1.0
    finally:
        db.close()
