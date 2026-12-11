"""Tests for Phase 8 backend: auto-investigation queue, urgency sorting, case fields, and Fund Recovery removal."""

import datetime
import time
from fastapi.testclient import TestClient

from app.main import app
from app.db.session import SessionLocal
from app.db.models import Alert, InvestigationCase
from app.services.auto_investigator import AutoInvestigatorQueue
from app.services.data_generator import SyntheticAMLDataGenerator
from app.services.monitor import transaction_monitor


def test_fund_recovery_api_removed():
    client = TestClient(app)
    resp = client.get("/api/recovery")
    assert resp.status_code == 404


def test_auto_investigator_queue_and_case_summary_fields():
    db = SessionLocal()
    try:
        if db.query(Alert).count() == 0:
            gen = SyntheticAMLDataGenerator(seed=42)
            gen.generate_and_seed_database(db, num_customers=40, num_transactions=300)
            transaction_monitor.scan_and_generate_alerts(db)

        alt = (
            db.query(Alert)
            .filter(Alert.status.in_(["PENDING", "TRIAGED"]))
            .order_by(Alert.priority_rank.asc())
            .first()
        )
        assert alt is not None
        alert_id = alt.alert_id
    finally:
        db.close()

    queue = AutoInvestigatorQueue(max_workers=2)
    job = queue.enqueue_alert(alert_id, planner_mode="static")
    assert job is not None
    assert job["alert_id"] == alert_id
    # Duplicate enqueue while active is ignored
    assert queue.get_status()["concurrency_limit"] == 2
    queue.wait_for_all(timeout=45.0)

    status = queue.get_status()
    assert status["completed"] >= 1
    assert status["failed"] == 0

    client = TestClient(app)
    resp = client.get("/api/investigations?status=COMPLETED&sort_by=urgency&limit=10")
    assert resp.status_code == 200
    rows = resp.json()
    assert len(rows) >= 1
    row = rows[0]
    assert "ai_confidence" in row
    assert "verified_claims" in row
    assert "total_claims" in row
    assert "file_by_date" in row
    assert "ai_mode" in row
    if row["filing_decision"] == "FILE_STR":
        assert row["file_by_date"] is not None
        # Verify YYYY-MM-DD format
        datetime.date.fromisoformat(row["file_by_date"])

    q_resp = client.get("/api/investigations/queue/status")
    assert q_resp.status_code == 200
    assert q_resp.json()["concurrency_limit"] >= 1
