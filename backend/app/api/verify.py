"""SentinelGraph VERIFY API Router (`/api/verify/*`)."""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.db.models import InvestigationCase, VerificationDecisionHistory, VerificationReview
from app.db.session import get_db
from app.schemas.verify import (
    AssociateEvidenceRequest,
    CreateVerificationReviewRequest,
    LinkOrCreateCaseRequest,
    RecordVerificationDecisionRequest,
    ReopenVerificationReviewRequest,
    UpdateVerificationReviewRequest,
)
from app.security import UserContext, assert_case_access, get_user_context, require_write_access
from app.services.detect_engine import _iso_utc
from app.services.verification_service import (
    associate_evidence_with_review,
    create_verification_review,
    link_or_create_investigation_case,
    record_verification_decision,
    reopen_verification_review,
    serialize_verification_detail,
    serialize_verification_summary,
    update_verification_review,
)

router = APIRouter(prefix="/verify", tags=["SentinelGraph VERIFY"])


@router.post("/reviews")
def create_review(
    req: CreateVerificationReviewRequest,
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    review = create_verification_review(
        db,
        user=user,
        account_id=req.account_id,
        detect_evaluation_id=req.detect_evaluation_id,
        dataset_scope=req.dataset_scope,
        case_id=req.case_id,
        assigned_investigator=req.assigned_investigator,
        initial_notes=req.initial_notes,
        get_or_create=req.get_or_create,
    )
    return serialize_verification_detail(db, review, user)


@router.get("/reviews")
def list_reviews(
    dataset_scope: Optional[str] = Query(default=None),
    workflow_status: Optional[str] = Query(default=None),
    assessment: Optional[str] = Query(default=None),
    account_id: Optional[str] = Query(default=None),
    case_id: Optional[str] = Query(default=None),
    assigned_investigator: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    user: UserContext = Depends(get_user_context),
):
    q = db.query(VerificationReview)
    if dataset_scope:
        q = q.filter(VerificationReview.dataset_scope == dataset_scope)
    if workflow_status:
        q = q.filter(VerificationReview.workflow_status == workflow_status.upper())
    if assessment:
        q = q.filter(VerificationReview.assessment == assessment.upper())
    if account_id:
        q = q.filter(VerificationReview.account_id == account_id)
    if case_id:
        case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
        if case_obj:
            assert_case_access(user, case_id, case_obj.allowed_roles_json)
        q = q.filter(VerificationReview.case_id == case_id)
    if assigned_investigator:
        q = q.filter(VerificationReview.assigned_investigator.ilike(f"%{assigned_investigator}%"))

    rows = q.order_by(VerificationReview.updated_at.desc(), VerificationReview.id.desc()).all()

    # Enforce case-level access boundaries on linked cases
    case_ids = {r.case_id for r in rows if r.case_id}
    case_roles_map = {}
    if case_ids:
        for c in db.query(InvestigationCase).filter(InvestigationCase.case_id.in_(case_ids)).all():
            case_roles_map[c.case_id] = c.allowed_roles_json

    visible = [
        r for r in rows
        if not r.case_id or user.can_access_case(r.case_id, case_roles_map.get(r.case_id))
    ]

    total = len(visible)
    sliced = visible[offset : offset + limit]
    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "items": [serialize_verification_summary(db, r) for r in sliced],
    }


@router.get("/reviews/{verification_id}")
def get_review_detail(
    verification_id: str,
    db: Session = Depends(get_db),
    user: UserContext = Depends(get_user_context),
):
    review = db.query(VerificationReview).filter(VerificationReview.verification_id == verification_id).first()
    if not review:
        raise HTTPException(status_code=404, detail=f"Verification review '{verification_id}' not found.")
    return serialize_verification_detail(db, review, user)


@router.patch("/reviews/{verification_id}")
def patch_review(
    verification_id: str,
    req: UpdateVerificationReviewRequest,
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    payload = req.model_dump(exclude_unset=True)
    review = update_verification_review(db, verification_id, user, payload)
    return serialize_verification_detail(db, review, user)


@router.post("/reviews/{verification_id}/evidence")
def associate_evidence(
    verification_id: str,
    req: AssociateEvidenceRequest,
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    review = associate_evidence_with_review(
        db,
        verification_id=verification_id,
        user=user,
        evidence_id=req.evidence_id,
        check_type=req.check_type,
        manual_validation_status=req.manual_validation_status,
        notes=req.notes,
        linked_txn_id=req.linked_txn_id,
    )
    return serialize_verification_detail(db, review, user)


@router.post("/reviews/{verification_id}/decision")
def record_decision(
    verification_id: str,
    req: RecordVerificationDecisionRequest,
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    review = record_verification_decision(
        db,
        verification_id=verification_id,
        user=user,
        assessment=req.assessment,
        justification=req.justification,
        supporting_evidence_ids=req.supporting_evidence_ids,
        supporting_txn_ids=req.supporting_txn_ids,
        limitations=req.limitations,
    )
    return serialize_verification_detail(db, review, user)


@router.post("/reviews/{verification_id}/reopen")
def reopen_review(
    verification_id: str,
    req: ReopenVerificationReviewRequest,
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    review = reopen_verification_review(
        db,
        verification_id=verification_id,
        user=user,
        justification=req.justification,
        target_status=req.target_status,
    )
    return serialize_verification_detail(db, review, user)


@router.get("/reviews/{verification_id}/history")
def get_review_history(
    verification_id: str,
    db: Session = Depends(get_db),
    user: UserContext = Depends(get_user_context),
):
    review = db.query(VerificationReview).filter(VerificationReview.verification_id == verification_id).first()
    if not review:
        raise HTTPException(status_code=404, detail=f"Verification review '{verification_id}' not found.")
    if review.case_id:
        case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == review.case_id).first()
        assert_case_access(user, review.case_id, case_obj.allowed_roles_json if case_obj else None)

    rows = (
        db.query(VerificationDecisionHistory)
        .filter(VerificationDecisionHistory.verification_id == verification_id)
        .order_by(VerificationDecisionHistory.timestamp.desc(), VerificationDecisionHistory.id.desc())
        .all()
    )
    return {
        "verification_id": verification_id,
        "original_detect_score": review.original_detect_score,
        "original_detect_priority": review.original_detect_priority,
        "workflow_status": review.workflow_status,
        "assessment": review.assessment,
        "history": [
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
            for h in rows
        ],
    }


@router.post("/reviews/{verification_id}/case")
def link_or_create_case(
    verification_id: str,
    req: LinkOrCreateCaseRequest,
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    return link_or_create_investigation_case(
        db,
        verification_id=verification_id,
        user=user,
        case_id=req.case_id,
        title=req.title,
        priority=req.priority,
        notes=req.notes,
    )
