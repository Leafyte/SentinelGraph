"""End-to-end API, RBAC, Audit Chain, Validation Fixture & VERIFY Lifecycle tests."""
import io
import uuid

import pytest
from fastapi.testclient import TestClient

from app.db.models import Account, AuditLog, DetectEvaluation, InvestigationCase, VerificationReview
from app.db.session import SessionLocal, init_db
from app.main import app
from app.services.detect_engine import ACTIVE_LEDGER_SCOPE, VALIDATION_DATASET_SCOPE
from app.services.detect_validation_fixtures import EXPECTED_SCENARIO_SCORES


@pytest.fixture(scope="module")
def client():
    init_db()
    return TestClient(app)


INV_HEADERS = {"X-User-Id": "Rohan Deshmukh (SB-AML-2189)", "X-User-Role": "SENIOR_INVESTIGATOR"}
RO_HEADERS = {"X-User-Id": "Ananya Iyer (SB-AUD-3014)", "X-User-Role": "READ_ONLY_REVIEWER"}


def test_validation_fixtures_scenarios_a_through_h_and_verify_demos(client):
    """Verify all 8 validation Scenarios A–H score exact expected points & never contaminate ACTIVE_LEDGER."""
    r = client.post("/api/detect/validation-fixtures/seed", headers=INV_HEADERS)
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["dataset_scope"] == VALIDATION_DATASET_SCOPE
    assert data["is_synthetic"] is True

    by_acc = {row["account_id"]: row for row in data["scenario_checks"]}
    for acc_id, spec in EXPECTED_SCENARIO_SCORES.items():
        assert acc_id in by_acc, f"Missing scenario {acc_id}"
        assert by_acc[acc_id]["actual_score"] == spec["expected_score"], (
            f"Scenario {spec['scenario']} ({acc_id}) expected {spec['expected_score']} got {by_acc[acc_id]['actual_score']}"
        )
        assert by_acc[acc_id]["actual_priority"] == spec["expected_priority"]
        assert by_acc[acc_id]["matched"] is True

    # Confirm 5 synthetic VERIFY demos seeded
    assert len(data["seeded_verification_reviews"]) == 5
    assessments = {x["assessment"] for x in data["seeded_verification_reviews"]}
    assert assessments == {
        "LEGITIMATE_ACTIVITY_SUPPORTED",
        "SUSPECTED_KNOWING_MULE_ACTIVITY",
        "SUSPECTED_UNWITTING_MULE_ACTIVITY",
        "SUSPECTED_ACCOUNT_COMPROMISE",
        "INSUFFICIENT_EVIDENCE",
    }

    # Verify DETECT summary & table endpoints for validation scope
    rs = client.get(f"/api/detect/summary?dataset_scope={VALIDATION_DATASET_SCOPE}", headers=INV_HEADERS)
    assert rs.status_code == 200
    summary = rs.json()
    assert summary["high_priority_accounts"] >= 2
    assert summary["medium_priority_accounts"] >= 2
    assert summary["dataset_coverage"]["complete_covered_ist_days"] >= 4

    ra = client.get(f"/api/detect/accounts?dataset_scope={VALIDATION_DATASET_SCOPE}&priority=HIGH", headers=INV_HEADERS)
    assert ra.status_code == 200
    high_ids = {it["account_id"] for it in ra.json()["items"]}
    assert "ACC_DV_SCEN_G_COMPLAINT_RAPID" in high_ids
    assert "ACC_DV_SCEN_H_ALL_FOUR" in high_ids

    # Confirm ACTIVE_LEDGER does NOT contain ACC_DV_* validation accounts
    r_act = client.get(f"/api/detect/accounts?dataset_scope={ACTIVE_LEDGER_SCOPE}&limit=200", headers=INV_HEADERS)
    assert r_act.status_code == 200
    active_ids = {it["account_id"] for it in r_act.json()["items"]}
    assert not any(a.startswith("ACC_DV_") for a in active_ids)


def test_verify_full_lifecycle_evidence_immutability_rbac_and_audit_chain(client):
    """Cover every VERIFY requirement: create, persist, duplicate guard, invalid ref rejection,
    evidence association, partial save, state transitions, decision validation, DETECT immutability,
    reopen with justification, read-only block, case access control, and SHA-256 audit chain integrity."""
    # Ensure validation fixtures exist
    r_seed = client.post("/api/detect/validation-fixtures/seed", headers=INV_HEADERS)
    assert r_seed.status_code == 200

    # Run fresh DETECT evaluation on Scenario G (Score 75 / HIGH) so we get a fresh evaluation_id
    r_eval = client.post(
        "/api/detect/evaluations",
        json={"dataset_scope": VALIDATION_DATASET_SCOPE, "account_ids": ["ACC_DV_SCEN_G_COMPLAINT_RAPID"]},
        headers=INV_HEADERS,
    )
    assert r_eval.status_code == 200, r_eval.text
    eval_item = r_eval.json()["evaluations"][0]
    eval_id = eval_item["evaluation_id"]
    assert eval_item["total_score"] == 75
    assert eval_item["priority_band"] == "HIGH"

    # GET /api/detect/evaluations/{evaluation_id}
    r_get_ev = client.get(f"/api/detect/evaluations/{eval_id}", headers=RO_HEADERS)
    assert r_get_ev.status_code == 200
    assert r_get_ev.json()["total_score"] == 75

    # Read-only reviewer CANNOT create a verification review or run DETECT evaluation
    assert client.post("/api/detect/evaluations", json={"dataset_scope": VALIDATION_DATASET_SCOPE}, headers=RO_HEADERS).status_code == 403
    assert client.post(
        "/api/verify/reviews",
        json={"account_id": "ACC_DV_SCEN_G_COMPLAINT_RAPID", "detect_evaluation_id": eval_id},
        headers=RO_HEADERS,
    ).status_code == 403

    # Create a manual InvestigationCase with role restriction to test case-level access control
    r_case = client.post(
        "/api/workspace/cases",
        json={
            "title": "VERIFY Linked Restricted Case",
            "priority": "HIGH",
            "subject_account_id": "ACC_DV_SCEN_G_COMPLAINT_RAPID",
            "allowed_roles": ["ADMINISTRATOR", "SENIOR_INVESTIGATOR"],
        },
        headers=INV_HEADERS,
    )
    assert r_case.status_code == 200, r_case.text
    case_id = r_case.json()["case_id"]

    # Create VERIFY review linked to evaluation & case
    r_create = client.post(
        "/api/verify/reviews",
        json={
            "account_id": "ACC_DV_SCEN_G_COMPLAINT_RAPID",
            "detect_evaluation_id": eval_id,
            "dataset_scope": VALIDATION_DATASET_SCOPE,
            "case_id": case_id,
            "initial_notes": "Initial review of Scenario G merchant activity.",
        },
        headers=INV_HEADERS,
    )
    assert r_create.status_code == 200, r_create.text
    ver = r_create.json()
    ver_id = ver["verification_id"]
    assert ver["workflow_status"] == "OPEN"
    assert ver["original_detect_score"] == 75
    assert ver["original_detect_priority"] == "HIGH"
    assert len(ver["evidence_checks"]) == 5
    assert ver["components"]["device_account_access"]["available"] is False
    assert "unavailable" in ver["components"]["device_account_access"]["notice"].lower()

    # Duplicate creation without get_or_create returns 409 Conflict
    r_dup = client.post(
        "/api/verify/reviews",
        json={"account_id": "ACC_DV_SCEN_G_COMPLAINT_RAPID", "detect_evaluation_id": eval_id, "case_id": case_id},
        headers=INV_HEADERS,
    )
    assert r_dup.status_code == 409

    # With get_or_create=True it safely returns the existing review
    r_idem = client.post(
        "/api/verify/reviews",
        json={
            "account_id": "ACC_DV_SCEN_G_COMPLAINT_RAPID",
            "detect_evaluation_id": eval_id,
            "case_id": case_id,
            "get_or_create": True,
        },
        headers=INV_HEADERS,
    )
    assert r_idem.status_code == 200
    assert r_idem.json()["verification_id"] == ver_id

    # Unauthorized case access: ANALYST role blocked by allowed_roles=['ADMINISTRATOR','SENIOR_INVESTIGATOR']
    analyst_headers = {"X-User-Id": "Analyst Bob", "X-User-Role": "ANALYST"}
    assert client.get(f"/api/verify/reviews/{ver_id}", headers=analyst_headers).status_code == 403
    # X-Allowed-Cases boundary blocks access to non-allowed case
    scoped_headers = {**INV_HEADERS, "X-Allowed-Cases": "CASE_OTHER_ONLY"}
    assert client.get(f"/api/verify/reviews/{ver_id}", headers=scoped_headers).status_code == 403

    # Reject invalid Evidence Vault reference
    r_bad_ev = client.post(
        f"/api/verify/reviews/{ver_id}/evidence",
        json={"evidence_id": "EVID_DOES_NOT_EXIST_999"},
        headers=INV_HEADERS,
    )
    assert r_bad_ev.status_code == 400

    # Reject secret/OTP storage in device_access_summary
    r_secret = client.patch(
        f"/api/verify/reviews/{ver_id}",
        json={"device_access_summary": {"available": True, "otp": "123456"}},
        headers=INV_HEADERS,
    )
    assert r_secret.status_code == 400

    # Upload real evidence document into Evidence Vault and associate with review
    files = {"file": ("merchant_invoice.txt", io.BytesIO(b"Invoice #INV-9901 INR 25000 electronics sale"), "text/plain")}
    r_up = client.post(
        "/api/evidence/upload",
        files=files,
        data={"case_id": case_id, "account_id": "ACC_DV_SCEN_G_COMPLAINT_RAPID", "description": "Invoice", "tags": "invoice"},
        headers=INV_HEADERS,
    )
    assert r_up.status_code == 200, r_up.text
    ev_doc_id = r_up.json()["evidence_id"]

    r_assoc = client.post(
        f"/api/verify/reviews/{ver_id}/evidence",
        json={
            "evidence_id": ev_doc_id,
            "check_type": "TRANSACTION_PURPOSE",
            "manual_validation_status": "AUTHENTICITY_CONFIRMED",
            "notes": "Verified invoice number against merchant ledger.",
            "linked_txn_id": "TX_DV_G2_HOP",
        },
        headers=INV_HEADERS,
    )
    assert r_assoc.status_code == 200, r_assoc.text
    assert ev_doc_id in r_assoc.json()["linked_evidence_ids"]
    assert r_assoc.json()["workflow_status"] == "EVIDENCE_COLLECTION"

    # Partial review save + state transition
    r_patch = client.patch(
        f"/api/verify/reviews/{ver_id}",
        json={
            "workflow_status": "UNDER_REVIEW",
            "kyc_profile_assessment": "CONSISTENT_WITH_DOCUMENTED_PROFILE",
            "reviewer_observations": "Partial review: merchant GST profile matches wholesale turnover.",
            "evidence_checks": [
                {"check_type": "SOURCE_OF_FUNDS", "status": "EVIDENCE_SUPPORTS_EXPLANATION", "notes": "POS UPI receipts."},
                {"check_type": "CUSTOMER_KYC_PROFILE", "status": "EVIDENCE_SUPPORTS_EXPLANATION", "notes": "Registered electronics retailer."},
                {"check_type": "TRANSACTION_PURPOSE", "status": "EVIDENCE_SUPPORTS_EXPLANATION", "evidence_refs": [ev_doc_id]},
            ],
        },
        headers=INV_HEADERS,
    )
    assert r_patch.status_code == 200, r_patch.text
    assert r_patch.json()["workflow_status"] == "UNDER_REVIEW"

    # Cannot bypass /decision via PATCH to REVIEW_COMPLETED
    assert client.patch(
        f"/api/verify/reviews/{ver_id}",
        json={"workflow_status": "REVIEW_COMPLETED"},
        headers=INV_HEADERS,
    ).status_code == 400

    # Decision requires meaningful justification (>= 15 chars)
    assert client.post(
        f"/api/verify/reviews/{ver_id}/decision",
        json={"assessment": "LEGITIMATE_ACTIVITY_SUPPORTED", "justification": "too short"},
        headers=INV_HEADERS,
    ).status_code == 422

    # Knowing mule assessment requires ACCOUNT_HOLDER_INVOLVEMENT check reviewed
    r_no_inv = client.post(
        f"/api/verify/reviews/{ver_id}/decision",
        json={
            "assessment": "SUSPECTED_KNOWING_MULE_ACTIVITY",
            "justification": "Attempt without reviewing account holder involvement check.",
        },
        headers=INV_HEADERS,
    )
    assert r_no_inv.status_code == 400

    # Record valid decision: LEGITIMATE_ACTIVITY_SUPPORTED despite HIGH DETECT score 75
    db = SessionLocal()
    try:
        acc_before = db.query(Account).filter(Account.account_id == "ACC_DV_SCEN_G_COMPLAINT_RAPID").first()
        bal_before, status_before = acc_before.balance, acc_before.status
    finally:
        db.close()

    r_dec = client.post(
        f"/api/verify/reviews/{ver_id}/decision",
        json={
            "assessment": "LEGITIMATE_ACTIVITY_SUPPORTED",
            "justification": "Reviewed GST invoice and supplier settlement receipts supporting legitimate merchant activity.",
            "supporting_evidence_ids": [ev_doc_id],
        },
        headers=INV_HEADERS,
    )
    assert r_dec.status_code == 200, r_dec.text
    done = r_dec.json()
    assert done["workflow_status"] == "REVIEW_COMPLETED"
    assert done["assessment"] == "LEGITIMATE_ACTIVITY_SUPPORTED"
    # DETECT score & Account state MUST remain strictly unchanged
    assert done["original_detect_score"] == 75
    assert done["original_detect_priority"] == "HIGH"
    assert done["comparison"]["detect_score"] == 75

    db = SessionLocal()
    try:
        ev_db = db.query(DetectEvaluation).filter(DetectEvaluation.evaluation_id == eval_id).first()
        acc_after = db.query(Account).filter(Account.account_id == "ACC_DV_SCEN_G_COMPLAINT_RAPID").first()
        assert ev_db.total_score == 75
        assert ev_db.priority_band == "HIGH"
        assert acc_after.balance == bal_before
        assert acc_after.status == status_before
    finally:
        db.close()

    # Completed review cannot be edited directly via PATCH (409)
    assert client.patch(
        f"/api/verify/reviews/{ver_id}",
        json={"reviewer_observations": "Trying to edit completed review."},
        headers=INV_HEADERS,
    ).status_code == 409

    # Reopen with justification creates auditable transition
    r_reopen = client.post(
        f"/api/verify/reviews/{ver_id}/reopen",
        json={"justification": "New supplier statement received from partner bank requiring supplemental review.", "target_status": "UNDER_REVIEW"},
        headers=INV_HEADERS,
    )
    assert r_reopen.status_code == 200, r_reopen.text
    assert r_reopen.json()["workflow_status"] == "UNDER_REVIEW"

    # Persistence check (re-fetch review & history)
    r_refetch = client.get(f"/api/verify/reviews/{ver_id}", headers=INV_HEADERS)
    assert r_refetch.status_code == 200
    assert r_refetch.json()["workflow_status"] == "UNDER_REVIEW"
    assert r_refetch.json()["original_detect_score"] == 75

    r_hist = client.get(f"/api/verify/reviews/{ver_id}/history", headers=INV_HEADERS)
    assert r_hist.status_code == 200
    actions = [h["action_type"] for h in r_hist.json()["history"]]
    assert "REVIEW_CREATED" in actions
    assert "EVIDENCE_LINKED" in actions
    assert "DECISION_RECORDED" in actions
    assert "REVIEW_REOPENED" in actions

    # Verify SHA-256 hash-chained audit integrity on the linked InvestigationCase!
    r_audit = client.get(f"/api/audit/verify/{case_id}", headers=INV_HEADERS)
    assert r_audit.status_code == 200, r_audit.text
    assert r_audit.json()["valid"] is True
    assert r_audit.json()["entries"] >= 5


def test_verify_insufficient_evidence_allowed_without_docs(client):
    """INSUFFICIENT_EVIDENCE must be allowed when reliable evidence is unavailable."""
    r_seed = client.post("/api/detect/validation-fixtures/seed", headers=INV_HEADERS)
    assert r_seed.status_code == 200

    r_eval = client.post(
        "/api/detect/evaluations",
        json={"dataset_scope": VALIDATION_DATASET_SCOPE, "account_ids": ["ACC_DV_SCEN_A_CLEAN"]},
        headers=INV_HEADERS,
    )
    eval_id = r_eval.json()["evaluations"][0]["evaluation_id"]

    r_cr = client.post(
        "/api/verify/reviews",
        json={"account_id": "ACC_DV_SCEN_A_CLEAN", "detect_evaluation_id": eval_id, "dataset_scope": VALIDATION_DATASET_SCOPE},
        headers=INV_HEADERS,
    )
    assert r_cr.status_code == 200
    ver_id = r_cr.json()["verification_id"]

    # Substantive assessment without evidence or supporting txns must be rejected (400)
    r_patch = client.patch(f"/api/verify/reviews/{ver_id}", json={"supporting_txn_ids": []}, headers=INV_HEADERS)
    assert r_patch.status_code == 200
    r_bad_sub = client.post(
        f"/api/verify/reviews/{ver_id}/decision",
        json={"assessment": "LEGITIMATE_ACTIVITY_SUPPORTED", "justification": "Attempting to clear without any supporting evidence."},
        headers=INV_HEADERS,
    )
    assert r_bad_sub.status_code == 400

    # INSUFFICIENT_EVIDENCE is allowed with meaningful justification
    r_ok = client.post(
        f"/api/verify/reviews/{ver_id}/decision",
        json={"assessment": "INSUFFICIENT_EVIDENCE", "justification": "No customer documentation or device telemetry available to confirm purpose."},
        headers=INV_HEADERS,
    )
    assert r_ok.status_code == 200
    assert r_ok.json()["assessment"] == "INSUFFICIENT_EVIDENCE"
    assert r_ok.json()["workflow_status"] == "REVIEW_COMPLETED"
