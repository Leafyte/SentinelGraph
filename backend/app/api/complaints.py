"""Customer & Mobile Complaint Filing API (`/api/complaints`).

Connects customer-submitted complaints (e.g. from the SentinelGraph Expo mobile app)
directly into the existing `Complaint` and `ComplaintTransactionLink` tables so that
linked ledger transactions immediately participate in SentinelGraph DETECT Rule 1
(Complaint Convergence) and the hash-chained audit trail.
"""
from __future__ import annotations

import datetime
import hashlib
import json
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.agents.auditing import GENESIS_HASH, entry_hash
from app.db.models import (
    Account,
    Alert,
    AuditLog,
    Complaint,
    ComplaintTransactionLink,
    DetectEvaluation,
    DigitalEvidence,
    InvestigationCase,
    Transaction,
)
from app.db.session import get_db
from app.schemas.complaints import COMPLAINT_CATEGORIES, FileComplaintRequest
from app.services.detect_engine import ACTIVE_LEDGER_SCOPE, run_detect_evaluation
from app.services.money import fmt_money, to_decimal

router = APIRouter(prefix="/complaints", tags=["Complaints Portal"])

_META_PREFIX = "[[META:"
_META_SUFFIX = "]]\n"


def _encode_description(meta: Dict[str, Any], body: str) -> str:
    return f"{_META_PREFIX}{json.dumps(meta, separators=(',', ':'))}{_META_SUFFIX}{body.strip()}"


def _decode_description(raw: Optional[str]) -> tuple[Dict[str, Any], str]:
    text = raw or ""
    if text.startswith(_META_PREFIX):
        end = text.find(_META_SUFFIX)
        if end != -1:
            meta_str = text[len(_META_PREFIX) : end]
            body = text[end + len(_META_SUFFIX) :]
            try:
                parsed = json.loads(meta_str)
                if isinstance(parsed, dict):
                    return parsed, body
            except json.JSONDecodeError:
                pass
    return {}, text


def _compute_receipt_hash(complaint: Complaint, txn_id: Optional[str]) -> str:
    payload = "|".join(
        [
            complaint.complaint_id,
            complaint.complainant_account_id or "",
            txn_id or "",
            complaint.created_at.isoformat() if complaint.created_at else "",
        ]
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def ensure_alert_for_complaint(
    db: Session,
    comp: Complaint,
    meta: Optional[Dict[str, Any]] = None,
    txn: Optional[Transaction] = None,
) -> Alert:
    """Create (or return existing) AML Alert row for a customer-filed mobile complaint."""
    alert_id = f"ALT_CMP_{comp.complaint_id.replace('CMP_', '')}"
    existing = db.query(Alert).filter(Alert.alert_id == alert_id).first()
    if existing:
        return existing

    parsed_meta, clean_desc = _decode_description(comp.description)
    m = meta if meta is not None else parsed_meta

    if txn is None:
        link = (
            db.query(ComplaintTransactionLink)
            .filter(ComplaintTransactionLink.complaint_id == comp.complaint_id)
            .first()
        )
        if link:
            txn = db.query(Transaction).filter(Transaction.txn_id == link.txn_id).first()

    category = (m.get("category") or "UPI_FRAUD").upper()
    complainant_name = m.get("complainant_name") or comp.created_by or "Customer"
    counterparty = (txn.receiver_account_id if txn else None) or m.get("counterparty_account_id")
    target_account = counterparty or comp.complainant_account_id
    entity_type = "ACCOUNT" if target_account else "COMPLAINT"
    entity_id = target_account or comp.complaint_id

    customer_id = None
    if target_account:
        acc_row = db.query(Account).filter(Account.account_id == target_account).first()
        if acc_row:
            customer_id = acc_row.customer_id

    amount_val = (
        fmt_money(to_decimal(txn.amount))
        if txn and txn.amount is not None
        else (m.get("amount_disputed") or None)
    )
    amount_num = 0.0
    try:
        if amount_val:
            amount_num = float(str(amount_val).replace(",", ""))
    except ValueError:
        amount_num = 0.0

    is_critical = amount_num >= 50000.0 or category in {"UNAUTHORIZED_DEBIT", "IMPERSONATION"}
    severity = "CRITICAL" if is_critical else "HIGH"
    raw_score = 92.0 if is_critical else 84.0

    amount_label = f"₹{amount_num:,.2f}" if amount_num > 0 else "amount unspecified"
    ref_label = txn.txn_id if txn else (m.get("payment_reference") or "unmatched ref")
    cat_label = category.replace("_", " ")
    trigger_reason = (
        f"Mobile Complaint {comp.complaint_id} ({cat_label}) filed by {complainant_name} "
        f"— {amount_label} ({ref_label}): {clean_desc[:220]}"
    )

    alert = Alert(
        alert_id=alert_id,
        entity_type=entity_type,
        entity_id=entity_id,
        alert_type="CUSTOMER_COMPLAINT",
        severity=severity,
        raw_score=raw_score,
        priority_rank=0,  # Surface newly filed customer complaints right at the top of Alerts
        status="PENDING",
        trigger_reason=trigger_reason,
        features_json={
            "complaint_id": comp.complaint_id,
            "source_system": comp.source_system,
            "category": category,
            "complainant_name": complainant_name,
            "complainant_account_id": comp.complainant_account_id,
            "counterparty_account_id": counterparty,
            "customer_id": customer_id,
            "txn_id": txn.txn_id if txn else m.get("reported_txn_id"),
            "payment_reference": (txn.payment_reference if txn else None) or m.get("payment_reference"),
            "amount_disputed": amount_val,
            "ncrp_reference": comp.external_reference,
            "linked_to_ledger": bool(txn),
        },
        split_type="TRAIN",
        created_at=comp.created_at or datetime.datetime.utcnow(),
    )
    db.add(alert)
    return alert


def _serialize_complaint(db: Session, comp: Complaint) -> Dict[str, Any]:
    meta, clean_desc = _decode_description(comp.description)
    link = (
        db.query(ComplaintTransactionLink)
        .filter(ComplaintTransactionLink.complaint_id == comp.complaint_id)
        .first()
    )
    txn: Optional[Transaction] = None
    if link:
        txn = db.query(Transaction).filter(Transaction.txn_id == link.txn_id).first()

    txn_id = link.txn_id if link else meta.get("reported_txn_id")
    counterparty = txn.receiver_account_id if txn else meta.get("counterparty_account_id")
    amount_disputed = (
        fmt_money(to_decimal(txn.amount))
        if txn and txn.amount is not None
        else meta.get("amount_disputed")
    )
    payment_ref = (txn.payment_reference if txn else None) or meta.get("payment_reference")

    # Check live DETECT score on the counterparty account (if linked to a ledger txn)
    detect_priority: Optional[str] = None
    detect_score: Optional[int] = None
    if counterparty:
        ev = (
            db.query(DetectEvaluation)
            .filter(DetectEvaluation.account_id == counterparty)
            .order_by(DetectEvaluation.id.desc())
            .first()
        )
        if ev:
            detect_priority = ev.priority_band
            detect_score = ev.total_score

    # Check if an InvestigationCase references this complaint or origin transaction
    linked_case: Optional[InvestigationCase] = None
    if txn_id:
        linked_case = (
            db.query(InvestigationCase)
            .filter(
                or_(
                    InvestigationCase.complaint_ref == comp.complaint_id,
                    InvestigationCase.origin_txn_id == txn_id,
                )
            )
            .order_by(InvestigationCase.id.desc())
            .first()
        )
    else:
        linked_case = (
            db.query(InvestigationCase)
            .filter(InvestigationCase.complaint_ref == comp.complaint_id)
            .order_by(InvestigationCase.id.desc())
            .first()
        )

    evidence_ids: List[str] = meta.get("evidence_ids") or []
    ev_count = len(evidence_ids)
    if ev_count == 0 and txn_id:
        ev_count = db.query(DigitalEvidence).filter(DigitalEvidence.txn_id == txn_id).count()

    alert_id = f"ALT_CMP_{comp.complaint_id.replace('CMP_', '')}"
    linked_alert = db.query(Alert).filter(Alert.alert_id == alert_id).first()

    if linked_case:
        status = "CASE_OPENED"
    elif link and detect_priority in {"HIGH", "MEDIUM"}:
        status = "UNDER_INVESTIGATION"
    elif link:
        status = "LINKED_TO_DETECT"
    else:
        status = "SUBMITTED"

    tracking_steps = [
        {
            "key": "SUBMITTED",
            "label": "Complaint Logged",
            "completed": True,
            "detail": f"Receipt {comp.complaint_id} recorded via {comp.source_system}",
        },
        {
            "key": "LINKED_TO_DETECT",
            "label": "Ledger & DETECT Link",
            "completed": bool(link),
            "detail": (
                f"Authoritatively linked to {txn_id}"
                if link
                else "Awaiting ledger transaction match / UTR reconciliation"
            ),
        },
        {
            "key": "UNDER_INVESTIGATION",
            "label": "AML Triage & Review",
            "completed": status in {"UNDER_INVESTIGATION", "CASE_OPENED"},
            "detail": (
                f"DETECT priority {detect_priority} ({detect_score}/100)"
                if detect_priority
                else "Queued for Susheva Bank AML operations triage"
            ),
        },
        {
            "key": "CASE_OPENED",
            "label": "Investigation Case",
            "completed": bool(linked_case),
            "detail": (
                f"Assigned to case {linked_case.case_id}"
                if linked_case
                else "Pending investigator case escalation if corroborated"
            ),
        },
    ]

    return {
        "complaint_id": comp.complaint_id,
        "status": status,
        "category": meta.get("category") or "UPI_FRAUD",
        "complainant_name": meta.get("complainant_name") or comp.created_by or "Customer",
        "complainant_account_id": comp.complainant_account_id,
        "contact_phone": meta.get("contact_phone"),
        "source_system": comp.source_system,
        "ncrp_reference": comp.external_reference,
        "txn_id": txn_id,
        "payment_reference": payment_ref,
        "amount_disputed": amount_disputed,
        "counterparty_account_id": counterparty,
        "description": clean_desc,
        "reported_at": (comp.reported_at or comp.created_at).isoformat() if (comp.reported_at or comp.created_at) else "",
        "created_at": comp.created_at.isoformat() if comp.created_at else "",
        "linked_to_ledger": bool(link),
        "evidence_ids": evidence_ids,
        "evidence_count": ev_count,
        "detect_priority": detect_priority,
        "detect_score": detect_score,
        "alert_id": linked_alert.alert_id if linked_alert else None,
        "linked_case_id": linked_case.case_id if linked_case else None,
        "receipt_hash": _compute_receipt_hash(comp, txn_id),
        "tracking_steps": tracking_steps,
    }


@router.post("", status_code=201)
def file_complaint(
    req: FileComplaintRequest,
    db: Session = Depends(get_db),
):
    """File a customer fraud/dispute complaint from the mobile portal or web client."""
    category = req.category.strip().upper()
    if category not in COMPLAINT_CATEGORIES:
        category = "OTHER"

    txn: Optional[Transaction] = None
    if req.txn_id and req.txn_id.strip():
        txn = db.query(Transaction).filter(Transaction.txn_id == req.txn_id.strip()).first()
    elif req.payment_reference and req.payment_reference.strip():
        txn = (
            db.query(Transaction)
            .filter(Transaction.payment_reference == req.payment_reference.strip())
            .first()
        )

    reported_at = datetime.datetime.utcnow()
    if req.incident_timestamp:
        try:
            reported_at = datetime.datetime.fromisoformat(req.incident_timestamp.replace("Z", "+00:00")).replace(tzinfo=None)
        except ValueError:
            pass

    complaint_id = f"CMP_{uuid.uuid4().hex[:8].upper()}"
    scope = (txn.source_dataset if txn and txn.source_dataset else "SYNTHETIC_SEED")
    complainant_acc = (req.complainant_account_id or "").strip() or (txn.sender_account_id if txn else None)

    meta: Dict[str, Any] = {
        "category": category,
        "complainant_name": req.complainant_name.strip(),
        "contact_phone": (req.contact_phone or "").strip() or None,
        "reported_txn_id": (txn.txn_id if txn else (req.txn_id or "").strip()) or None,
        "payment_reference": (txn.payment_reference if txn else (req.payment_reference or "").strip()) or None,
        "amount_disputed": (
            fmt_money(to_decimal(txn.amount))
            if txn and txn.amount is not None
            else (req.amount_disputed or "").strip() or None
        ),
        "counterparty_account_id": txn.receiver_account_id if txn else None,
        "evidence_ids": [e.strip() for e in (req.evidence_ids or []) if e and e.strip()],
    }

    comp = Complaint(
        complaint_id=complaint_id,
        source_system="MOBILE_COMPLAINT_PORTAL",
        external_reference=(req.ncrp_reference or "").strip() or None,
        complainant_account_id=complainant_acc,
        reported_at=reported_at,
        description=_encode_description(meta, req.description),
        dataset_scope=scope,
        provenance_status="AUTHORITATIVE" if txn else "REPORTED_UNMATCHED",
        is_synthetic=False,
        created_by=req.complainant_name.strip(),
    )
    db.add(comp)
    db.flush()

    affected_accounts: List[str] = []
    if txn:
        link = ComplaintTransactionLink(
            link_id=f"LNK_{uuid.uuid4().hex[:10].upper()}",
            complaint_id=complaint_id,
            txn_id=txn.txn_id,
            link_type="REPORTED_ORIGIN",
            provenance_source="MOBILE_COMPLAINT_PORTAL",
            is_authoritative=True,
            dataset_scope=scope,
            is_synthetic=False,
            linked_by=req.complainant_name.strip(),
        )
        db.add(link)
        if txn.receiver_account_id:
            affected_accounts.append(txn.receiver_account_id)
            # Also include 1-hop downstream accounts for DETECT Rule 1 convergence refresh
            downstream = (
                db.query(Transaction.receiver_account_id)
                .filter(
                    Transaction.sender_account_id == txn.receiver_account_id,
                    Transaction.timestamp > txn.timestamp,
                )
                .distinct()
                .limit(20)
                .all()
            )
            for (acc_id,) in downstream:
                if acc_id and acc_id not in affected_accounts:
                    affected_accounts.append(acc_id)

    # Create a high-priority AML Alert so this mobile complaint appears immediately on /alerts
    created_alert = ensure_alert_for_complaint(db, comp, meta=meta, txn=txn)

    db.commit()

    # Append tamper-evident audit entry
    try:
        ts = datetime.datetime.utcnow()
        actor = f"customer:{req.complainant_name.strip()}"
        payload = {
            "complaint_id": complaint_id,
            "alert_id": created_alert.alert_id,
            "category": category,
            "txn_id": txn.txn_id if txn else req.txn_id,
            "linked_to_ledger": bool(txn),
            "source_system": "MOBILE_COMPLAINT_PORTAL",
        }
        v_hash = entry_hash(actor, "COMPLAINT_FILED", ts, payload, GENESIS_HASH)
        db.add(
            AuditLog(
                case_id=None,
                alert_id=created_alert.alert_id,
                actor=actor,
                action_type="COMPLAINT_FILED",
                description=f"Customer complaint {complaint_id} filed via mobile portal ({category}) → Alert {created_alert.alert_id}.",
                input_payload={"source_system": "MOBILE_COMPLAINT_PORTAL"},
                output_payload=payload,
                execution_time_ms=0.0,
                verification_hash=v_hash,
                prev_hash=GENESIS_HASH,
                timestamp=ts,
            )
        )
        db.commit()
    except Exception:
        db.rollback()

    # Refresh DETECT evaluation for recipient + 1-hop downstream accounts when linked
    if txn and req.trigger_detect_reeval and affected_accounts:
        try:
            run_detect_evaluation(
                db,
                dataset_scope=ACTIVE_LEDGER_SCOPE,
                account_ids=affected_accounts,
                evaluated_by="mobile_complaint_intake",
                persist=True,
            )
        except Exception:
            pass

    db.refresh(comp)
    return _serialize_complaint(db, comp)


@router.get("")
def list_complaints(
    complainant_account_id: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    include_synthetic: bool = Query(default=False),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    """List filed complaints for the mobile tracking feed."""
    q = db.query(Complaint)
    if not include_synthetic:
        q = q.filter(Complaint.is_synthetic == False)  # noqa: E712
    if complainant_account_id and complainant_account_id.strip():
        q = q.filter(Complaint.complainant_account_id == complainant_account_id.strip())
    if search and search.strip():
        term = f"%{search.strip()}%"
        q = q.filter(
            or_(
                Complaint.complaint_id.ilike(term),
                Complaint.complainant_account_id.ilike(term),
                Complaint.external_reference.ilike(term),
                Complaint.description.ilike(term),
            )
        )
    rows = q.order_by(Complaint.created_at.desc(), Complaint.id.desc()).limit(limit).all()
    items = [_serialize_complaint(db, r) for r in rows]
    return {
        "total": len(items),
        "items": items,
    }


@router.get("/{complaint_id}")
def get_complaint(
    complaint_id: str,
    db: Session = Depends(get_db),
):
    """Retrieve full receipt & live investigation tracking status for one complaint."""
    comp = db.query(Complaint).filter(Complaint.complaint_id == complaint_id).first()
    if not comp:
        raise HTTPException(status_code=404, detail=f"Complaint '{complaint_id}' not found.")
    return _serialize_complaint(db, comp)
