"""SentinelGraph DETECT API Router (`/api/detect/*`)."""
from __future__ import annotations

import datetime
import uuid
from typing import Dict, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.db.models import (
    Account,
    Complaint,
    ComplaintTransactionLink,
    Customer,
    DatasetCoverage,
    DetectEvaluation,
    Transaction,
    VerificationReview,
)
from app.db.session import get_db
from app.schemas.detect import (
    CreateComplaintLinkRequest,
    RegisterCoverageRequest,
    RunDetectEvaluationRequest,
)
from app.security import UserContext, get_user_context, require_write_access
from app.services.detect_engine import (
    ACTIVE_LEDGER_SCOPE,
    ensure_latest_evaluations,
    get_detect_summary,
    run_detect_evaluation,
    serialize_detect_evaluation,
)
from app.services.detect_validation_fixtures import seed_detect_verify_validation_dataset

router = APIRouter(prefix="/detect", tags=["SentinelGraph DETECT"])


@router.get("/summary")
def detect_summary(
    dataset_scope: str = Query(default=ACTIVE_LEDGER_SCOPE),
    db: Session = Depends(get_db),
    _user: UserContext = Depends(get_user_context),
):
    return get_detect_summary(db, dataset_scope=dataset_scope)


@router.get("/accounts")
def list_detect_accounts(
    dataset_scope: str = Query(default=ACTIVE_LEDGER_SCOPE),
    search: Optional[str] = Query(default=None),
    priority: Optional[str] = Query(default=None, description="HIGH, MEDIUM, or LOW"),
    data_sufficiency: Optional[str] = Query(default=None),
    rule_matched: Optional[str] = Query(
        default=None,
        description="Filter by matched rule: COMPLAINT_CONVERGENCE, RAPID_OUTFLOW, FREQUENCY_SPIKE, MULTI_SENDER_OUTFLOW",
    ),
    sort_by: str = Query(default="total_score", description="total_score, account_id, priority_band, evaluated_at"),
    sort_dir: str = Query(default="desc", description="asc or desc"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    _user: UserContext = Depends(get_user_context),
):
    rows = ensure_latest_evaluations(db, dataset_scope=dataset_scope)

    acc_ids = [r.account_id for r in rows]
    accs = db.query(Account).filter(Account.account_id.in_(acc_ids)).all() if acc_ids else []
    cust_ids = list({a.customer_id for a in accs})
    custs = db.query(Customer).filter(Customer.customer_id.in_(cust_ids)).all() if cust_ids else []
    cust_map = {c.customer_id: c for c in custs}
    account_map: Dict[str, Tuple[Account, Optional[Customer]]] = {
        a.account_id: (a, cust_map.get(a.customer_id)) for a in accs
    }

    ver_rows = (
        db.query(VerificationReview)
        .filter(
            VerificationReview.account_id.in_(acc_ids),
            VerificationReview.dataset_scope == dataset_scope,
        )
        .order_by(VerificationReview.id.desc())
        .all()
        if acc_ids
        else []
    )
    ver_map: Dict[str, VerificationReview] = {}
    for v in ver_rows:
        if v.account_id not in ver_map:
            ver_map[v.account_id] = v

    items = [
        serialize_detect_evaluation(db, r, include_detail=False, account_map=account_map, verification_map=ver_map)
        for r in rows
    ]

    if search and search.strip():
        q = search.strip().lower()
        items = [
            it for it in items
            if q in it["account_id"].lower()
            or q in (it.get("holder_name") or "").lower()
            or q in (it.get("customer_id") or "").lower()
            or q in (it.get("account_type") or "").lower()
        ]

    if priority and priority.strip():
        p = priority.strip().upper()
        items = [it for it in items if it["priority_band"] == p]

    if data_sufficiency and data_sufficiency.strip():
        ds = data_sufficiency.strip().upper()
        items = [it for it in items if it["data_sufficiency"] == ds]

    if rule_matched and rule_matched.strip():
        rm = rule_matched.strip().upper()
        rule_field_map = {
            "COMPLAINT_CONVERGENCE": "complaint_convergence_status",
            "RAPID_OUTFLOW": "rapid_outflow_status",
            "FREQUENCY_SPIKE": "frequency_spike_status",
            "MULTI_SENDER_OUTFLOW": "multi_sender_outflow_status",
        }
        field = rule_field_map.get(rm)
        if not field:
            raise HTTPException(status_code=400, detail=f"Unknown rule_matched filter '{rm}'.")
        items = [it for it in items if it[field] == "MATCHED"]

    reverse = sort_dir.lower() != "asc"
    if sort_by == "account_id":
        items.sort(key=lambda x: x["account_id"], reverse=reverse)
    elif sort_by == "priority_band":
        order = {"HIGH": 3, "MEDIUM": 2, "LOW": 1}
        items.sort(key=lambda x: (order.get(x["priority_band"], 0), x["total_score"]), reverse=reverse)
    elif sort_by == "evaluated_at":
        items.sort(key=lambda x: x["evaluated_at"], reverse=reverse)
    else:
        items.sort(key=lambda x: (x["total_score"], x["account_id"]), reverse=reverse)

    total = len(items)
    return {
        "dataset_scope": dataset_scope,
        "total": total,
        "limit": limit,
        "offset": offset,
        "items": items[offset : offset + limit],
    }


@router.get("/accounts/{account_id}")
def get_detect_account_detail(
    account_id: str,
    dataset_scope: str = Query(default=ACTIVE_LEDGER_SCOPE),
    db: Session = Depends(get_db),
    _user: UserContext = Depends(get_user_context),
):
    acc = db.query(Account).filter(Account.account_id == account_id).first()
    if not acc:
        raise HTTPException(status_code=404, detail=f"Account '{account_id}' not found.")

    ev = (
        db.query(DetectEvaluation)
        .filter(
            DetectEvaluation.account_id == account_id,
            DetectEvaluation.dataset_scope == dataset_scope,
        )
        .order_by(DetectEvaluation.id.desc())
        .first()
    )
    if not ev:
        res = run_detect_evaluation(
            db, dataset_scope=dataset_scope, account_ids=[account_id], evaluated_by="on_demand", persist=True
        )
        if not res["evaluations"]:
            raise HTTPException(status_code=404, detail=f"Could not evaluate account '{account_id}'.")
        ev = res["evaluations"][0]

    return serialize_detect_evaluation(db, ev, include_detail=True)


@router.post("/evaluations")
def create_detect_evaluation(
    req: RunDetectEvaluationRequest,
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    res = run_detect_evaluation(
        db,
        dataset_scope=req.dataset_scope,
        account_ids=req.account_ids,
        evaluated_by=user.user_id,
        persist=True,
    )
    return {
        "run_id": res["run_id"],
        "dataset_scope": res["dataset_scope"],
        "rule_config_version": res["rule_config_version"],
        "evaluated_at": res["evaluated_at"],
        "accounts_evaluated": res["accounts_evaluated"],
        "priority_counts": res["priority_counts"],
        "scan_stats": res["scan_stats"],
        "evaluations": [serialize_detect_evaluation(db, ev, include_detail=False) for ev in res["evaluations"]],
    }


@router.get("/evaluations/{evaluation_id}")
def get_detect_evaluation(
    evaluation_id: str,
    db: Session = Depends(get_db),
    _user: UserContext = Depends(get_user_context),
):
    ev = db.query(DetectEvaluation).filter(DetectEvaluation.evaluation_id == evaluation_id).first()
    if not ev:
        raise HTTPException(status_code=404, detail=f"DETECT evaluation '{evaluation_id}' not found.")
    return serialize_detect_evaluation(db, ev, include_detail=True)


@router.post("/complaints/link")
def register_authoritative_complaint_link(
    req: CreateComplaintLinkRequest,
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    """Register an explicit authoritative complaint-to-transaction link for DETECT Rule 1."""
    txn = db.query(Transaction).filter(Transaction.txn_id == req.txn_id).first()
    if not txn:
        raise HTTPException(status_code=404, detail=f"Transaction '{req.txn_id}' not found.")

    scope = req.dataset_scope or txn.source_dataset or "SYNTHETIC_SEED"
    comp = db.query(Complaint).filter(Complaint.complaint_id == req.complaint_id).first()
    if not comp:
        comp = Complaint(
            complaint_id=req.complaint_id.strip(),
            source_system=req.source_system.strip(),
            external_reference=req.external_reference,
            complainant_account_id=req.complainant_account_id or txn.sender_account_id,
            reported_at=datetime.datetime.utcnow(),
            description=req.description,
            dataset_scope=scope,
            provenance_status="AUTHORITATIVE",
            is_synthetic=False,
            created_by=user.user_id,
        )
        db.add(comp)
        db.flush()

    existing_link = (
        db.query(ComplaintTransactionLink)
        .filter(
            ComplaintTransactionLink.complaint_id == comp.complaint_id,
            ComplaintTransactionLink.txn_id == txn.txn_id,
        )
        .first()
    )
    if existing_link:
        raise HTTPException(status_code=409, detail="This complaint-to-transaction link already exists.")

    link = ComplaintTransactionLink(
        link_id=f"LNK_{uuid.uuid4().hex[:10].upper()}",
        complaint_id=comp.complaint_id,
        txn_id=txn.txn_id,
        link_type="REPORTED_ORIGIN",
        provenance_source=req.provenance_source.strip(),
        is_authoritative=True,
        dataset_scope=scope,
        is_synthetic=False,
        linked_by=user.user_id,
    )
    db.add(link)
    db.commit()
    return {
        "link_id": link.link_id,
        "complaint_id": link.complaint_id,
        "txn_id": link.txn_id,
        "dataset_scope": link.dataset_scope,
        "is_authoritative": link.is_authoritative,
    }


@router.post("/coverage")
def register_dataset_coverage(
    req: RegisterCoverageRequest,
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    """Register explicit complete-day IST data coverage attestations for DETECT Rule 3."""
    scope_key = (req.account_id or "*").strip() or "*"
    added = []
    skipped = []
    for raw_date in req.covered_dates_ist:
        try:
            d = datetime.date.fromisoformat(raw_date.strip()).isoformat()
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=f"Invalid ISO date '{raw_date}'. Use YYYY-MM-DD.") from exc
        exists = (
            db.query(DatasetCoverage)
            .filter(
                DatasetCoverage.dataset_scope == req.dataset_scope,
                DatasetCoverage.account_scope_key == scope_key,
                DatasetCoverage.covered_date_ist == d,
            )
            .first()
        )
        if exists:
            skipped.append(d)
            continue
        db.add(
            DatasetCoverage(
                coverage_id=f"COV_{uuid.uuid4().hex[:10].upper()}",
                dataset_scope=req.dataset_scope,
                account_scope_key=scope_key,
                covered_date_ist=d,
                is_complete_day=True,
                coverage_source=req.coverage_source.strip(),
                notes=req.notes,
                is_synthetic=False,
            )
        )
        added.append(d)
    db.commit()
    return {
        "dataset_scope": req.dataset_scope,
        "account_scope_key": scope_key,
        "added_dates_ist": added,
        "already_present_dates_ist": skipped,
        "registered_by": user.user_id,
    }


@router.post("/validation-fixtures/seed")
def seed_validation_dataset(
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    """Idempotently seed isolated synthetic validation Scenarios A–H and VERIFY demo cases."""
    return seed_detect_verify_validation_dataset(db, seeded_by=user.user_id)
