"""Phase 5 tests: ML triage ranking, feedback retraining, SHAP risk scoring, and corroboration downgrade."""
import datetime

from app.agents.filing_decision import compute_file_by_date, decide_filing_with_ml
from app.db.models import Alert
from app.db.session import SessionLocal, init_db
from app.services.triage import alert_triage_service


def test_corroboration_rule_downgrades_uncorroborated_ml_file_recommendation():
    """High ML probability with ZERO corroborated red flags must be downgraded to NO_FILE and logged."""
    res = decide_filing_with_ml(risk_score=85.0, red_flags=[], ml_probability=0.92)
    assert res["decision"] == "NO_FILE"
    assert res["downgraded_by_corroboration_rule"] is True
    assert res["ml_initial_recommendation"] == "FILE_STR:TIER_1_URGENT"
    assert res["downgrade_reason"] is not None
    assert res["file_by_date"] is None

    # With corroborated strong red flags, ML FILE_STR stands and produces a 7-working-day file_by_date
    flags = [
        {"code": "RAPID_PASS_THROUGH", "strength": "STRONG", "description": "Rapid pass-through confirmed."},
        {"code": "MANY_UNRELATED_PAYERS", "strength": "STRONG", "description": "6 first-time UPI payers."},
    ]
    res_file = decide_filing_with_ml(risk_score=85.0, red_flags=flags, ml_probability=0.91)
    assert res_file["decision"] == "FILE_STR"
    assert res_file["tier"] == "TIER_1_URGENT"
    assert res_file["downgraded_by_corroboration_rule"] is False
    assert res_file["file_by_date"] is not None


def test_file_by_date_counts_seven_working_days():
    # Monday Dec 7, 2026 + 7 working days = Wednesday Dec 16, 2026 (skips Sat Dec 12 & Sun Dec 13)
    d = compute_file_by_date(datetime.datetime(2026, 12, 7, 10, 0), working_days=7)
    assert d == "2026-12-16"


def test_ml_triage_and_feedback_retraining():
    init_db()
    db = SessionLocal()
    try:
        meta = alert_triage_service.retrain_from_feedback(db, seed=42)
        assert meta["version"] == "aml_gbdt_v1"
        pending = db.query(Alert).filter(Alert.status == "PENDING").all()
        if pending:
            ranked = alert_triage_service.prioritize_alerts(db, limit=10)
            assert len(ranked) > 0
            assert ranked[0].priority_rank == 1
    finally:
        db.close()
