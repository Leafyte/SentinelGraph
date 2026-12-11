"""
Isolated Synthetic Validation Dataset for SentinelGraph DETECT & VERIFY.

Strictly isolated under `dataset_scope = "DETECT_VALIDATION_V1"` with `is_synthetic = True`
and account prefix `ACC_DV_*`. Never contaminates `SYNTHETIC_SEED` or evaluation splits.

Scenarios implemented:
  * Scenario A (ACC_DV_SCEN_A_CLEAN)         -> Score   0 (LOW)
  * Scenario B (ACC_DV_SCEN_B_REGISTRY_ONLY) -> Score   0 (LOW)  [registry flag + high volume = 0 pts]
  * Scenario C (ACC_DV_SCEN_C_MULTI_SENDER)  -> Score  10 (LOW)  [Rule 4]
  * Scenario D (ACC_DV_SCEN_D_FREQ_MULTI)    -> Score  25 (LOW)  [Rule 3 + Rule 4]
  * Scenario E (ACC_DV_SCEN_E_RAPID_ONLY)    -> Score  35 (MEDIUM) [Rule 2]
  * Scenario F (ACC_DV_SCEN_F_COMPLAINT_ONLY)-> Score  40 (MEDIUM) [Rule 1]
  * Scenario G (ACC_DV_SCEN_G_COMPLAINT_RAPID)-> Score 75 (HIGH) [Rule 1 + Rule 2]
  * Scenario H (ACC_DV_SCEN_H_ALL_FOUR)      -> Score 100 (HIGH) [All 4 rules]

Also seeds 5 clearly labelled synthetic VERIFY demonstration reviews with synthetic Evidence Vault items.
"""
from __future__ import annotations

import datetime
import hashlib
import os
from typing import Any, Dict, List
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from app.config import settings
from app.db.models import (
    Account,
    Complaint,
    ComplaintTransactionLink,
    Customer,
    DatasetCoverage,
    DigitalEvidence,
    EvidenceAccessLog,
    SuspectRegistryEntry,
    Transaction,
    VerificationReview,
)
from app.security import UserContext
from app.services.detect_engine import (
    VALIDATION_DATASET_SCOPE,
    run_detect_evaluation,
)
from app.services.verification_service import (
    associate_evidence_with_review,
    create_verification_review,
    record_verification_decision,
    update_verification_review,
)

IST = ZoneInfo("Asia/Kolkata")
UTC = datetime.timezone.utc

EXPECTED_SCENARIO_SCORES: Dict[str, Dict[str, Any]] = {
    "ACC_DV_SCEN_A_CLEAN": {"scenario": "A", "expected_score": 0, "expected_priority": "LOW"},
    "ACC_DV_SCEN_B_REGISTRY_ONLY": {"scenario": "B", "expected_score": 0, "expected_priority": "LOW"},
    "ACC_DV_SCEN_C_MULTI_SENDER": {"scenario": "C", "expected_score": 10, "expected_priority": "LOW"},
    "ACC_DV_SCEN_D_FREQ_MULTI": {"scenario": "D", "expected_score": 25, "expected_priority": "LOW"},
    "ACC_DV_SCEN_E_RAPID_ONLY": {"scenario": "E", "expected_score": 35, "expected_priority": "MEDIUM"},
    "ACC_DV_SCEN_F_COMPLAINT_ONLY": {"scenario": "F", "expected_score": 40, "expected_priority": "MEDIUM"},
    "ACC_DV_SCEN_G_COMPLAINT_RAPID": {"scenario": "G", "expected_score": 75, "expected_priority": "HIGH"},
    "ACC_DV_SCEN_H_ALL_FOUR": {"scenario": "H", "expected_score": 100, "expected_priority": "HIGH"},
}


def _utc_naive(year: int, month: int, day: int, hour: int, minute: int = 0) -> datetime.datetime:
    return datetime.datetime(year, month, day, hour, minute, 0, tzinfo=IST).astimezone(UTC).replace(tzinfo=None)


def _upsert_account(
    db: Session,
    account_id: str,
    full_name: str,
    account_type: str = "SAVINGS",
    occupation: str = "Account Holder",
    kyc_notes: str = "SYNTHETIC VALIDATION FIXTURE — not real customer data.",
):
    cid = f"CUST_{account_id}"
    if not db.query(Customer).filter(Customer.customer_id == cid).first():
        db.add(
            Customer(
                customer_id=cid,
                full_name=f"[SYNTHETIC] {full_name}",
                email=f"{cid.lower()}@synthetic.sentinelgraph.local",
                risk_tier="MEDIUM",
                kyc_status="VERIFIED",
                occupation=occupation,
                country="IN",
                kyc_notes=kyc_notes,
            )
        )
        db.flush()
    if not db.query(Account).filter(Account.account_id == account_id).first():
        db.add(
            Account(
                account_id=account_id,
                customer_id=cid,
                account_type=account_type,
                balance=75000.0,
                currency="INR",
                opened_at=_utc_naive(2025, 4, 15, 10, 0),
                status="ACTIVE",
            )
        )
        db.flush()


def _upsert_txn(
    db: Session,
    txn_id: str,
    sender: str,
    receiver: str,
    amount: float,
    ts_utc_naive: datetime.datetime,
    txn_type: str = "UPI",
    channel: str = "UPI",
):
    if db.query(Transaction).filter(Transaction.txn_id == txn_id).first():
        return
    db.add(
        Transaction(
            txn_id=txn_id,
            sender_account_id=sender,
            receiver_account_id=receiver,
            amount=amount,
            currency="INR",
            txn_type=txn_type,
            channel=channel,
            timestamp=ts_utc_naive,
            txn_status="COMPLETED",
            source_institution="Susheva Bank [SYNTHETIC]",
            source_dataset=VALIDATION_DATASET_SCOPE,
            is_fraud_injected=False,
            fraud_pattern_type="NONE",
        )
    )
    db.flush()


def _upsert_complaint_link(db: Session, complaint_id: str, txn_id: str, description: str):
    if not db.query(Complaint).filter(Complaint.complaint_id == complaint_id).first():
        db.add(
            Complaint(
                complaint_id=complaint_id,
                source_system="SYNTHETIC_NCRP_VALIDATION",
                external_reference=f"SYN-REF-{complaint_id}",
                description=f"[SYNTHETIC] {description}",
                dataset_scope=VALIDATION_DATASET_SCOPE,
                provenance_status="AUTHORITATIVE",
                is_synthetic=True,
                created_by="validation_seeder",
            )
        )
        db.flush()
    link_id = f"LNK_{complaint_id}_{txn_id}"[:64]
    if not db.query(ComplaintTransactionLink).filter(ComplaintTransactionLink.complaint_id == complaint_id, ComplaintTransactionLink.txn_id == txn_id).first():
        db.add(
            ComplaintTransactionLink(
                link_id=link_id,
                complaint_id=complaint_id,
                txn_id=txn_id,
                link_type="REPORTED_ORIGIN",
                provenance_source="SYNTHETIC_AUTHORITATIVE_VALIDATION_FIXTURE",
                is_authoritative=True,
                dataset_scope=VALIDATION_DATASET_SCOPE,
                is_synthetic=True,
                linked_by="validation_seeder",
            )
        )
        db.flush()


def _create_synthetic_vault_doc(
    db: Session,
    evidence_id: str,
    account_id: str,
    filename: str,
    body_text: str,
    description: str,
    tags: List[str],
) -> str:
    existing = db.query(DigitalEvidence).filter(DigitalEvidence.evidence_id == evidence_id).first()
    if existing:
        return existing.evidence_id

    vault_dir = os.path.abspath(settings.EVIDENCE_STORAGE_DIR)
    os.makedirs(vault_dir, exist_ok=True)
    data = body_text.encode("utf-8")
    digest = hashlib.sha256(data).hexdigest()
    path = os.path.join(vault_dir, f"{digest}_{evidence_id}.txt")
    if not os.path.exists(path):
        with open(path, "wb") as fh:
            fh.write(data)

    db.add(
        DigitalEvidence(
            evidence_id=evidence_id,
            case_id=None,
            account_id=account_id,
            txn_id=None,
            filename=filename,
            content_type="text/plain",
            file_size_bytes=len(data),
            sha256_hash=digest,
            storage_path=path,
            description=f"[SYNTHETIC DEMO] {description}",
            tags_json=tags + ["synthetic_demo"],
            uploaded_by="validation_seeder",
        )
    )
    db.add(
        EvidenceAccessLog(
            evidence_id=evidence_id,
            actor="validation_seeder",
            action="UPLOAD",
            notes=f"Synthetic VERIFY demonstration document created (SHA-256 {digest[:16]}…).",
        )
    )
    db.flush()
    return evidence_id


def seed_detect_verify_validation_dataset(
    db: Session,
    seeded_by: str = "validation_seeder",
) -> Dict[str, Any]:
    """Idempotently seed isolated Scenarios A–H and 5 synthetic VERIFY demonstration reviews."""
    # 1. Complete-day IST coverage for Nov 20–23, 2026 (3 complete prior days before Nov 23)
    for d in ["2026-11-20", "2026-11-21", "2026-11-22", "2026-11-23"]:
        exists = (
            db.query(DatasetCoverage)
            .filter(
                DatasetCoverage.dataset_scope == VALIDATION_DATASET_SCOPE,
                DatasetCoverage.account_scope_key == "*",
                DatasetCoverage.covered_date_ist == d,
            )
            .first()
        )
        if not exists:
            db.add(
                DatasetCoverage(
                    coverage_id=f"COV_DV_{d.replace('-', '')}",
                    dataset_scope=VALIDATION_DATASET_SCOPE,
                    account_scope_key="*",
                    covered_date_ist=d,
                    is_complete_day=True,
                    coverage_source="SYNTHETIC_VALIDATION_ATTESTATION",
                    notes="[SYNTHETIC] Complete 24-hour IST day coverage for DETECT validation.",
                    is_synthetic=True,
                )
            )
    db.flush()

    # 2. Accounts (subject accounts + counterparties)
    _upsert_account(db, "ACC_DV_SCEN_A_CLEAN", "Scenario A — Normal Salaried Account", "SAVINGS", "Software Engineer")
    _upsert_account(db, "ACC_DV_SCEN_B_REGISTRY_ONLY", "Scenario B — Registry Flag Only Account", "BUSINESS", "Wholesale Distributor")
    _upsert_account(db, "ACC_DV_SCEN_C_MULTI_SENDER", "Scenario C — Multi-Sender Outflow Only", "SAVINGS", "Freelance Designer")
    _upsert_account(db, "ACC_DV_SCEN_D_FREQ_MULTI", "Scenario D — Frequency + Multi-Sender", "SAVINGS", "Retail Agent")
    _upsert_account(db, "ACC_DV_SCEN_E_RAPID_ONLY", "Scenario E — Rapid Outflow Only (ATO Demo)", "SAVINGS", "Senior Accountant")
    _upsert_account(db, "ACC_DV_SCEN_F_COMPLAINT_ONLY", "Scenario F — Complaint Convergence Only (Unwitting Mule Demo)", "SAVINGS", "Student / Job Seeker")
    _upsert_account(
        db, "ACC_DV_SCEN_G_COMPLAINT_RAPID", "Scenario G — Complaint + Rapid Outflow (Legitimate Merchant Demo)",
        "BUSINESS", "Electronics & Mobile Merchant",
        "SYNTHETIC DEMO: GST-registered electronics retailer accepting high-frequency UPI settlements and paying wholesale distributors.",
    )
    _upsert_account(db, "ACC_DV_SCEN_H_ALL_FOUR", "Scenario H — All Four Rules Matched (Knowing Mule Demo)", "SAVINGS", "Unverified Consultant")

    for helper in [
        "ACC_DV_EMPLOYER_A", "ACC_DV_LANDLORD_A", "ACC_DV_CLIENT_B", "ACC_DV_SUPPLIER_B",
        "ACC_DV_P1", "ACC_DV_P2", "ACC_DV_P3", "ACC_DV_DEST_C", "ACC_DV_DEST_D", "ACC_DV_DEST_E",
        "ACC_DV_VIC_F1", "ACC_DV_VIC_F2", "ACC_DV_HOP_F1", "ACC_DV_HOP_F2", "ACC_DV_DEST_F",
        "ACC_DV_VIC_G1", "ACC_DV_VIC_G2", "ACC_DV_HOP_G1", "ACC_DV_HOP_G2", "ACC_DV_DEST_G",
        "ACC_DV_VIC_H1", "ACC_DV_VIC_H2", "ACC_DV_HOP_H1", "ACC_DV_HOP_H2", "ACC_DV_DEST_H",
    ]:
        _upsert_account(db, helper, f"Counterparty {helper}", "CHECKING", "Counterparty")

    # 3. Scenario A (Score 0): normal credit + distant rent payment
    _upsert_txn(db, "TX_DV_A1", "ACC_DV_EMPLOYER_A", "ACC_DV_SCEN_A_CLEAN", 45000.00, _utc_naive(2026, 11, 23, 9, 0), "NEFT", "ONLINE")
    _upsert_txn(db, "TX_DV_A2", "ACC_DV_SCEN_A_CLEAN", "ACC_DV_LANDLORD_A", 15000.00, _utc_naive(2026, 11, 23, 14, 0), "UPI", "UPI")

    # 4. Scenario B (Score 0): high volume + suspect registry flag (both 0 pts)
    _upsert_txn(db, "TX_DV_B1", "ACC_DV_CLIENT_B", "ACC_DV_SCEN_B_REGISTRY_ONLY", 1500000.00, _utc_naive(2026, 11, 23, 8, 0), "RTGS", "ONLINE")
    _upsert_txn(db, "TX_DV_B2", "ACC_DV_SCEN_B_REGISTRY_ONLY", "ACC_DV_SUPPLIER_B", 200000.00, _utc_naive(2026, 11, 23, 16, 0), "NEFT", "ONLINE")
    if not db.query(SuspectRegistryEntry).filter(SuspectRegistryEntry.entry_id == "REG_DV_SCEN_B").first():
        db.add(
            SuspectRegistryEntry(
                entry_id="REG_DV_SCEN_B",
                account_id="ACC_DV_SCEN_B_REGISTRY_ONLY",
                registry_source="SYNTHETIC_SUSPECT_REGISTRY",
                flag_label="EXTERNAL_REGISTRY_MATCH",
                notes="[SYNTHETIC] Supplementary registry context only — contributes strictly 0 points to DETECT.",
                dataset_scope=VALIDATION_DATASET_SCOPE,
                is_synthetic=True,
            )
        )

    # 5. Scenario C (Score 10): multi-sender outflow only (ratio 25% < 70%, 3 txns < 4)
    _upsert_txn(db, "TX_DV_C1", "ACC_DV_P1", "ACC_DV_SCEN_C_MULTI_SENDER", 10000.00, _utc_naive(2026, 11, 23, 10, 0))
    _upsert_txn(db, "TX_DV_C2", "ACC_DV_P2", "ACC_DV_SCEN_C_MULTI_SENDER", 10000.00, _utc_naive(2026, 11, 23, 10, 10))
    _upsert_txn(db, "TX_DV_C3", "ACC_DV_SCEN_C_MULTI_SENDER", "ACC_DV_DEST_C", 5000.00, _utc_naive(2026, 11, 23, 10, 20))

    # 6. Scenario D (Score 25): frequency spike (15) + multi-sender outflow (10); ratio 16.67% < 70%
    _upsert_txn(db, "TX_DV_D1", "ACC_DV_P1", "ACC_DV_SCEN_D_FREQ_MULTI", 10000.00, _utc_naive(2026, 11, 23, 11, 0))
    _upsert_txn(db, "TX_DV_D2", "ACC_DV_P2", "ACC_DV_SCEN_D_FREQ_MULTI", 10000.00, _utc_naive(2026, 11, 23, 11, 5))
    _upsert_txn(db, "TX_DV_D3", "ACC_DV_P3", "ACC_DV_SCEN_D_FREQ_MULTI", 10000.00, _utc_naive(2026, 11, 23, 11, 10))
    _upsert_txn(db, "TX_DV_D4", "ACC_DV_SCEN_D_FREQ_MULTI", "ACC_DV_DEST_D", 5000.00, _utc_naive(2026, 11, 23, 11, 15))

    # 7. Scenario E (Score 35): rapid outflow only (80% within 15m, single sender, 2 txns)
    _upsert_txn(db, "TX_DV_E1", "ACC_DV_P1", "ACC_DV_SCEN_E_RAPID_ONLY", 20000.00, _utc_naive(2026, 11, 23, 12, 0))
    _upsert_txn(db, "TX_DV_E2", "ACC_DV_SCEN_E_RAPID_ONLY", "ACC_DV_DEST_E", 16000.00, _utc_naive(2026, 11, 23, 12, 15))

    # 8. Scenario F (Score 40): complaint convergence only (2 distinct complaints via 1-hop; no rapid outflow/spike/multi)
    _upsert_txn(db, "TX_DV_F1_ORIG", "ACC_DV_VIC_F1", "ACC_DV_HOP_F1", 15000.00, _utc_naive(2026, 11, 23, 8, 0))
    _upsert_txn(db, "TX_DV_F1_HOP", "ACC_DV_HOP_F1", "ACC_DV_SCEN_F_COMPLAINT_ONLY", 14000.00, _utc_naive(2026, 11, 23, 9, 0))
    _upsert_txn(db, "TX_DV_F2_ORIG", "ACC_DV_VIC_F2", "ACC_DV_HOP_F2", 18000.00, _utc_naive(2026, 11, 23, 8, 5))
    _upsert_txn(db, "TX_DV_F2_HOP", "ACC_DV_HOP_F2", "ACC_DV_SCEN_F_COMPLAINT_ONLY", 17000.00, _utc_naive(2026, 11, 23, 11, 0))
    _upsert_txn(db, "TX_DV_F3_OUT", "ACC_DV_SCEN_F_COMPLAINT_ONLY", "ACC_DV_DEST_F", 5000.00, _utc_naive(2026, 11, 23, 16, 0))
    _upsert_complaint_link(db, "CMP_DV_F1", "TX_DV_F1_ORIG", "Synthetic complaint F1 linked to TX_DV_F1_ORIG")
    _upsert_complaint_link(db, "CMP_DV_F2", "TX_DV_F2_ORIG", "Synthetic complaint F2 linked to TX_DV_F2_ORIG")

    # 9. Scenario G (Score 75): complaint convergence (40) + rapid outflow (35); spaced inflows so R3=0, R4=0
    _upsert_txn(db, "TX_DV_G1_ORIG", "ACC_DV_VIC_G1", "ACC_DV_HOP_G1", 22000.00, _utc_naive(2026, 11, 23, 8, 0))
    _upsert_txn(db, "TX_DV_G1_HOP", "ACC_DV_HOP_G1", "ACC_DV_SCEN_G_COMPLAINT_RAPID", 20000.00, _utc_naive(2026, 11, 23, 9, 0))
    _upsert_txn(db, "TX_DV_G2_ORIG", "ACC_DV_VIC_G2", "ACC_DV_HOP_G2", 26000.00, _utc_naive(2026, 11, 23, 12, 0))
    _upsert_txn(db, "TX_DV_G2_HOP", "ACC_DV_HOP_G2", "ACC_DV_SCEN_G_COMPLAINT_RAPID", 25000.00, _utc_naive(2026, 11, 23, 13, 0))
    _upsert_txn(db, "TX_DV_G3_OUT", "ACC_DV_SCEN_G_COMPLAINT_RAPID", "ACC_DV_DEST_G", 20000.00, _utc_naive(2026, 11, 23, 13, 15))
    _upsert_complaint_link(db, "CMP_DV_G1", "TX_DV_G1_ORIG", "Synthetic complaint G1 linked to TX_DV_G1_ORIG")
    _upsert_complaint_link(db, "CMP_DV_G2", "TX_DV_G2_ORIG", "Synthetic complaint G2 linked to TX_DV_G2_ORIG")

    # 10. Scenario H (Score 100): all four rules matched
    _upsert_txn(db, "TX_DV_H1_ORIG", "ACC_DV_VIC_H1", "ACC_DV_HOP_H1", 16000.00, _utc_naive(2026, 11, 23, 14, 0))
    _upsert_txn(db, "TX_DV_H2_ORIG", "ACC_DV_VIC_H2", "ACC_DV_HOP_H2", 16000.00, _utc_naive(2026, 11, 23, 14, 5))
    _upsert_txn(db, "TX_DV_H1_HOP", "ACC_DV_HOP_H1", "ACC_DV_SCEN_H_ALL_FOUR", 15000.00, _utc_naive(2026, 11, 23, 15, 0))
    _upsert_txn(db, "TX_DV_H2_HOP", "ACC_DV_HOP_H2", "ACC_DV_SCEN_H_ALL_FOUR", 15000.00, _utc_naive(2026, 11, 23, 15, 5))
    _upsert_txn(db, "TX_DV_H3_IN", "ACC_DV_P3", "ACC_DV_SCEN_H_ALL_FOUR", 5000.00, _utc_naive(2026, 11, 23, 15, 10))
    _upsert_txn(db, "TX_DV_H4_OUT", "ACC_DV_SCEN_H_ALL_FOUR", "ACC_DV_DEST_H", 30000.00, _utc_naive(2026, 11, 23, 15, 15))
    _upsert_complaint_link(db, "CMP_DV_H1", "TX_DV_H1_ORIG", "Synthetic complaint H1 linked to TX_DV_H1_ORIG")
    _upsert_complaint_link(db, "CMP_DV_H2", "TX_DV_H2_ORIG", "Synthetic complaint H2 linked to TX_DV_H2_ORIG")

    db.commit()

    # 11. Run deterministic DETECT evaluation on DETECT_VALIDATION_V1
    eval_run = run_detect_evaluation(
        db,
        dataset_scope=VALIDATION_DATASET_SCOPE,
        evaluated_by=seeded_by,
        persist=True,
    )
    eval_by_acc = {ev.account_id: ev for ev in eval_run["evaluations"]}

    # 12. Seed 5 clearly marked synthetic VERIFY demonstration reviews (idempotent)
    seeder_user = UserContext(user_id=f"{seeded_by} (SYNTHETIC)", role="SENIOR_INVESTIGATOR")
    demo_specs = [
        (
            "ACC_DV_SCEN_G_COMPLAINT_RAPID",
            "EVID_DV_G_INV",
            "synthetic_merchant_gst_invoice_G.txt",
            "[SYNTHETIC DEMO] GST Invoice #INV-2026-8841 for smartphone retail orders matching INR 20,000 and INR 25,000 POS UPI receipts and INR 20,000 wholesale distributor settlement.",
            "Synthetic merchant GST invoice and distributor receipt",
            ["invoice", "merchant", "supplier"],
            "LEGITIMATE_ACTIVITY_SUPPORTED",
            "CONSISTENT_WITH_DOCUMENTED_PROFILE",
            "EVIDENCE_SUPPORTS_EXPLANATION",
            "[SYNTHETIC DEMO] High DETECT score (75) triggered by downstream buyer complaints and rapid wholesale settlement. Reviewed synthetic GST invoices and supplier records support legitimate electronics retail activity; original DETECT score 75 remains preserved.",
            None,
        ),
        (
            "ACC_DV_SCEN_H_ALL_FOUR",
            "EVID_DV_H_COMM",
            "synthetic_mule_commission_log_H.txt",
            "[SYNTHETIC DEMO] Corroborating synthetic investigator note recording admitted 4% commission arrangement for forwarding incoming UPI transfers to ACC_DV_DEST_H.",
            "Synthetic corroborating commission agreement record",
            ["commission", "corroboration", "involvement"],
            "SUSPECTED_KNOWING_MULE_ACTIVITY",
            "INCONSISTENT_WITH_DOCUMENTED_PROFILE",
            "EVIDENCE_RAISES_CONCERNS",
            "[SYNTHETIC DEMO] Corroborating synthetic records and rapid multi-sender pass-through of complaint-linked funds support suspected knowing mule involvement pending formal law-enforcement verification.",
            None,
        ),
        (
            "ACC_DV_SCEN_F_COMPLAINT_ONLY",
            "EVID_DV_F_JOB",
            "synthetic_job_scam_offer_F.txt",
            "[SYNTHETIC DEMO] Synthetic employment-offer correspondence instructing student account holder to receive client payments and remit onward as part of a 'payment processing internship'.",
            "Synthetic deceptive job-offer correspondence",
            ["deception", "correspondence", "involvement"],
            "SUSPECTED_UNWITTING_MULE_ACTIVITY",
            "REQUIRES_CLARIFICATION",
            "CONFLICTING_EVIDENCE",
            "[SYNTHETIC DEMO] Synthetic deceptive recruitment correspondence indicates account holder may have been misled into relaying funds without awareness of fraud origin.",
            None,
        ),
        (
            "ACC_DV_SCEN_E_RAPID_ONLY",
            "EVID_DV_E_ATO",
            "synthetic_bank_ato_incident_E.txt",
            "[SYNTHETIC DEMO] Bank Security Incident #SEC-2026-441: new unrecognized device login followed by SIM-swap alert and customer-filed unauthorized transaction dispute for TX_DV_E2.",
            "Synthetic bank security ATO incident report",
            ["device", "security", "ato"],
            "SUSPECTED_ACCOUNT_COMPROMISE",
            "INCONSISTENT_WITH_DOCUMENTED_PROFILE",
            "EVIDENCE_RAISES_CONCERNS",
            "[SYNTHETIC DEMO] Bank security incident record and customer unauthorized-access report indicate suspected account compromise rather than voluntary participation.",
            {
                "available": True,
                "notice": "[SYNTHETIC DEMO] Bank-provided security incident report attached (no secrets/OTPs stored).",
                "records": [
                    {
                        "record_type": "BANK_SECURITY_INCIDENT",
                        "incident_ref": "SYN-SEC-2026-441",
                        "summary": "[SYNTHETIC] Unrecognized device registration and SIM-swap alert 12 minutes prior to TX_DV_E2.",
                        "reported_unauthorized_access": True,
                    }
                ],
            },
        ),
        (
            "ACC_DV_SCEN_D_FREQ_MULTI",
            None,
            None,
            None,
            None,
            [],
            "INSUFFICIENT_EVIDENCE",
            "INSUFFICIENT_INFORMATION",
            "EVIDENCE_UNAVAILABLE",
            "[SYNTHETIC DEMO] No documentary purpose records, customer explanation, or bank device-access telemetry are available; closed as INSUFFICIENT_EVIDENCE pending customer outreach.",
            None,
        ),
    ]

    seeded_reviews: List[Dict[str, Any]] = []
    for (
        acc_id, ev_id, fname, body, desc, tags, assessment, kyc_status, chk_status, justification, device_override
    ) in demo_specs:
        detect_ev = eval_by_acc.get(acc_id)
        if not detect_ev:
            continue
        existing_rev = (
            db.query(VerificationReview)
            .filter(
                VerificationReview.account_id == acc_id,
                VerificationReview.dataset_scope == VALIDATION_DATASET_SCOPE,
            )
            .first()
        )
        if existing_rev:
            seeded_reviews.append({
                "verification_id": existing_rev.verification_id,
                "account_id": acc_id,
                "assessment": existing_rev.assessment,
                "original_detect_score": existing_rev.original_detect_score,
            })
            continue

        rev = create_verification_review(
            db,
            user=seeder_user,
            account_id=acc_id,
            detect_evaluation_id=detect_ev.evaluation_id,
            dataset_scope=VALIDATION_DATASET_SCOPE,
            initial_notes="[SYNTHETIC DEMO] Seeded verification scenario for validation.",
            get_or_create=True,
        )
        linked_ev_ids: List[str] = []
        if ev_id and fname and body and desc:
            created_ev_id = _create_synthetic_vault_doc(db, ev_id, acc_id, fname, body, desc, tags)
            db.commit()
            target_chk = "DEVICE_ACCOUNT_ACCESS" if "device" in tags else "TRANSACTION_PURPOSE"
            associate_evidence_with_review(
                db,
                verification_id=rev.verification_id,
                user=seeder_user,
                evidence_id=created_ev_id,
                check_type=target_chk,
                manual_validation_status="AUTHENTICITY_CONFIRMED" if assessment == "LEGITIMATE_ACTIVITY_SUPPORTED" else "REQUIRES_ISSUER_CONFIRMATION",
                notes="[SYNTHETIC DEMO] Attached validation evidence.",
            )
            linked_ev_ids.append(created_ev_id)

        update_payload: Dict[str, Any] = {
            "workflow_status": "UNDER_REVIEW",
            "kyc_profile_assessment": kyc_status,
            "reviewer_observations": justification,
            "limitations": "[SYNTHETIC DEMO] All records in DETECT_VALIDATION_V1 are synthetic demonstration fixtures.",
            "involvement_findings": {
                "customer_explanations": "[SYNTHETIC DEMO] Recorded per scenario fixture.",
                "unauthorized_transaction_reports": "Customer filed unauthorized transfer report (SYN-SEC-2026-441)." if assessment == "SUSPECTED_ACCOUNT_COMPROMISE" else "",
                "evidence_of_deception": "Deceptive recruitment messages attached." if assessment == "SUSPECTED_UNWITTING_MULE_ACTIVITY" else "",
                "account_compromise_reports": "SIM-swap / new device alert." if assessment == "SUSPECTED_ACCOUNT_COMPROMISE" else "",
                "corroborating_records": linked_ev_ids,
                "contradictory_evidence": [],
                "investigator_findings": justification,
            },
            "evidence_checks": [
                {"check_type": "SOURCE_OF_FUNDS", "status": chk_status, "notes": "[SYNTHETIC DEMO] Reviewed ledger flows."},
                {"check_type": "CUSTOMER_KYC_PROFILE", "status": chk_status, "notes": f"[SYNTHETIC DEMO] KYC profile classification: {kyc_status}."},
                {
                    "check_type": "DEVICE_ACCOUNT_ACCESS",
                    "status": "EVIDENCE_RAISES_CONCERNS" if device_override else "EVIDENCE_UNAVAILABLE",
                    "notes": "[SYNTHETIC DEMO] Bank security report reviewed." if device_override else "Device and account-access evidence unavailable.",
                },
                {"check_type": "TRANSACTION_PURPOSE", "status": chk_status if linked_ev_ids else "EVIDENCE_UNAVAILABLE", "notes": "[SYNTHETIC DEMO] Documentary purpose review."},
                {"check_type": "ACCOUNT_HOLDER_INVOLVEMENT", "status": chk_status, "notes": justification},
            ],
        }
        if device_override:
            update_payload["device_access_summary"] = device_override
        update_verification_review(db, rev.verification_id, seeder_user, update_payload)
        completed = record_verification_decision(
            db,
            verification_id=rev.verification_id,
            user=seeder_user,
            assessment=assessment,
            justification=justification,
            supporting_evidence_ids=linked_ev_ids,
            limitations="[SYNTHETIC DEMO] Demonstration scenario only — not a real investigative finding.",
        )
        seeded_reviews.append({
            "verification_id": completed.verification_id,
            "account_id": acc_id,
            "assessment": completed.assessment,
            "original_detect_score": completed.original_detect_score,
        })

    scenario_checks = []
    for acc_id, spec in EXPECTED_SCENARIO_SCORES.items():
        ev = eval_by_acc.get(acc_id)
        scenario_checks.append({
            "scenario": spec["scenario"],
            "account_id": acc_id,
            "expected_score": spec["expected_score"],
            "actual_score": ev.total_score if ev else None,
            "expected_priority": spec["expected_priority"],
            "actual_priority": ev.priority_band if ev else None,
            "matched": bool(ev and ev.total_score == spec["expected_score"] and ev.priority_band == spec["expected_priority"]),
        })

    return {
        "dataset_scope": VALIDATION_DATASET_SCOPE,
        "is_synthetic": True,
        "run_id": eval_run["run_id"],
        "accounts_evaluated": eval_run["accounts_evaluated"],
        "scenario_checks": scenario_checks,
        "seeded_verification_reviews": seeded_reviews,
    }
