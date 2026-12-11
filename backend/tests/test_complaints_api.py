"""Tests for the Customer / Mobile Complaint Intake API (`/api/complaints`)."""
import datetime
import pytest
from fastapi.testclient import TestClient

from app.db.models import Account, Customer, Transaction
from app.db.session import SessionLocal, init_db
from app.main import app


@pytest.fixture()
def client():
    init_db()
    return TestClient(app)


def test_file_and_track_complaint_linked_to_ledger(client):
    db = SessionLocal()
    try:
        # Ensure a synthetic customer/accounts/transaction exist
        if not db.query(Customer).filter(Customer.customer_id == "CUST_MOB_1").first():
            db.add(Customer(customer_id="CUST_MOB_1", full_name="Priya Nair", email="priya.nair@sushevabank.example"))
        if not db.query(Account).filter(Account.account_id == "ACC_MOB_VICTIM").first():
            db.add(Account(account_id="ACC_MOB_VICTIM", customer_id="CUST_MOB_1", account_type="SAVINGS", balance=50000.0))
        if not db.query(Account).filter(Account.account_id == "ACC_MOB_SUSPECT").first():
            db.add(Account(account_id="ACC_MOB_SUSPECT", customer_id="CUST_MOB_1", account_type="SAVINGS", balance=1000.0))
        if not db.query(Transaction).filter(Transaction.txn_id == "TXN_MOB_TEST_01").first():
            db.add(
                Transaction(
                    txn_id="TXN_MOB_TEST_01",
                    sender_account_id="ACC_MOB_VICTIM",
                    receiver_account_id="ACC_MOB_SUSPECT",
                    amount=18500.0,
                    currency="INR",
                    txn_type="UPI",
                    channel="MOBILE",
                    timestamp=datetime.datetime.utcnow(),
                    payment_reference="UTR9988776655",
                    txn_status="COMPLETED",
                    source_dataset="SYNTHETIC_SEED",
                )
            )
        db.commit()
    finally:
        db.close()

    res = client.post(
        "/api/complaints",
        json={
            "complainant_name": "Priya Nair",
            "complainant_account_id": "ACC_MOB_VICTIM",
            "contact_phone": "+91 9876543210",
            "category": "UPI_FRAUD",
            "txn_id": "TXN_MOB_TEST_01",
            "ncrp_reference": "NCRP-2026-1930-001",
            "description": "Unauthorized UPI collect request approved under impersonated bank support call.",
            "trigger_detect_reeval": True,
        },
    )
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["complaint_id"].startswith("CMP_")
    assert body["linked_to_ledger"] is True
    assert body["txn_id"] == "TXN_MOB_TEST_01"
    assert body["counterparty_account_id"] == "ACC_MOB_SUSPECT"
    assert body["amount_disputed"] == "18500.00"
    assert body["status"] in {"LINKED_TO_DETECT", "UNDER_INVESTIGATION", "CASE_OPENED"}
    assert body["alert_id"] and body["alert_id"].startswith("ALT_CMP_")
    assert len(body["receipt_hash"]) == 64
    assert len(body["tracking_steps"]) == 4

    # Verify the complaint automatically surfaced as a high-priority Alert on /api/alerts
    alerts_res = client.get("/api/alerts", params={"alert_type": "CUSTOMER_COMPLAINT", "limit": 50})
    assert alerts_res.status_code == 200
    alert_ids = [a["alert_id"] for a in alerts_res.json()]
    assert body["alert_id"] in alert_ids

    # Fetch single receipt
    det = client.get(f"/api/complaints/{body['complaint_id']}")
    assert det.status_code == 200
    assert det.json()["complaint_id"] == body["complaint_id"]

    # List complaints filtered by complainant_account_id
    lst = client.get("/api/complaints", params={"complainant_account_id": "ACC_MOB_VICTIM"})
    assert lst.status_code == 200
    ids = [c["complaint_id"] for c in lst.json()["items"]]
    assert body["complaint_id"] in ids


def test_file_manual_complaint_without_ledger_txn(client):
    res = client.post(
        "/api/complaints",
        json={
            "complainant_name": "Arjun Mehta",
            "category": "PHISHING_SCAM",
            "payment_reference": "UTR-EXT-445566",
            "amount_disputed": "9500.00",
            "description": "Phishing SMS link led to unauthorized debit on external wallet.",
            "trigger_detect_reeval": False,
        },
    )
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["linked_to_ledger"] is False
    assert body["status"] == "SUBMITTED"
    assert body["alert_id"] and body["alert_id"].startswith("ALT_CMP_")
    assert body["payment_reference"] == "UTR-EXT-445566"
    assert body["amount_disputed"] == "9500.00"

    alert_det = client.get(f"/api/alerts/{body['alert_id']}")
    assert alert_det.status_code == 200
    assert alert_det.json()["alert_type"] == "CUSTOMER_COMPLAINT"
