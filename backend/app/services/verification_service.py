"""
SentinelGraph VERIFY — Evidence-Based Investigation Support Service.

VERIFY helps authorized investigators evaluate contextual evidence behind flagged DETECT patterns.
Strict invariants:
  * VERIFY is NOT a second numerical fraud-scoring model.
  * VERIFY NEVER modifies DETECT scores, account balances, account statuses, existing AML risk
    scores, STR filing decisions, or fund recovery records.
  * Workflow lifecycle status is strictly separate from investigative assessment.
  * Substantive assessments require authorized human review, meaningful justification, and
    corroborating evidence references; INSUFFICIENT_EVIDENCE is always allowed when evidence is absent.
  * Reopening a completed review creates an auditable state transition with mandatory justification.
  * SHA-256 hashes prove file integrity, NOT document truthfulness or authenticity.
"""
from __future__ import annotations

import datetime
import uuid
from typing import Any, Dict, List, Optional, Set

from fastapi import HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.agents.auditing import GENESIS_HASH, entry_hash
from app.db.models import (
    Account,
    AuditLog,
    CaseComment,
    CaseTask,
    Complaint,
    ComplaintTransactionLink,
    Customer,
    DetectEvaluation,
    DigitalEvidence,
    EvidenceAccessLog,
    InvestigationCase,
    Transaction,
    VerificationDecisionHistory,
    VerificationEvidenceCheck,
    VerificationReview,
)
from app.schemas.verify import (
    CHECK_STATUSES,
    CHECK_TYPES,
    KYC_ASSESSMENTS,
    VERIFY_ASSESSMENTS,
    WORKFLOW_STATUSES,
)
from app.security import UserContext, assert_case_access
from app.services.detect_engine import (
    ACTIVE_LEDGER_SCOPE,
    VALIDATION_DATASET_SCOPE,
    _iso_utc,
    ensure_latest_evaluations,
    run_detect_evaluation,
    serialize_detect_evaluation,
)
from app.services.money import ZERO, fmt_money, to_decimal


ALLOWED_PATCH_TRANSITIONS: Dict[str, Set[str]] = {
    "OPEN": {"OPEN", "EVIDENCE_COLLECTION", "UNDER_REVIEW", "PENDING_INFORMATION"},
    "EVIDENCE_COLLECTION": {"EVIDENCE_COLLECTION", "UNDER_REVIEW", "PENDING_INFORMATION"},
    "UNDER_REVIEW": {"UNDER_REVIEW", "EVIDENCE_COLLECTION", "PENDING_INFORMATION"},
    "PENDING_INFORMATION": {"PENDING_INFORMATION", "EVIDENCE_COLLECTION", "UNDER_REVIEW"},
    "REVIEW_COMPLETED": set(),  # Must use explicit /reopen endpoint
}

REOPEN_TARGET_STATUSES = {"OPEN", "EVIDENCE_COLLECTION", "UNDER_REVIEW", "PENDING_INFORMATION"}

MANUAL_DOC_VALIDATION_STATUSES = {
    "UNVALIDATED",
    "AUTHENTICITY_CONFIRMED",
    "INCONSISTENT_WITH_LEDGER",
    "REQUIRES_ISSUER_CONFIRMATION",
}

FORBIDDEN_SECRET_KEYS = {"password", "otp", "pin", "cvv", "secret", "passcode", "auth_token", "session_cookie"}


def _sanitize_no_secrets(obj: Any) -> None:
    """Reject any attempt to store passwords, OTPs, or authentication secrets in device evidence."""
    if isinstance(obj, dict):
        for k, v in obj.items():
            if str(k).strip().lower() in FORBIDDEN_SECRET_KEYS:
                raise HTTPException(
                    status_code=400,
                    detail=f"Security policy violation: field '{k}' is prohibited. VERIFY never collects passwords, OTPs, or authentication secrets.",
                )
            _sanitize_no_secrets(v)
    elif isinstance(obj, list):
        for item in obj:
            _sanitize_no_secrets(item)


def _append_verify_audit(
    db: Session,
    review: VerificationReview,
    user: UserContext,
    action_type: str,
    description: str,
    payload: Dict[str, Any],
) -> None:
    """Append a SHA-256 hash-chained AuditLog entry (onto case chain if linked, else VERIFY chain)."""
    if review.case_id:
        last = (
            db.query(AuditLog)
            .filter(AuditLog.case_id == review.case_id)
            .order_by(AuditLog.id.desc())
            .first()
        )
        case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == review.case_id).first()
        alert_id = case_obj.alert_id if case_obj else None
    else:
        last = (
            db.query(AuditLog)
            .filter(AuditLog.case_id.is_(None), AuditLog.action_type.like("VERIFY_%"))
            .order_by(AuditLog.id.desc())
            .first()
        )
        alert_id = None

    prev_hash = last.verification_hash if last else GENESIS_HASH
    actor = f"VerifyInvestigator ({user.user_id})"
    ts = datetime.datetime.utcnow()
    enriched = {
        "verification_id": review.verification_id,
        "account_id": review.account_id,
        "detect_evaluation_id": review.detect_evaluation_id,
        "user_role": user.role,
        **payload,
    }
    db.add(
        AuditLog(
            case_id=review.case_id,
            alert_id=alert_id,
            actor=actor,
            action_type=action_type,
            description=description,
            input_payload={"verification_id": review.verification_id, "user_role": user.role},
            output_payload=enriched,
            execution_time_ms=0.0,
            verification_hash=entry_hash(actor, action_type, ts, enriched, prev_hash),
            prev_hash=prev_hash,
            timestamp=ts,
        )
    )


def _record_history(
    db: Session,
    review: VerificationReview,
    user: UserContext,
    action_type: str,
    prev_status: Optional[str] = None,
    new_status: Optional[str] = None,
    prev_assessment: Optional[str] = None,
    new_assessment: Optional[str] = None,
    justification: Optional[str] = None,
    details: Optional[Dict[str, Any]] = None,
) -> None:
    db.add(
        VerificationDecisionHistory(
            verification_id=review.verification_id,
            action_type=action_type,
            previous_status=prev_status,
            new_status=new_status,
            previous_assessment=prev_assessment,
            new_assessment=new_assessment,
            justification=justification,
            details_json=details or {},
            actor=user.user_id,
            actor_role=user.role,
            timestamp=datetime.datetime.utcnow(),
        )
    )


def _assert_review_access(db: Session, review: VerificationReview, user: UserContext) -> None:
    if review.case_id:
        case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == review.case_id).first()
        assert_case_access(user, review.case_id, case_obj.allowed_roles_json if case_obj else None)


def create_verification_review(
    db: Session,
    user: UserContext,
    account_id: str,
    detect_evaluation_id: Optional[str] = None,
    dataset_scope: str = ACTIVE_LEDGER_SCOPE,
    case_id: Optional[str] = None,
    assigned_investigator: Optional[str] = None,
    initial_notes: Optional[str] = None,
    get_or_create: bool = False,
) -> VerificationReview:
    account = db.query(Account).filter(Account.account_id == account_id).first()
    if not account:
        raise HTTPException(status_code=404, detail=f"Account '{account_id}' not found.")

    # Resolve linked DetectEvaluation
    detect_ev: Optional[DetectEvaluation] = None
    if detect_evaluation_id:
        detect_ev = (
            db.query(DetectEvaluation)
            .filter(DetectEvaluation.evaluation_id == detect_evaluation_id)
            .first()
        )
        if not detect_ev:
            raise HTTPException(status_code=404, detail=f"DETECT evaluation '{detect_evaluation_id}' not found.")
        if detect_ev.account_id != account_id:
            raise HTTPException(
                status_code=400,
                detail=f"DETECT evaluation '{detect_evaluation_id}' belongs to account '{detect_ev.account_id}', not '{account_id}'.",
            )
    else:
        detect_ev = (
            db.query(DetectEvaluation)
            .filter(
                DetectEvaluation.account_id == account_id,
                DetectEvaluation.dataset_scope == dataset_scope,
            )
            .order_by(DetectEvaluation.id.desc())
            .first()
        )
        if not detect_ev:
            res = run_detect_evaluation(
                db,
                dataset_scope=dataset_scope,
                account_ids=[account_id],
                evaluated_by=user.user_id,
                persist=True,
            )
            if not res["evaluations"]:
                raise HTTPException(status_code=404, detail=f"Unable to evaluate account '{account_id}' in scope '{dataset_scope}'.")
            detect_ev = res["evaluations"][0]

    # Case-level access check if linking to an existing InvestigationCase
    if case_id:
        case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
        if not case_obj:
            raise HTTPException(status_code=404, detail=f"Investigation case '{case_id}' not found.")
        assert_case_access(user, case_id, case_obj.allowed_roles_json)

    # Duplicate open review protection
    existing_open = (
        db.query(VerificationReview)
        .filter(
            VerificationReview.account_id == account_id,
            VerificationReview.detect_evaluation_id == detect_ev.evaluation_id,
            VerificationReview.workflow_status != "REVIEW_COMPLETED",
        )
        .order_by(VerificationReview.id.desc())
        .first()
    )
    if existing_open:
        _assert_review_access(db, existing_open, user)
        if get_or_create:
            return existing_open
        raise HTTPException(
            status_code=409,
            detail=f"An active verification review ({existing_open.verification_id}) already exists for account '{account_id}' and evaluation '{detect_ev.evaluation_id}'.",
        )

    now = datetime.datetime.utcnow()
    ver_id = f"VER_{uuid.uuid4().hex[:10].upper()}"
    review = VerificationReview(
        verification_id=ver_id,
        account_id=account_id,
        detect_evaluation_id=detect_ev.evaluation_id,
        case_id=case_id,
        dataset_scope=detect_ev.dataset_scope,
        original_detect_score=detect_ev.total_score,
        original_detect_priority=detect_ev.priority_band,
        workflow_status="OPEN",
        assessment=None,
        assessment_justification=None,
        assigned_investigator=(assigned_investigator or user.user_id).strip(),
        reviewer_observations=(initial_notes or "").strip() or None,
        limitations=None,
        linked_evidence_ids_json=[],
        supporting_txn_ids_json=list(detect_ev.supporting_txn_ids_json or []),
        kyc_profile_assessment=None,
        device_access_summary_json={"available": False, "notice": "Device and account-access evidence unavailable.", "records": []},
        involvement_findings_json={
            "customer_explanations": "",
            "unauthorized_transaction_reports": "",
            "evidence_of_deception": "",
            "account_compromise_reports": "",
            "corroborating_records": [],
            "contradictory_evidence": [],
            "investigator_findings": "",
        },
        created_by=user.user_id,
        is_synthetic=bool(detect_ev.is_synthetic),
        created_at=now,
        updated_at=now,
    )
    db.add(review)
    db.flush()

    for check_type in CHECK_TYPES:
        default_status = "EVIDENCE_UNAVAILABLE" if check_type == "DEVICE_ACCOUNT_ACCESS" else "NOT_REVIEWED"
        db.add(
            VerificationEvidenceCheck(
                verification_id=ver_id,
                check_type=check_type,
                status=default_status,
                notes=(
                    "Device and account-access evidence unavailable."
                    if check_type == "DEVICE_ACCOUNT_ACCESS"
                    else None
                ),
                evidence_refs_json=[],
                supporting_txn_ids_json=[],
                structured_data_json={},
                updated_by=user.user_id,
                updated_at=now,
            )
        )

    _record_history(
        db,
        review,
        user,
        action_type="REVIEW_CREATED",
        prev_status=None,
        new_status="OPEN",
        justification=initial_notes,
        details={
            "detect_evaluation_id": detect_ev.evaluation_id,
            "original_detect_score": detect_ev.total_score,
            "original_detect_priority": detect_ev.priority_band,
            "case_id": case_id,
        },
    )
    _append_verify_audit(
        db,
        review,
        user,
        action_type="VERIFY_REVIEW_CREATED",
        description=(
            f"Created VERIFY review {ver_id} for account {account_id} "
            f"(original DETECT score {detect_ev.total_score}, priority {detect_ev.priority_band})."
        ),
        payload={
            "original_detect_score": detect_ev.total_score,
            "original_detect_priority": detect_ev.priority_band,
            "assigned_investigator": review.assigned_investigator,
            "case_id": case_id,
        },
    )
    db.commit()
    db.refresh(review)
    return review


def update_verification_review(
    db: Session,
    verification_id: str,
    user: UserContext,
    payload: Dict[str, Any],
) -> VerificationReview:
    review = db.query(VerificationReview).filter(VerificationReview.verification_id == verification_id).first()
    if not review:
        raise HTTPException(status_code=404, detail=f"Verification review '{verification_id}' not found.")
    _assert_review_access(db, review, user)

    if review.workflow_status == "REVIEW_COMPLETED":
        raise HTTPException(
            status_code=409,
            detail="Completed reviews cannot be edited directly. Reopen the review with an auditable justification first.",
        )

    now = datetime.datetime.utcnow()
    changes: Dict[str, Any] = {}

    # 1. Workflow status transition check
    if payload.get("workflow_status") is not None:
        new_st = str(payload["workflow_status"]).strip().upper()
        if new_st not in WORKFLOW_STATUSES:
            raise HTTPException(status_code=400, detail=f"Invalid workflow_status '{new_st}'.")
        if new_st == "REVIEW_COMPLETED":
            raise HTTPException(
                status_code=400,
                detail="Use POST /api/verify/reviews/{verification_id}/decision to complete a review with an authorized assessment and justification.",
            )
        allowed = ALLOWED_PATCH_TRANSITIONS.get(review.workflow_status, set())
        if new_st not in allowed:
            raise HTTPException(
                status_code=409,
                detail=f"Invalid workflow state transition: {review.workflow_status} -> {new_st}.",
            )
        if new_st != review.workflow_status:
            prev_st = review.workflow_status
            review.workflow_status = new_st
            changes["workflow_status"] = {"from": prev_st, "to": new_st}
            _record_history(db, review, user, "STATUS_CHANGED", prev_status=prev_st, new_status=new_st)

    # 2. Assignment
    if payload.get("assigned_investigator") is not None:
        new_assignee = payload["assigned_investigator"].strip()
        if new_assignee != (review.assigned_investigator or ""):
            prev_a = review.assigned_investigator
            review.assigned_investigator = new_assignee or None
            changes["assigned_investigator"] = {"from": prev_a, "to": review.assigned_investigator}
            _record_history(
                db, review, user, "ASSIGNED",
                prev_status=review.workflow_status, new_status=review.workflow_status,
                details={"from": prev_a, "to": review.assigned_investigator},
            )
            _append_verify_audit(
                db, review, user, "VERIFY_ASSIGNED",
                f"Assigned VERIFY review {verification_id} to {review.assigned_investigator}.",
                {"previous_assignee": prev_a, "new_assignee": review.assigned_investigator},
            )

    # 3. Case linkage
    if payload.get("case_id") is not None:
        cid = payload["case_id"].strip() or None
        if cid:
            case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == cid).first()
            if not case_obj:
                raise HTTPException(status_code=404, detail=f"Investigation case '{cid}' not found.")
            assert_case_access(user, cid, case_obj.allowed_roles_json)
        if cid != review.case_id:
            prev_c = review.case_id
            review.case_id = cid
            changes["case_id"] = {"from": prev_c, "to": cid}
            _record_history(db, review, user, "CASE_LINKED", details={"from": prev_c, "to": cid})

    # 4. Notes, observations, limitations, supporting txns
    if payload.get("reviewer_observations") is not None:
        review.reviewer_observations = payload["reviewer_observations"]
        changes["reviewer_observations"] = True
    if payload.get("limitations") is not None:
        review.limitations = payload["limitations"]
        changes["limitations"] = True
    if payload.get("supporting_txn_ids") is not None:
        txn_ids = [t.strip() for t in payload["supporting_txn_ids"] if t and t.strip()]
        if txn_ids:
            existing_txns = {r[0] for r in db.query(Transaction.txn_id).filter(Transaction.txn_id.in_(txn_ids)).all()}
            missing = sorted(set(txn_ids) - existing_txns)
            if missing:
                raise HTTPException(status_code=400, detail=f"Unknown transaction ID(s): {', '.join(missing)}.")
        review.supporting_txn_ids_json = list(dict.fromkeys(txn_ids))
        changes["supporting_txn_ids"] = review.supporting_txn_ids_json

    # 5. KYC assessment
    if payload.get("kyc_profile_assessment") is not None:
        kyc_val = str(payload["kyc_profile_assessment"]).strip().upper()
        if kyc_val and kyc_val not in KYC_ASSESSMENTS:
            raise HTTPException(status_code=400, detail=f"Invalid kyc_profile_assessment '{kyc_val}'.")
        review.kyc_profile_assessment = kyc_val or None
        changes["kyc_profile_assessment"] = review.kyc_profile_assessment

    # 6. Device & account access summary (strictly forbid secrets/passwords/OTPs)
    if payload.get("device_access_summary") is not None:
        _sanitize_no_secrets(payload["device_access_summary"])
        review.device_access_summary_json = payload["device_access_summary"]
        changes["device_access_summary"] = True

    # 7. Involvement findings
    if payload.get("involvement_findings") is not None:
        _sanitize_no_secrets(payload["involvement_findings"])
        review.involvement_findings_json = payload["involvement_findings"]
        changes["involvement_findings"] = True

    # 8. Evidence checks
    if payload.get("evidence_checks"):
        existing_checks = {
            c.check_type: c
            for c in db.query(VerificationEvidenceCheck)
            .filter(VerificationEvidenceCheck.verification_id == verification_id)
            .all()
        }
        updated_check_types = []
        for chk in payload["evidence_checks"]:
            ctype = str(chk["check_type"]).strip().upper()
            cstatus = str(chk["status"]).strip().upper()
            if ctype not in CHECK_TYPES:
                raise HTTPException(status_code=400, detail=f"Invalid check_type '{ctype}'.")
            if cstatus not in CHECK_STATUSES:
                raise HTTPException(status_code=400, detail=f"Invalid evidence check status '{cstatus}'.")

            ev_refs = chk.get("evidence_refs")
            if ev_refs is not None:
                _validate_evidence_ids(db, user, ev_refs)

            txn_refs = chk.get("supporting_txn_ids")
            if txn_refs:
                existing_txns = {r[0] for r in db.query(Transaction.txn_id).filter(Transaction.txn_id.in_(txn_refs)).all()}
                missing_txns = sorted(set(txn_refs) - existing_txns)
                if missing_txns:
                    raise HTTPException(status_code=400, detail=f"Unknown transaction ID(s) in check '{ctype}': {', '.join(missing_txns)}.")

            if chk.get("structured_data") is not None:
                _sanitize_no_secrets(chk["structured_data"])

            row = existing_checks.get(ctype)
            if not row:
                row = VerificationEvidenceCheck(verification_id=verification_id, check_type=ctype, updated_at=now)
                db.add(row)
            row.status = cstatus
            if chk.get("notes") is not None:
                row.notes = chk["notes"]
            if ev_refs is not None:
                row.evidence_refs_json = list(dict.fromkeys(ev_refs))
                # Also merge into review.linked_evidence_ids_json
                merged = list(dict.fromkeys((review.linked_evidence_ids_json or []) + row.evidence_refs_json))
                review.linked_evidence_ids_json = merged
            if txn_refs is not None:
                row.supporting_txn_ids_json = list(dict.fromkeys(txn_refs))
            if chk.get("structured_data") is not None:
                row.structured_data_json = chk["structured_data"]
            row.updated_by = user.user_id
            row.updated_at = now
            updated_check_types.append({"check_type": ctype, "status": cstatus})

        changes["evidence_checks"] = updated_check_types
        _record_history(
            db, review, user, "CHECK_UPDATED",
            prev_status=review.workflow_status, new_status=review.workflow_status,
            details={"checks": updated_check_types},
        )
        _append_verify_audit(
            db, review, user, "VERIFY_CHECK_UPDATED",
            f"Updated {len(updated_check_types)} evidence check(s) on {verification_id}.",
            {"checks": updated_check_types},
        )

    review.updated_at = now
    db.commit()
    db.refresh(review)
    return review


def _validate_evidence_ids(db: Session, user: UserContext, evidence_ids: List[str]) -> List[DigitalEvidence]:
    if not evidence_ids:
        return []
    unique_ids = list(dict.fromkeys(e.strip() for e in evidence_ids if e and e.strip()))
    rows = db.query(DigitalEvidence).filter(DigitalEvidence.evidence_id.in_(unique_ids)).all()
    found_map = {r.evidence_id: r for r in rows}
    missing = [eid for eid in unique_ids if eid not in found_map]
    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid Evidence Vault reference(s): {', '.join(missing)}.",
        )
    for ev in rows:
        if ev.case_id:
            case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == ev.case_id).first()
            assert_case_access(user, ev.case_id, case_obj.allowed_roles_json if case_obj else None)
    return rows


def associate_evidence_with_review(
    db: Session,
    verification_id: str,
    user: UserContext,
    evidence_id: str,
    check_type: Optional[str] = "TRANSACTION_PURPOSE",
    manual_validation_status: str = "UNVALIDATED",
    notes: Optional[str] = None,
    linked_txn_id: Optional[str] = None,
) -> VerificationReview:
    review = db.query(VerificationReview).filter(VerificationReview.verification_id == verification_id).first()
    if not review:
        raise HTTPException(status_code=404, detail=f"Verification review '{verification_id}' not found.")
    _assert_review_access(db, review, user)

    if review.workflow_status == "REVIEW_COMPLETED":
        raise HTTPException(status_code=409, detail="Cannot associate evidence on a completed review. Reopen the review first.")

    val_status = manual_validation_status.strip().upper()
    if val_status not in MANUAL_DOC_VALIDATION_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid manual_validation_status '{val_status}'.")

    ev_rows = _validate_evidence_ids(db, user, [evidence_id])
    ev = ev_rows[0]

    if linked_txn_id:
        txn = db.query(Transaction).filter(Transaction.txn_id == linked_txn_id).first()
        if not txn:
            raise HTTPException(status_code=400, detail=f"Transaction '{linked_txn_id}' not found.")

    now = datetime.datetime.utcnow()
    current_ids = list(review.linked_evidence_ids_json or [])
    if evidence_id not in current_ids:
        current_ids.append(evidence_id)
    review.linked_evidence_ids_json = current_ids

    if linked_txn_id:
        txns = list(review.supporting_txn_ids_json or [])
        if linked_txn_id not in txns:
            txns.append(linked_txn_id)
        review.supporting_txn_ids_json = txns

    # Move OPEN -> EVIDENCE_COLLECTION automatically if still OPEN
    prev_st = review.workflow_status
    if review.workflow_status == "OPEN":
        review.workflow_status = "EVIDENCE_COLLECTION"

    target_check = (check_type or "TRANSACTION_PURPOSE").strip().upper()
    if target_check not in CHECK_TYPES:
        raise HTTPException(status_code=400, detail=f"Invalid check_type '{target_check}'.")

    chk = (
        db.query(VerificationEvidenceCheck)
        .filter(
            VerificationEvidenceCheck.verification_id == verification_id,
            VerificationEvidenceCheck.check_type == target_check,
        )
        .first()
    )
    if chk:
        refs = list(chk.evidence_refs_json or [])
        if evidence_id not in refs:
            refs.append(evidence_id)
        chk.evidence_refs_json = refs
        sdata = dict(chk.structured_data_json or {})
        validations = dict(sdata.get("evidence_validations") or {})
        validations[evidence_id] = {
            "manual_validation_status": val_status,
            "notes": (notes or "").strip(),
            "linked_txn_id": linked_txn_id,
            "validated_by": user.user_id,
            "validated_at": _iso_utc(now),
            "integrity_note": "SHA-256 hash verifies file integrity only, not factual truthfulness or document authenticity.",
        }
        sdata["evidence_validations"] = validations
        chk.structured_data_json = sdata
        chk.updated_by = user.user_id
        chk.updated_at = now

    # Log access on the Digital Evidence Vault item
    db.add(
        EvidenceAccessLog(
            evidence_id=evidence_id,
            actor=user.user_id,
            action="NOTE_ADDED",
            notes=f"Linked to VERIFY review {verification_id} ({target_check}, validation={val_status}). {notes or ''}".strip(),
        )
    )

    _record_history(
        db, review, user, "EVIDENCE_LINKED",
        prev_status=prev_st, new_status=review.workflow_status,
        justification=notes,
        details={
            "evidence_id": evidence_id,
            "filename": ev.filename,
            "sha256_hash": ev.sha256_hash,
            "check_type": target_check,
            "manual_validation_status": val_status,
            "linked_txn_id": linked_txn_id,
        },
    )
    _append_verify_audit(
        db, review, user, "VERIFY_EVIDENCE_LINKED",
        f"Linked evidence {evidence_id} ({ev.filename}) to VERIFY review {verification_id} ({target_check}).",
        {"evidence_id": evidence_id, "sha256_hash": ev.sha256_hash, "check_type": target_check, "manual_validation_status": val_status},
    )
    review.updated_at = now
    db.commit()
    db.refresh(review)
    return review


def record_verification_decision(
    db: Session,
    verification_id: str,
    user: UserContext,
    assessment: str,
    justification: str,
    supporting_evidence_ids: Optional[List[str]] = None,
    supporting_txn_ids: Optional[List[str]] = None,
    limitations: Optional[str] = None,
) -> VerificationReview:
    review = db.query(VerificationReview).filter(VerificationReview.verification_id == verification_id).first()
    if not review:
        raise HTTPException(status_code=404, detail=f"Verification review '{verification_id}' not found.")
    _assert_review_access(db, review, user)

    if review.workflow_status == "REVIEW_COMPLETED":
        raise HTTPException(
            status_code=409,
            detail="Review is already completed. Reopen the review with justification before recording a new assessment.",
        )

    norm_assessment = assessment.strip().upper()
    if norm_assessment not in VERIFY_ASSESSMENTS:
        raise HTTPException(status_code=400, detail=f"Invalid assessment '{norm_assessment}'.")

    clean_justification = (justification or "").strip()
    if len(clean_justification) < 15:
        raise HTTPException(
            status_code=400,
            detail="A meaningful justification (at least 15 characters) is required to complete a verification assessment.",
        )

    # Validate any newly passed evidence/txn refs
    if supporting_evidence_ids:
        _validate_evidence_ids(db, user, supporting_evidence_ids)
        review.linked_evidence_ids_json = list(dict.fromkeys((review.linked_evidence_ids_json or []) + supporting_evidence_ids))

    if supporting_txn_ids:
        existing_txns = {r[0] for r in db.query(Transaction.txn_id).filter(Transaction.txn_id.in_(supporting_txn_ids)).all()}
        missing = sorted(set(supporting_txn_ids) - existing_txns)
        if missing:
            raise HTTPException(status_code=400, detail=f"Unknown supporting transaction ID(s): {', '.join(missing)}.")
        review.supporting_txn_ids_json = list(dict.fromkeys((review.supporting_txn_ids_json or []) + supporting_txn_ids))

    checks = (
        db.query(VerificationEvidenceCheck)
        .filter(VerificationEvidenceCheck.verification_id == verification_id)
        .all()
    )
    checks_by_type = {c.check_type: c for c in checks}
    all_ev_refs = set(review.linked_evidence_ids_json or [])
    all_txn_refs = set(review.supporting_txn_ids_json or [])
    for c in checks:
        all_ev_refs.update(c.evidence_refs_json or [])
        all_txn_refs.update(c.supporting_txn_ids_json or [])

    # Substantive assessment guards
    if norm_assessment != "INSUFFICIENT_EVIDENCE":
        if not all_ev_refs and not all_txn_refs:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Substantive assessment '{norm_assessment}' requires at least one supporting Evidence Vault "
                    f"reference or transaction reference. Use INSUFFICIENT_EVIDENCE when reliable evidence is unavailable."
                ),
            )
        if norm_assessment in {"SUSPECTED_KNOWING_MULE_ACTIVITY", "SUSPECTED_UNWITTING_MULE_ACTIVITY"}:
            inv_chk = checks_by_type.get("ACCOUNT_HOLDER_INVOLVEMENT")
            if not inv_chk or inv_chk.status == "NOT_REVIEWED":
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"Assessment '{norm_assessment}' requires completing the Account Holder Involvement "
                        f"evidence check with corroborating evidence."
                    ),
                )
            if not all_ev_refs:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"Assessment '{norm_assessment}' requires corroborating Digital Evidence Vault reference(s) "
                        f"in addition to transaction records."
                    ),
                )

    now = datetime.datetime.utcnow()
    prev_status = review.workflow_status
    prev_assessment = review.assessment

    review.workflow_status = "REVIEW_COMPLETED"
    review.assessment = norm_assessment
    review.assessment_justification = clean_justification
    if limitations is not None:
        review.limitations = limitations.strip() or None
    review.completed_by = user.user_id
    review.completed_at = now
    review.updated_at = now

    _record_history(
        db,
        review,
        user,
        action_type="DECISION_RECORDED",
        prev_status=prev_status,
        new_status="REVIEW_COMPLETED",
        prev_assessment=prev_assessment,
        new_assessment=norm_assessment,
        justification=clean_justification,
        details={
            "supporting_evidence_ids": sorted(all_ev_refs),
            "supporting_txn_ids": sorted(all_txn_refs),
            "original_detect_score_preserved": review.original_detect_score,
            "original_detect_priority_preserved": review.original_detect_priority,
        },
    )
    _append_verify_audit(
        db,
        review,
        user,
        action_type="VERIFY_DECISION_RECORDED",
        description=(
            f"Completed VERIFY review {verification_id} with assessment '{norm_assessment}'. "
            f"Original DETECT score ({review.original_detect_score}) preserved unchanged."
        ),
        payload={
            "assessment": norm_assessment,
            "justification": clean_justification,
            "supporting_evidence_ids": sorted(all_ev_refs),
            "supporting_txn_ids": sorted(all_txn_refs),
            "original_detect_score": review.original_detect_score,
        },
    )
    db.commit()
    db.refresh(review)
    return review


def reopen_verification_review(
    db: Session,
    verification_id: str,
    user: UserContext,
    justification: str,
    target_status: str = "UNDER_REVIEW",
) -> VerificationReview:
    review = db.query(VerificationReview).filter(VerificationReview.verification_id == verification_id).first()
    if not review:
        raise HTTPException(status_code=404, detail=f"Verification review '{verification_id}' not found.")
    _assert_review_access(db, review, user)

    if review.workflow_status != "REVIEW_COMPLETED":
        raise HTTPException(status_code=409, detail="Only completed verification reviews can be reopened.")

    clean_j = (justification or "").strip()
    if len(clean_j) < 10:
        raise HTTPException(status_code=400, detail="Reopening a review requires a justification (at least 10 characters).")

    norm_target = target_status.strip().upper()
    if norm_target not in REOPEN_TARGET_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid reopen target_status '{norm_target}'.")

    now = datetime.datetime.utcnow()
    prev_status = review.workflow_status
    prev_assessment = review.assessment
    review.workflow_status = norm_target
    review.updated_at = now

    _record_history(
        db,
        review,
        user,
        action_type="REVIEW_REOPENED",
        prev_status=prev_status,
        new_status=norm_target,
        prev_assessment=prev_assessment,
        new_assessment=review.assessment,
        justification=clean_j,
    )
    _append_verify_audit(
        db,
        review,
        user,
        action_type="VERIFY_REVIEW_REOPENED",
        description=f"Reopened VERIFY review {verification_id} ({prev_status} -> {norm_target}). Reason: {clean_j}",
        payload={"previous_status": prev_status, "new_status": norm_target, "previous_assessment": prev_assessment, "justification": clean_j},
    )
    db.commit()
    db.refresh(review)
    return review


def link_or_create_investigation_case(
    db: Session,
    verification_id: str,
    user: UserContext,
    case_id: Optional[str] = None,
    title: Optional[str] = None,
    priority: str = "HIGH",
    notes: Optional[str] = None,
) -> Dict[str, Any]:
    review = db.query(VerificationReview).filter(VerificationReview.verification_id == verification_id).first()
    if not review:
        raise HTTPException(status_code=404, detail=f"Verification review '{verification_id}' not found.")
    _assert_review_access(db, review, user)

    if case_id:
        case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
        if not case_obj:
            raise HTTPException(status_code=404, detail=f"Investigation case '{case_id}' not found.")
        assert_case_access(user, case_id, case_obj.allowed_roles_json)
    else:
        acc = db.query(Account).filter(Account.account_id == review.account_id).first()
        cust = db.query(Customer).filter(Customer.customer_id == acc.customer_id).first() if acc else None
        new_case_id = f"CASE_VER_{uuid.uuid4().hex[:8].upper()}"
        case_obj = InvestigationCase(
            case_id=new_case_id,
            alert_id=None,
            title=(title or f"VERIFY Review Investigation — {review.account_id}").strip(),
            priority=priority.upper(),
            assigned_to=review.assigned_investigator or user.user_id,
            fiu_workflow_status="DRAFT",
            planner_mode="manual",
            status="OPEN",
            final_risk_score=0.0,
            final_risk_band=review.original_detect_priority,
            final_decision="REVIEW",
            sar_narrative_json={
                "subject_name": cust.full_name if cust else review.account_id,
                "subject_accounts": [review.account_id],
                "detect_reference": {
                    "detect_evaluation_id": review.detect_evaluation_id,
                    "original_detect_score": review.original_detect_score,
                    "original_detect_priority": review.original_detect_priority,
                    "verification_id": review.verification_id,
                },
                "filing_decision": {"decision": "PENDING", "reasons": [notes] if notes else []},
            },
        )
        db.add(case_obj)
        db.flush()

        # Seed initial case audit entry on its chain
        ts = datetime.datetime.utcnow()
        actor = f"VerifyInvestigator ({user.user_id})"
        payload = {"case_id": new_case_id, "verification_id": review.verification_id, "account_id": review.account_id}
        db.add(
            AuditLog(
                case_id=new_case_id,
                alert_id=None,
                actor=actor,
                action_type="CASE_CREATED_FROM_VERIFY",
                description=f"Opened investigation case {new_case_id} from VERIFY review {review.verification_id}.",
                input_payload={"verification_id": review.verification_id},
                output_payload=payload,
                execution_time_ms=0.0,
                verification_hash=entry_hash(actor, "CASE_CREATED_FROM_VERIFY", ts, payload, GENESIS_HASH),
                prev_hash=GENESIS_HASH,
                timestamp=ts,
            )
        )
        if notes and notes.strip():
            db.add(
                CaseComment(
                    case_id=new_case_id,
                    author=user.user_id,
                    author_role=user.role,
                    comment_type="OBSERVATION",
                    body=notes.strip(),
                    linked_account_id=review.account_id,
                )
            )

    prev_case_id = review.case_id
    review.case_id = case_obj.case_id
    review.updated_at = datetime.datetime.utcnow()

    _record_history(
        db, review, user, "CASE_LINKED",
        prev_status=review.workflow_status, new_status=review.workflow_status,
        justification=notes,
        details={"previous_case_id": prev_case_id, "case_id": case_obj.case_id},
    )
    _append_verify_audit(
        db, review, user, "VERIFY_CASE_LINKED",
        f"Linked VERIFY review {verification_id} to investigation case {case_obj.case_id}.",
        {"case_id": case_obj.case_id},
    )
    db.commit()
    return {"verification_id": review.verification_id, "case_id": case_obj.case_id, "title": case_obj.title}


# ---------------------------------------------------------------------------
# Component Context Builders & Serialization
# ---------------------------------------------------------------------------


def _build_source_of_funds_component(
    db: Session,
    review: VerificationReview,
    detect_detail: Dict[str, Any],
) -> Dict[str, Any]:
    q = db.query(Transaction).filter(
        or_(
            Transaction.sender_account_id == review.account_id,
            Transaction.receiver_account_id == review.account_id,
        )
    )
    if review.dataset_scope == ACTIVE_LEDGER_SCOPE:
        q = q.filter(
            (Transaction.source_dataset.is_(None))
            | (Transaction.source_dataset != VALIDATION_DATASET_SCOPE)
        )
    else:
        q = q.filter(Transaction.source_dataset == review.dataset_scope)

    txns = q.order_by(Transaction.timestamp.asc(), Transaction.txn_id.asc()).limit(250).all()

    r1 = (detect_detail.get("rule_results") or {}).get("complaint_convergence") or {}
    complaint_reported_txns = set(r1.get("reported_txn_ids") or [])
    complaint_subsequent_txns = set(r1.get("subsequent_txn_ids") or [])

    incoming = []
    outgoing = []
    source_accounts: Set[str] = set()
    intermediary_accounts: Set[str] = set()

    for p in r1.get("directed_paths") or []:
        accs = p.get("path_accounts") or []
        if len(accs) == 3:
            intermediary_accounts.add(accs[1])

    for t in txns:
        if t.sender_account_id == t.receiver_account_id:
            continue
        is_completed = (t.txn_status or "").upper() == "COMPLETED"
        if t.txn_id in complaint_reported_txns:
            rel_class = "CONFIRMED_COMPLAINT_LINKED"
        elif t.txn_id in complaint_subsequent_txns:
            rel_class = "CONFIRMED_TRANSACTION_RELATIONSHIP"
        elif is_completed:
            rel_class = "CONFIRMED_TRANSACTION_RELATIONSHIP"
        else:
            rel_class = "UNCONFIRMED_RELATIONSHIP"

        item = {
            "txn_id": t.txn_id,
            "sender_account_id": t.sender_account_id,
            "receiver_account_id": t.receiver_account_id,
            "amount": fmt_money(to_decimal(t.amount)),
            "currency": t.currency or "INR",
            "txn_type": t.txn_type,
            "channel": t.channel,
            "txn_status": t.txn_status or "COMPLETED",
            "timestamp_utc": _iso_utc(t.timestamp),
            "evidence_ref": t.evidence_ref,
            "relationship_classification": rel_class,
        }
        if t.receiver_account_id == review.account_id:
            incoming.append(item)
            source_accounts.add(t.sender_account_id)
        else:
            outgoing.append(item)

    coverage_gaps: List[str] = []
    if r1.get("status") == "INSUFFICIENT_EVIDENCE":
        coverage_gaps.append("Authoritative complaint-to-transaction links are unavailable in this dataset scope.")
    r3 = (detect_detail.get("rule_results") or {}).get("frequency_spike") or {}
    if r3.get("coverage_limitations"):
        coverage_gaps.append(r3["coverage_limitations"])
    if not incoming:
        coverage_gaps.append("No completed incoming transfers observed for this account in the evaluated scope.")

    return {
        "incoming_transactions": incoming,
        "outgoing_transactions": outgoing,
        "observable_source_accounts": sorted(source_accounts),
        "intermediary_accounts": sorted(intermediary_accounts),
        "verified_complaint_paths": r1.get("directed_paths") or [],
        "coverage_gaps": coverage_gaps,
        "attribution_notice": (
            "A transaction path or counterparty link does not prove that every associated transfer is fraudulent, "
            "nor does it establish exact fraud-proceeds attribution without independent attribution evidence."
        ),
    }


def _build_kyc_profile_component(db: Session, review: VerificationReview) -> Dict[str, Any]:
    acc = db.query(Account).filter(Account.account_id == review.account_id).first()
    cust = db.query(Customer).filter(Customer.customer_id == acc.customer_id).first() if acc else None
    return {
        "customer_id": cust.customer_id if cust else None,
        "full_name": cust.full_name if cust else review.account_id,
        "kyc_status": cust.kyc_status if cust else "UNKNOWN",
        "occupation": cust.occupation if cust else None,
        "kyc_notes": cust.kyc_notes if cust else None,
        "account_id": review.account_id,
        "account_type": acc.account_type if acc else None,
        "account_status": acc.status if acc else None,
        "account_opened_at": _iso_utc(acc.opened_at) if (acc and acc.opened_at) else None,
        "currency": acc.currency if acc else "INR",
        "investigator_kyc_assessment": review.kyc_profile_assessment,
        "allowed_kyc_assessments": list(KYC_ASSESSMENTS),
        "governance_notice": (
            "A verified KYC status does not establish the legitimacy of all transactions. "
            "Do not infer expected transaction behaviour from occupation alone or use protected demographic attributes."
        ),
    }


def _build_device_access_component(
    review: VerificationReview,
    linked_evidence_docs: List[Dict[str, Any]],
) -> Dict[str, Any]:
    summary = dict(review.device_access_summary_json or {})
    records = summary.get("records") or []
    device_docs = [
        d for d in linked_evidence_docs
        if any(t.lower() in {"device", "login", "session", "ato", "security", "access"} for t in (d.get("tags") or []))
    ]
    available = bool(summary.get("available")) or len(records) > 0 or len(device_docs) > 0
    return {
        "available": available,
        "notice": (
            summary.get("notice")
            if available and summary.get("notice")
            else ("Bank-provided security/device evidence attached." if available else "Device and account-access evidence unavailable.")
        ),
        "records": records,
        "linked_security_evidence": device_docs,
        "is_synthetic": bool(review.is_synthetic),
        "collection_policy": (
            "SentinelGraph does not claim live banking/device telemetry access and never collects passwords, OTPs, or authentication secrets."
        ),
    }


def serialize_verification_summary(
    db: Session,
    review: VerificationReview,
) -> Dict[str, Any]:
    ev_count = len(review.linked_evidence_ids_json or [])
    checks = (
        db.query(VerificationEvidenceCheck)
        .filter(VerificationEvidenceCheck.verification_id == review.verification_id)
        .all()
    )
    reviewed_checks = sum(1 for c in checks if c.status not in {"NOT_REVIEWED"})
    return {
        "verification_id": review.verification_id,
        "account_id": review.account_id,
        "detect_evaluation_id": review.detect_evaluation_id,
        "case_id": review.case_id,
        "dataset_scope": review.dataset_scope,
        "original_detect_score": review.original_detect_score,
        "original_detect_priority": review.original_detect_priority,
        "workflow_status": review.workflow_status,
        "assessment": review.assessment,
        "assigned_investigator": review.assigned_investigator,
        "linked_evidence_count": ev_count,
        "checks_reviewed_count": reviewed_checks,
        "total_checks_count": len(CHECK_TYPES),
        "is_synthetic": bool(review.is_synthetic),
        "created_at": _iso_utc(review.created_at),
        "updated_at": _iso_utc(review.updated_at),
        "completed_at": _iso_utc(review.completed_at) if review.completed_at else None,
        "completed_by": review.completed_by,
        "assessment_source": "VERIFY Evidence Assessment",
    }


def serialize_verification_detail(
    db: Session,
    review: VerificationReview,
    user: UserContext,
) -> Dict[str, Any]:
    _assert_review_access(db, review, user)

    detect_ev = (
        db.query(DetectEvaluation)
        .filter(DetectEvaluation.evaluation_id == review.detect_evaluation_id)
        .first()
    )
    detect_detail = (
        serialize_detect_evaluation(db, detect_ev, include_detail=True)
        if detect_ev
        else None
    )

    checks = (
        db.query(VerificationEvidenceCheck)
        .filter(VerificationEvidenceCheck.verification_id == review.verification_id)
        .all()
    )
    check_order = {t: i for i, t in enumerate(CHECK_TYPES)}
    checks.sort(key=lambda c: check_order.get(c.check_type, 99))

    linked_ids = list(review.linked_evidence_ids_json or [])
    ev_docs_rows = (
        db.query(DigitalEvidence)
        .filter(DigitalEvidence.evidence_id.in_(linked_ids))
        .all()
        if linked_ids
        else []
    )
    # Build validation metadata map from checks
    validation_meta: Dict[str, Dict[str, Any]] = {}
    for c in checks:
        vals = (c.structured_data_json or {}).get("evidence_validations") or {}
        validation_meta.update(vals)

    linked_evidence_docs = [
        {
            "evidence_id": e.evidence_id,
            "filename": e.filename,
            "content_type": e.content_type,
            "file_size_bytes": e.file_size_bytes,
            "sha256_hash": e.sha256_hash,
            "description": e.description,
            "tags": e.tags_json or [],
            "uploaded_by": e.uploaded_by,
            "case_id": e.case_id,
            "account_id": e.account_id,
            "txn_id": e.txn_id,
            "created_at": _iso_utc(e.created_at),
            "manual_validation_status": (validation_meta.get(e.evidence_id) or {}).get("manual_validation_status", "UNVALIDATED"),
            "validation_notes": (validation_meta.get(e.evidence_id) or {}).get("notes", ""),
            "integrity_notice": "SHA-256 hash verifies file integrity only, not factual truthfulness.",
        }
        for e in ev_docs_rows
    ]

    history_rows = (
        db.query(VerificationDecisionHistory)
        .filter(VerificationDecisionHistory.verification_id == review.verification_id)
        .order_by(VerificationDecisionHistory.timestamp.desc(), VerificationDecisionHistory.id.desc())
        .all()
    )

    case_summary = None
    if review.case_id:
        case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == review.case_id).first()
        if case_obj:
            tasks_cnt = db.query(CaseTask).filter(CaseTask.case_id == case_obj.case_id).count()
            comments_cnt = db.query(CaseComment).filter(CaseComment.case_id == case_obj.case_id).count()
            case_summary = {
                "case_id": case_obj.case_id,
                "title": case_obj.title or case_obj.subject_name or case_obj.case_id,
                "status": case_obj.status,
                "priority": case_obj.priority or case_obj.final_risk_band,
                "assigned_to": case_obj.assigned_to,
                "tasks_count": tasks_cnt,
                "comments_count": comments_cnt,
            }

    return {
        **serialize_verification_summary(db, review),
        "assessment_justification": review.assessment_justification,
        "reviewer_observations": review.reviewer_observations,
        "limitations": review.limitations,
        "linked_evidence_ids": linked_ids,
        "supporting_txn_ids": list(review.supporting_txn_ids_json or []),
        "kyc_profile_assessment": review.kyc_profile_assessment,
        "involvement_findings": review.involvement_findings_json or {},
        "detect_evaluation": detect_detail,
        "comparison": {
            "detect_label": "DETECT Investigation Priority Score",
            "detect_score": review.original_detect_score,
            "detect_priority": review.original_detect_priority,
            "verify_label": "VERIFY Evidence Assessment",
            "verify_assessment": review.assessment or "PENDING_ASSESSMENT",
            "workflow_status": review.workflow_status,
            "immutability_notice": (
                f"Original DETECT score ({review.original_detect_score}) remains unchanged for auditability."
            ),
        },
        "components": {
            "source_of_funds": _build_source_of_funds_component(db, review, detect_detail or {}),
            "customer_kyc_profile": _build_kyc_profile_component(db, review),
            "device_account_access": _build_device_access_component(review, linked_evidence_docs),
            "transaction_purpose": {
                "linked_evidence": linked_evidence_docs,
                "integrity_disclaimer": (
                    "An uploaded document is not automatically verified or authentic merely because its SHA-256 hash is valid. "
                    "A hash establishes file integrity, not truthfulness."
                ),
            },
            "account_holder_involvement": {
                "findings": review.involvement_findings_json or {},
                "allowed_assessments": list(VERIFY_ASSESSMENTS),
                "human_review_policy": (
                    "Any assessment of knowing or unwitting involvement requires an authorized human reviewer "
                    "and corroborating evidence. Automatic guilt classifications are never generated."
                ),
            },
        },
        "evidence_checks": [
            {
                "check_type": c.check_type,
                "status": c.status,
                "notes": c.notes,
                "evidence_refs": c.evidence_refs_json or [],
                "supporting_txn_ids": c.supporting_txn_ids_json or [],
                "structured_data": c.structured_data_json or {},
                "updated_by": c.updated_by,
                "updated_at": _iso_utc(c.updated_at),
            }
            for c in checks
        ],
        "linked_case": case_summary,
        "decision_history": [
            {
                "id": h.id,
                "action_type": h.action_type,
                "previous_status": h.previous_status,
                "new_status": h.new_status,
                "previous_assessment": h.previous_assessment,
                "new_assessment": h.new_assessment,
                "justification": h.justification,
                "details": h.details_json or {},
                "actor": h.actor,
                "actor_role": h.actor_role,
                "timestamp": _iso_utc(h.timestamp),
            }
            for h in history_rows
        ],
    }
