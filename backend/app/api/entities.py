from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.db.models import Account, Alert, Customer, InvestigationCase, Transaction
from app.db.session import get_db
from app.services.graph_store import financial_graph_store

router = APIRouter(prefix="/entities", tags=["Entity Explorer"])


@router.get("")
def list_entities(
    search: Optional[str] = Query(default=None),
    limit: int = Query(default=12, ge=1, le=50),
    db: Session = Depends(get_db),
):
    """Search or list customers and their primary accounts for Entity Explorer quick-picks."""
    q = db.query(Customer)
    if search and search.strip():
        term = f"%{search.strip()}%"
        matching_cust_ids = [
            row[0]
            for row in db.query(Account.customer_id)
            .filter(Account.account_id.ilike(term))
            .distinct()
            .limit(limit * 2)
            .all()
        ]
        q = q.filter(
            or_(
                Customer.customer_id.ilike(term),
                Customer.full_name.ilike(term),
                Customer.customer_id.in_(matching_cust_ids) if matching_cust_ids else False,
            )
        )
    customers = q.order_by(Customer.id.asc()).limit(limit).all()
    cust_ids = [c.customer_id for c in customers]
    acc_rows = db.query(Account).filter(Account.customer_id.in_(cust_ids)).all() if cust_ids else []
    acc_map: dict[str, list[str]] = {}
    for a in acc_rows:
        acc_map.setdefault(a.customer_id, []).append(a.account_id)

    return {
        "items": [
            {
                "customer_id": c.customer_id,
                "full_name": c.full_name,
                "risk_tier": c.risk_tier,
                "kyc_status": c.kyc_status,
                "primary_account_id": (acc_map.get(c.customer_id) or [None])[0],
                "account_ids": acc_map.get(c.customer_id) or [],
            }
            for c in customers
        ]
    }


@router.get("/{entity_id}")
def get_entity(entity_id: str, db: Session = Depends(get_db)):
    """Return an account or customer and a bounded ledger/network context for analyst review.

    Accepts exact or case-insensitive Account ID, Customer ID, Customer Name, or Transaction ID.
    """
    raw = entity_id.strip()
    lower = raw.lower()

    # 1. Exact / case-insensitive Account ID
    account = (
        db.query(Account).filter(Account.account_id == raw).first()
        or db.query(Account).filter(func.lower(Account.account_id) == lower).first()
    )
    # 2. Exact / case-insensitive Customer ID
    customer = (
        db.query(Customer).filter(Customer.customer_id == raw).first()
        or db.query(Customer).filter(func.lower(Customer.customer_id) == lower).first()
    )
    # 3. Fallback: Transaction ID -> resolve sender account
    if not account and not customer:
        txn = (
            db.query(Transaction).filter(Transaction.txn_id == raw).first()
            or db.query(Transaction).filter(func.lower(Transaction.txn_id) == lower).first()
        )
        if txn:
            account = db.query(Account).filter(Account.account_id == txn.sender_account_id).first()

    # 4. Fallback: Partial / case-insensitive Customer Name or Account ID
    if not account and not customer:
        customer = db.query(Customer).filter(Customer.full_name.ilike(f"%{raw}%")).first()
    if not account and not customer:
        account = db.query(Account).filter(Account.account_id.ilike(f"%{raw}%")).first()

    if account and not customer:
        customer = db.query(Customer).filter(Customer.customer_id == account.customer_id).first()

    if customer:
        accounts = db.query(Account).filter(Account.customer_id == customer.customer_id).all()
    elif account:
        accounts = [account]
    else:
        raise HTTPException(
            status_code=404,
            detail=f"No customer, account, or transaction matches '{raw}'. Try a Customer ID (e.g. CUST_0001), Account ID, or customer name.",
        )

    account_ids = [row.account_id for row in accounts]
    txn_query = db.query(Transaction).filter(
        or_(Transaction.sender_account_id.in_(account_ids), Transaction.receiver_account_id.in_(account_ids))
    ) if account_ids else db.query(Transaction).filter(False)
    txn_count = txn_query.count()
    transactions = txn_query.order_by(Transaction.timestamp.desc()).limit(100).all()

    alerts = db.query(Alert).filter(
        or_(Alert.entity_id.in_(account_ids), Alert.entity_id == (customer.customer_id if customer else raw))
    ).order_by(Alert.created_at.desc()).limit(100).all()
    alert_ids = [row.alert_id for row in alerts]
    cases = db.query(InvestigationCase).filter(InvestigationCase.alert_id.in_(alert_ids)).order_by(InvestigationCase.created_at.desc()).all() if alert_ids else []

    financial_graph_store.build_graph(db)
    graph_target = account.account_id if account else (account_ids[0] if account_ids else None)
    network = financial_graph_store.analyze_entity_subgraph(graph_target, max_hops=2) if graph_target else {}
    return {
        "customer": None if not customer else {
            "customer_id": customer.customer_id, "full_name": customer.full_name,
            "risk_tier": customer.risk_tier, "kyc_status": customer.kyc_status,
            "occupation": customer.occupation, "country": customer.country,
            "is_pep": customer.is_pep, "is_sanctioned": customer.is_sanctioned,
        },
        "accounts": [{"account_id": a.account_id, "account_type": a.account_type,
            "balance": a.balance, "currency": a.currency, "status": a.status,
            "opened_at": a.opened_at.isoformat() if a.opened_at else None} for a in accounts],
        "transactions": [{"txn_id": t.txn_id, "sender_account_id": t.sender_account_id,
            "receiver_account_id": t.receiver_account_id, "amount": t.amount, "currency": t.currency,
            "txn_type": t.txn_type, "channel": t.channel,
            "timestamp": t.timestamp.isoformat() if t.timestamp else None} for t in transactions],
        "transaction_count": txn_count,
        "transactions_truncated": txn_count > len(transactions),
        "alerts": [{"alert_id": a.alert_id, "entity_id": a.entity_id, "alert_type": a.alert_type,
            "severity": a.severity, "status": a.status, "trigger_reason": a.trigger_reason,
            "created_at": a.created_at.isoformat() if a.created_at else None} for a in alerts],
        "cases": [{"case_id": c.case_id, "alert_id": c.alert_id, "status": c.status,
            "risk_band": c.final_risk_band, "decision": c.final_decision,
            "created_at": c.created_at.isoformat() if c.created_at else None} for c in cases],
        "network": network,
    }
