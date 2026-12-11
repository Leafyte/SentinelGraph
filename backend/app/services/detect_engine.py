"""
SentinelGraph DETECT — Deterministic Rule-Based Investigation Priority Engine.

Completely separate from:
  * Existing dynamic AML risk engine (`services/risk_engine.py`)
  * Existing multi-agent risk scoring (`agents/risk_scoring.py`)
  * Existing ML anomaly detection (`services/anomaly_engine.py`)

Authoritative rule weights (binary: 0 or full weight, max 100):
  1. Complaint convergence : 40 pts
  2. Rapid outflow         : 35 pts
  3. Frequency spike       : 15 pts
  4. Multi-sender outflow  : 10 pts

Priority bands:
  * LOW    : 0–34
  * MEDIUM : 35–64
  * HIGH   : 65–100

Strict invariants:
  * No partial points. Each rule fires at most once per account per evaluation.
  * Transaction volume contributes 0 points (supplementary context only).
  * Suspect-registry flags contribute 0 points (supplementary context only).
  * Self-transfers (sender == receiver) are excluded from movement analysis.
  * Completed, positive-amount transactions only.
  * Synthetic ground-truth evaluation fields (`fraud_role`, `is_fraud_injected`,
    `fraud_pattern_type`) are NEVER read.
  * Exact Decimal arithmetic is used for monetary totals and thresholds.
  * Explicit `Asia/Kolkata` timezone is used for Rule 3 rolling-window comparisons.
"""
from __future__ import annotations

import datetime
import hashlib
import json
import statistics
import uuid
from bisect import bisect_left, bisect_right
from collections import defaultdict
from dataclasses import dataclass
from decimal import Decimal
from typing import Any, Dict, Iterable, List, Optional, Sequence, Set, Tuple
from zoneinfo import ZoneInfo

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.agents.auditing import GENESIS_HASH, entry_hash
from app.db.models import (
    Account,
    AuditLog,
    Complaint,
    ComplaintTransactionLink,
    Customer,
    DatasetCoverage,
    DetectEvaluation,
    SuspectRegistryEntry,
    Transaction,
    VerificationReview,
)
from app.services.money import ZERO, fmt_money, to_decimal

# ---------------------------------------------------------------------------
# Authoritative Constants
# ---------------------------------------------------------------------------

RULE_CONFIG_VERSION = "DETECT_V1.0"
ACTIVE_LEDGER_SCOPE = "ACTIVE_LEDGER"
VALIDATION_DATASET_SCOPE = "DETECT_VALIDATION_V1"

WEIGHT_COMPLAINT_CONVERGENCE = 40
WEIGHT_RAPID_OUTFLOW = 35
WEIGHT_FREQUENCY_SPIKE = 15
WEIGHT_MULTI_SENDER_OUTFLOW = 10

RAPID_OUTFLOW_WINDOW_MINUTES = 30
RAPID_OUTFLOW_THRESHOLD = Decimal("0.70")
RAPID_OUTFLOW_NUMERATOR = Decimal("70")
RAPID_OUTFLOW_DENOMINATOR = Decimal("100")

FREQUENCY_WINDOW_MINUTES = 30
FREQUENCY_MIN_CURRENT_COUNT = 4
FREQUENCY_MULTIPLIER = Decimal("3")
FREQUENCY_MIN_PRIOR_DAYS = 3

MULTI_SENDER_WINDOW_MINUTES = 30
MULTI_SENDER_MIN_DISTINCT = 2

IST = ZoneInfo("Asia/Kolkata")
UTC = datetime.timezone.utc

STATUS_MATCHED = "MATCHED"
STATUS_NOT_MATCHED = "NOT_MATCHED"
STATUS_INSUFFICIENT_EVIDENCE = "INSUFFICIENT_EVIDENCE"
STATUS_INSUFFICIENT_HISTORY = "INSUFFICIENT_HISTORY"

DETECT_DISCLAIMER = (
    "SentinelGraph DETECT Investigation Priority Score is a deterministic rule-based triage signal. "
    "Zero points do not prove an account is safe, and a high priority score is not proof of fraud, "
    "guilt, or ownership of specific funds. Use SentinelGraph VERIFY to assess contextual evidence."
)


# ---------------------------------------------------------------------------
# Internal Lightweight Structures (Zero Ground-Truth Fields Loaded)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class CleanTxn:
    """Strictly non-ground-truth transaction projection for DETECT evaluation."""
    txn_id: str
    sender_account_id: str
    receiver_account_id: str
    amount: Decimal
    currency: str
    txn_type: str
    channel: str
    ts_utc: datetime.datetime
    ts_ist: datetime.datetime
    txn_status: str
    source_dataset: str


@dataclass(frozen=True)
class AuthComplaintLink:
    complaint_id: str
    link_id: str
    txn_id: str
    source_system: str
    provenance_source: str
    external_reference: Optional[str]


def _to_utc(dt: datetime.datetime) -> datetime.datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _to_ist(dt: datetime.datetime) -> datetime.datetime:
    return _to_utc(dt).astimezone(IST)


def _iso_utc(dt: datetime.datetime) -> str:
    return _to_utc(dt).isoformat().replace("+00:00", "Z")


def _iso_ist(dt: datetime.datetime) -> str:
    return _to_ist(dt).isoformat()


def priority_band_for_score(score: int) -> str:
    if score >= 65:
        return "HIGH"
    if score >= 35:
        return "MEDIUM"
    return "LOW"


def _filter_txn_query_by_scope(query, dataset_scope: str):
    if dataset_scope == ACTIVE_LEDGER_SCOPE:
        return query.filter(
            (Transaction.source_dataset.is_(None))
            | (Transaction.source_dataset != VALIDATION_DATASET_SCOPE)
        )
    return query.filter(Transaction.source_dataset == dataset_scope)


def _load_eligible_transactions(db: Session, dataset_scope: str) -> Tuple[List[CleanTxn], Dict[str, int]]:
    """Load completed, positive-amount, non-self-transfer transactions without reading evaluation labels."""
    q = _filter_txn_query_by_scope(
        db.query(
            Transaction.txn_id,
            Transaction.sender_account_id,
            Transaction.receiver_account_id,
            Transaction.amount,
            Transaction.currency,
            Transaction.txn_type,
            Transaction.channel,
            Transaction.timestamp,
            Transaction.txn_status,
            Transaction.source_dataset,
        ),
        dataset_scope,
    )
    rows = q.order_by(Transaction.timestamp.asc(), Transaction.txn_id.asc()).all()

    eligible: List[CleanTxn] = []
    excluded_non_completed = 0
    excluded_self_transfer = 0
    excluded_non_positive = 0

    for row in rows:
        status = (row.txn_status or "").strip().upper()
        if status != "COMPLETED":
            excluded_non_completed += 1
            continue
        if row.sender_account_id == row.receiver_account_id:
            excluded_self_transfer += 1
            continue
        amt = to_decimal(row.amount)
        if amt <= ZERO:
            excluded_non_positive += 1
            continue
        ts_utc = _to_utc(row.timestamp)
        eligible.append(
            CleanTxn(
                txn_id=row.txn_id,
                sender_account_id=row.sender_account_id,
                receiver_account_id=row.receiver_account_id,
                amount=amt,
                currency=row.currency or "INR",
                txn_type=row.txn_type or "WIRE",
                channel=row.channel or "ONLINE",
                ts_utc=ts_utc,
                ts_ist=ts_utc.astimezone(IST),
                txn_status=status,
                source_dataset=row.source_dataset or "SYNTHETIC_SEED",
            )
        )

    stats = {
        "total_scanned": len(rows),
        "eligible_completed": len(eligible),
        "excluded_non_completed": excluded_non_completed,
        "excluded_self_transfer": excluded_self_transfer,
        "excluded_non_positive": excluded_non_positive,
    }
    return eligible, stats


def _load_authoritative_complaint_links(db: Session, dataset_scope: str) -> List[AuthComplaintLink]:
    q = (
        db.query(
            ComplaintTransactionLink.complaint_id,
            ComplaintTransactionLink.link_id,
            ComplaintTransactionLink.txn_id,
            ComplaintTransactionLink.provenance_source,
            Complaint.source_system,
            Complaint.external_reference,
        )
        .join(Complaint, Complaint.complaint_id == ComplaintTransactionLink.complaint_id)
        .filter(
            ComplaintTransactionLink.is_authoritative.is_(True),
            Complaint.provenance_status == "AUTHORITATIVE",
        )
    )
    if dataset_scope == ACTIVE_LEDGER_SCOPE:
        q = q.filter(ComplaintTransactionLink.dataset_scope != VALIDATION_DATASET_SCOPE)
    else:
        q = q.filter(ComplaintTransactionLink.dataset_scope == dataset_scope)

    rows = q.order_by(ComplaintTransactionLink.complaint_id.asc(), ComplaintTransactionLink.txn_id.asc()).all()
    return [
        AuthComplaintLink(
            complaint_id=r.complaint_id,
            link_id=r.link_id,
            txn_id=r.txn_id,
            source_system=r.source_system,
            provenance_source=r.provenance_source,
            external_reference=r.external_reference,
        )
        for r in rows
    ]


def _load_complete_coverage_dates(
    db: Session,
    dataset_scope: str,
) -> Tuple[Set[datetime.date], Dict[str, Set[datetime.date]]]:
    """Return (dataset_wide_dates_ist, per_account_dates_ist) for complete-day IST coverage records."""
    q = db.query(
        DatasetCoverage.account_scope_key,
        DatasetCoverage.covered_date_ist,
    ).filter(DatasetCoverage.is_complete_day.is_(True))

    if dataset_scope == ACTIVE_LEDGER_SCOPE:
        q = q.filter(DatasetCoverage.dataset_scope != VALIDATION_DATASET_SCOPE)
    else:
        q = q.filter(DatasetCoverage.dataset_scope == dataset_scope)

    global_dates: Set[datetime.date] = set()
    per_account: Dict[str, Set[datetime.date]] = defaultdict(set)
    for scope_key, date_str in q.all():
        try:
            d = datetime.date.fromisoformat(date_str)
        except ValueError:
            continue
        if scope_key == "*":
            global_dates.add(d)
        else:
            per_account[scope_key].add(d)
    return global_dates, per_account


def _load_registry_entries(db: Session, dataset_scope: str) -> Dict[str, List[Dict[str, Any]]]:
    q = db.query(SuspectRegistryEntry)
    if dataset_scope == ACTIVE_LEDGER_SCOPE:
        q = q.filter(SuspectRegistryEntry.dataset_scope != VALIDATION_DATASET_SCOPE)
    else:
        q = q.filter(SuspectRegistryEntry.dataset_scope == dataset_scope)

    by_account: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for row in q.order_by(SuspectRegistryEntry.created_at.asc(), SuspectRegistryEntry.entry_id.asc()).all():
        by_account[row.account_id].append(
            {
                "entry_id": row.entry_id,
                "registry_source": row.registry_source,
                "flag_label": row.flag_label,
                "notes": row.notes,
                "is_synthetic": bool(row.is_synthetic),
                "detect_points_contributed": 0,
            }
        )
    return by_account


# ---------------------------------------------------------------------------
# Rule 1 — Complaint Convergence (40 points)
# ---------------------------------------------------------------------------


def build_complaint_reachability_index(
    txns_by_id: Dict[str, CleanTxn],
    outgoing_by_account: Dict[str, List[CleanTxn]],
    auth_links: Sequence[AuthComplaintLink],
) -> Tuple[Dict[str, Dict[str, List[Dict[str, Any]]]], int]:
    """Precompute valid complaint reachability (Hop 0 direct recipient + at most 1 strictly later outgoing hop).

    Returns:
      * reachability[account_id][complaint_id] -> list of valid directed path records
      * valid_authoritative_link_count -> number of authoritative links pointing to an eligible completed txn
    """
    reachability: Dict[str, Dict[str, List[Dict[str, Any]]]] = defaultdict(lambda: defaultdict(list))
    valid_link_count = 0

    for link in auth_links:
        origin = txns_by_id.get(link.txn_id)
        if origin is None:
            continue
        valid_link_count += 1
        recipient = origin.receiver_account_id

        # Hop 0: Direct recipient of explicitly reported transaction
        reachability[recipient][link.complaint_id].append(
            {
                "complaint_id": link.complaint_id,
                "link_id": link.link_id,
                "hop_count": 0,
                "reported_txn_id": origin.txn_id,
                "subsequent_txn_id": None,
                "path_accounts": [origin.sender_account_id, recipient],
                "path_edges": [
                    {
                        "txn_id": origin.txn_id,
                        "sender_account_id": origin.sender_account_id,
                        "receiver_account_id": origin.receiver_account_id,
                        "amount": fmt_money(origin.amount),
                        "timestamp_utc": _iso_utc(origin.ts_utc),
                        "txn_status": origin.txn_status,
                    }
                ],
                "reported_timestamp_utc": _iso_utc(origin.ts_utc),
                "subsequent_timestamp_utc": None,
                "provenance_source": link.provenance_source,
                "source_system": link.source_system,
            }
        )

        # Hop 1: At most one strictly later directed outgoing transaction from recipient
        for nxt in outgoing_by_account.get(recipient, []):
            if nxt.ts_utc <= origin.ts_utc:
                continue  # Must be STRICTLY later (>); simultaneous and earlier rejected
            reachability[nxt.receiver_account_id][link.complaint_id].append(
                {
                    "complaint_id": link.complaint_id,
                    "link_id": link.link_id,
                    "hop_count": 1,
                    "reported_txn_id": origin.txn_id,
                    "subsequent_txn_id": nxt.txn_id,
                    "path_accounts": [origin.sender_account_id, recipient, nxt.receiver_account_id],
                    "path_edges": [
                        {
                            "txn_id": origin.txn_id,
                            "sender_account_id": origin.sender_account_id,
                            "receiver_account_id": origin.receiver_account_id,
                            "amount": fmt_money(origin.amount),
                            "timestamp_utc": _iso_utc(origin.ts_utc),
                            "txn_status": origin.txn_status,
                        },
                        {
                            "txn_id": nxt.txn_id,
                            "sender_account_id": nxt.sender_account_id,
                            "receiver_account_id": nxt.receiver_account_id,
                            "amount": fmt_money(nxt.amount),
                            "timestamp_utc": _iso_utc(nxt.ts_utc),
                            "txn_status": nxt.txn_status,
                        },
                    ],
                    "reported_timestamp_utc": _iso_utc(origin.ts_utc),
                    "subsequent_timestamp_utc": _iso_utc(nxt.ts_utc),
                    "provenance_source": link.provenance_source,
                    "source_system": link.source_system,
                }
            )

    return reachability, valid_link_count


def evaluate_complaint_convergence(
    account_id: str,
    reachability: Dict[str, Dict[str, List[Dict[str, Any]]]],
    valid_authoritative_link_count: int,
) -> Dict[str, Any]:
    """Rule 1 (40 points): >= 2 distinct authoritatively linked complaints reach account within <= 1 subsequent hop."""
    if valid_authoritative_link_count == 0:
        return {
            "rule_code": "COMPLAINT_CONVERGENCE",
            "rule_name": "Complaint Convergence",
            "weight": WEIGHT_COMPLAINT_CONVERGENCE,
            "status": STATUS_INSUFFICIENT_EVIDENCE,
            "points": 0,
            "distinct_complaint_count": 0,
            "complaint_ids": [],
            "reported_txn_ids": [],
            "subsequent_txn_ids": [],
            "directed_paths": [],
            "timestamps": [],
            "evidence_provenance": (
                "No authoritative complaint-to-transaction links exist in this dataset scope. "
                "InvestigationCase.complaint_ref metadata is not treated as authoritative without explicit registry provenance."
            ),
            "explanation": (
                "Insufficient evidence: no authoritative complaint-to-transaction links are available in this dataset scope. "
                "Zero points awarded."
            ),
            "attribution_disclaimer": (
                "Transaction-path reachability does not prove ownership or attribution of particular funds."
            ),
        }

    by_complaint = reachability.get(account_id, {})
    distinct_ids = sorted(by_complaint.keys())
    directed_paths: List[Dict[str, Any]] = []
    reported_txn_ids: List[str] = []
    subsequent_txn_ids: List[str] = []
    timestamps: List[Dict[str, Any]] = []
    provenance_sources: Set[str] = set()

    for cid in distinct_ids:
        # Sort deterministically by hop_count, then reported_txn_id, then subsequent_txn_id
        paths = sorted(
            by_complaint[cid],
            key=lambda p: (p["hop_count"], p["reported_txn_id"], p["subsequent_txn_id"] or ""),
        )
        for p in paths:
            directed_paths.append(p)
            if p["reported_txn_id"] not in reported_txn_ids:
                reported_txn_ids.append(p["reported_txn_id"])
            if p["subsequent_txn_id"] and p["subsequent_txn_id"] not in subsequent_txn_ids:
                subsequent_txn_ids.append(p["subsequent_txn_id"])
            timestamps.append(
                {
                    "complaint_id": cid,
                    "reported_txn_id": p["reported_txn_id"],
                    "reported_timestamp_utc": p["reported_timestamp_utc"],
                    "subsequent_txn_id": p["subsequent_txn_id"],
                    "subsequent_timestamp_utc": p["subsequent_timestamp_utc"],
                }
            )
            provenance_sources.add(f"{p['source_system']} ({p['provenance_source']})")

    matched = len(distinct_ids) >= 2
    status = STATUS_MATCHED if matched else STATUS_NOT_MATCHED
    points = WEIGHT_COMPLAINT_CONVERGENCE if matched else 0

    if matched:
        explanation = (
            f"{len(distinct_ids)} distinct authoritatively linked complaints ({', '.join(distinct_ids)}) "
            f"reach account {account_id} directly or via at most one strictly later directed outgoing transfer. "
            f"Awarded {points} points. Note: transaction-path reachability does not prove ownership or attribution of particular funds."
        )
    elif len(distinct_ids) == 1:
        explanation = (
            f"Only 1 distinct authoritatively linked complaint ({distinct_ids[0]}) reaches account {account_id} "
            f"(minimum 2 distinct complaints required). Awarded 0 points."
        )
    else:
        explanation = (
            f"No authoritatively linked complaints reach account {account_id} within the allowed 1-hop traversal. "
            f"Awarded 0 points."
        )

    return {
        "rule_code": "COMPLAINT_CONVERGENCE",
        "rule_name": "Complaint Convergence",
        "weight": WEIGHT_COMPLAINT_CONVERGENCE,
        "status": status,
        "points": points,
        "distinct_complaint_count": len(distinct_ids),
        "complaint_ids": distinct_ids,
        "reported_txn_ids": reported_txn_ids,
        "subsequent_txn_ids": subsequent_txn_ids,
        "directed_paths": directed_paths,
        "timestamps": timestamps,
        "evidence_provenance": ", ".join(sorted(provenance_sources)) if provenance_sources else "AUTHORITATIVE_COMPLAINT_REGISTRY",
        "explanation": explanation,
        "attribution_disclaimer": (
            "Transaction-path reachability does not prove ownership or attribution of particular funds."
        ),
    }


# ---------------------------------------------------------------------------
# Rule 2 — Rapid Outflow (35 points)
# ---------------------------------------------------------------------------


def evaluate_rapid_outflow(
    account_id: str,
    incoming_txns: Sequence[CleanTxn],
    outgoing_txns: Sequence[CleanTxn],
) -> Dict[str, Any]:
    """Rule 2 (35 points): outgoing_amount / preceding_30m_incoming_amount >= 0.70.

    Interval: [outgoing_timestamp - 30 min, outgoing_timestamp) (strictly excludes simultaneous receipts).
    Sliding-window O(N + M) implementation over sorted UTC timestamps using exact Decimal math.
    """
    window_delta = datetime.timedelta(minutes=RAPID_OUTFLOW_WINDOW_MINUTES)

    left = 0
    right = 0
    win_sum = ZERO

    best: Optional[Dict[str, Any]] = None
    best_ratio: Optional[Decimal] = None
    best_matched = False

    for out_txn in outgoing_txns:
        t_out = out_txn.ts_utc
        t_start = t_out - window_delta

        # Include incoming strictly before t_out (excludes simultaneous receipts)
        while right < len(incoming_txns) and incoming_txns[right].ts_utc < t_out:
            win_sum += incoming_txns[right].amount
            right += 1

        # Drop incoming earlier than [t_out - 30 min] (exact 30-min boundary IS included)
        while left < right and incoming_txns[left].ts_utc < t_start:
            win_sum -= incoming_txns[left].amount
            left += 1

        if win_sum <= ZERO:
            # Zero denominator can NEVER establish a match (never 100%)
            continue

        ratio = out_txn.amount / win_sum
        is_match = (out_txn.amount * RAPID_OUTFLOW_DENOMINATOR) >= (win_sum * RAPID_OUTFLOW_NUMERATOR)

        if best is None or ratio > best_ratio:  # type: ignore[operator]
            best_ratio = ratio
            best_matched = is_match
            supporting_in = incoming_txns[left:right]
            best = {
                "strongest_ratio": f"{ratio.quantize(Decimal('0.0001'))}",
                "strongest_ratio_pct": f"{(ratio * Decimal('100')).quantize(Decimal('0.01'))}%",
                "outgoing_txn_id": out_txn.txn_id,
                "supporting_incoming_txn_ids": [t.txn_id for t in supporting_in],
                "incoming_total": fmt_money(win_sum),
                "outgoing_amount": fmt_money(out_txn.amount),
                "window_start_utc": _iso_utc(t_start),
                "window_end_utc": _iso_utc(t_out),
                "window_start_ist": _iso_ist(t_start),
                "window_end_ist": _iso_ist(t_out),
            }

    if best is None:
        return {
            "rule_code": "RAPID_OUTFLOW",
            "rule_name": "Rapid Outflow (30-Minute Window)",
            "weight": WEIGHT_RAPID_OUTFLOW,
            "status": STATUS_NOT_MATCHED,
            "points": 0,
            "threshold": "0.70",
            "strongest_ratio": None,
            "strongest_ratio_pct": None,
            "outgoing_txn_id": None,
            "supporting_incoming_txn_ids": [],
            "incoming_total": "0.00",
            "outgoing_amount": "0.00",
            "window_start_utc": None,
            "window_end_utc": None,
            "explanation": (
                f"No eligible outgoing transfer from {account_id} had positive preceding incoming funds within "
                f"30 minutes (zero incoming denominator never triggers a match). Awarded 0 points."
            ),
            "attribution_disclaimer": (
                "An outflow-to-inflow ratio does not prove that specific incoming funds were transferred."
            ),
        }

    status = STATUS_MATCHED if best_matched else STATUS_NOT_MATCHED
    points = WEIGHT_RAPID_OUTFLOW if best_matched else 0
    if best_matched:
        explanation = (
            f"Outgoing transfer {best['outgoing_txn_id']} of INR {best['outgoing_amount']} occurred after "
            f"INR {best['incoming_total']} in preceding 30-minute receipts ({len(best['supporting_incoming_txn_ids'])} txn(s)), "
            f"yielding a ratio of {best['strongest_ratio']} ({best['strongest_ratio_pct']}) >= 0.70 threshold. "
            f"Awarded {points} points. Note: this ratio does not prove that specific incoming funds were transferred."
        )
    else:
        explanation = (
            f"Strongest rapid-outflow ratio for {account_id} was {best['strongest_ratio']} ({best['strongest_ratio_pct']}) "
            f"on outgoing transfer {best['outgoing_txn_id']} (INR {best['outgoing_amount']} / INR {best['incoming_total']}), "
            f"below the 0.70 threshold. Awarded 0 points."
        )

    return {
        "rule_code": "RAPID_OUTFLOW",
        "rule_name": "Rapid Outflow (30-Minute Window)",
        "weight": WEIGHT_RAPID_OUTFLOW,
        "status": status,
        "points": points,
        "threshold": "0.70",
        **best,
        "explanation": explanation,
        "attribution_disclaimer": (
            "An outflow-to-inflow ratio does not prove that specific incoming funds were transferred."
        ),
    }


# ---------------------------------------------------------------------------
# Rule 3 — Frequency Spike (15 points)
# ---------------------------------------------------------------------------


def evaluate_frequency_spike(
    account_id: str,
    account_txns: Sequence[CleanTxn],
    covered_dates_ist: Set[datetime.date],
) -> Dict[str, Any]:
    """Rule 3 (15 points): Rolling 30-minute IST window with >= 4 transfers AND >= 3x historical median.

    Window boundary convention (documented & applied identically to current and historical windows):
      * Closed interval [W_start, W_start + 30 minutes] in Asia/Kolkata (IST).
      * Candidate windows are anchored at each eligible transaction's IST timestamp.
      * Each eligible non-self-transfer completed transaction involving `account_id` is counted once.
      * Historical comparison uses the exact same IST clock-time window on strictly earlier complete covered days:
          - Same-day window (W_start.date() == W_end.date()): prior IST date P < W_start.date()
            is eligible iff P is in `covered_dates_ist`.
          - Midnight-crossing window (W_end.date() > W_start.date()): prior IST date P < W_start.date()
            is eligible iff BOTH P and (P + 1 day) are in `covered_dates_ist`, ensuring the entire
            historical 30-minute window [P + clock, P + clock + 30m] is completely covered and ends
            strictly before W_start.
      * Covered prior days with zero transactions contribute 0 to the historical distribution.
      * If fewer than 3 eligible prior covered days exist for a window, that window is INSUFFICIENT_HISTORY.
    """
    window_delta = datetime.timedelta(minutes=FREQUENCY_WINDOW_MINUTES)
    sorted_covered_dates = sorted(covered_dates_ist)

    if not sorted_covered_dates:
        return {
            "rule_code": "FREQUENCY_SPIKE",
            "rule_name": "Frequency Spike (30-Minute IST Rolling Window)",
            "weight": WEIGHT_FREQUENCY_SPIKE,
            "status": STATUS_INSUFFICIENT_HISTORY,
            "points": 0,
            "timezone": "Asia/Kolkata",
            "window_boundary_convention": "Closed interval [W_start, W_start + 30 min] in Asia/Kolkata (IST)",
            "current_window_count": None,
            "current_window_start_ist": None,
            "current_window_end_ist": None,
            "historical_dates": [],
            "historical_counts": [],
            "median": None,
            "multiplier": int(FREQUENCY_MULTIPLIER),
            "required_threshold": None,
            "supporting_txn_ids": [],
            "evaluated_window_count": 0,
            "insufficient_history_window_count": len(account_txns),
            "coverage_limitations": (
                "No complete-day IST coverage attestations exist for this dataset scope. "
                "Earlier dates cannot be assumed completely covered merely because transactions exist on those dates."
            ),
            "explanation": (
                f"Insufficient history for {account_id}: no complete-day IST data coverage metadata is available "
                f"(minimum {FREQUENCY_MIN_PRIOR_DAYS} eligible prior complete covered days required). Awarded 0 points."
            ),
        }

    # Pre-extract sorted IST timestamps (epoch seconds) for O(log N) window counting
    sorted_txns = sorted(account_txns, key=lambda t: (t.ts_utc, t.txn_id))
    ts_epochs = [t.ts_utc.timestamp() for t in sorted_txns]

    if not sorted_txns:
        # Account has zero transfers. If dataset has >= 3 complete covered days, this is an evaluated non-match.
        if len(sorted_covered_dates) >= FREQUENCY_MIN_PRIOR_DAYS:
            return {
                "rule_code": "FREQUENCY_SPIKE",
                "rule_name": "Frequency Spike (30-Minute IST Rolling Window)",
                "weight": WEIGHT_FREQUENCY_SPIKE,
                "status": STATUS_NOT_MATCHED,
                "points": 0,
                "timezone": "Asia/Kolkata",
                "window_boundary_convention": "Closed interval [W_start, W_start + 30 min] in Asia/Kolkata (IST)",
                "current_window_count": 0,
                "current_window_start_ist": None,
                "current_window_end_ist": None,
                "historical_dates": [d.isoformat() for d in sorted_covered_dates],
                "historical_counts": [0 for _ in sorted_covered_dates],
                "median": "0",
                "multiplier": int(FREQUENCY_MULTIPLIER),
                "required_threshold": str(FREQUENCY_MIN_CURRENT_COUNT),
                "supporting_txn_ids": [],
                "evaluated_window_count": 1,
                "insufficient_history_window_count": 0,
                "coverage_limitations": None,
                "explanation": (
                    f"Account {account_id} had 0 eligible transfers across {len(sorted_covered_dates)} complete covered IST days "
                    f"(minimum {FREQUENCY_MIN_CURRENT_COUNT} transfers in a 30-minute window required). Awarded 0 points."
                ),
            }
        return {
            "rule_code": "FREQUENCY_SPIKE",
            "rule_name": "Frequency Spike (30-Minute IST Rolling Window)",
            "weight": WEIGHT_FREQUENCY_SPIKE,
            "status": STATUS_INSUFFICIENT_HISTORY,
            "points": 0,
            "timezone": "Asia/Kolkata",
            "window_boundary_convention": "Closed interval [W_start, W_start + 30 min] in Asia/Kolkata (IST)",
            "current_window_count": 0,
            "current_window_start_ist": None,
            "current_window_end_ist": None,
            "historical_dates": [d.isoformat() for d in sorted_covered_dates],
            "historical_counts": [],
            "median": None,
            "multiplier": int(FREQUENCY_MULTIPLIER),
            "required_threshold": None,
            "supporting_txn_ids": [],
            "evaluated_window_count": 0,
            "insufficient_history_window_count": 1,
            "coverage_limitations": (
                f"Only {len(sorted_covered_dates)} complete covered IST day(s) exist (minimum {FREQUENCY_MIN_PRIOR_DAYS} required)."
            ),
            "explanation": (
                f"Insufficient history for {account_id}: fewer than {FREQUENCY_MIN_PRIOR_DAYS} complete covered IST days exist. "
                f"Awarded 0 points."
            ),
        }

    evaluated_windows = 0
    insufficient_windows = 0
    best_match: Optional[Dict[str, Any]] = None
    best_non_match: Optional[Dict[str, Any]] = None
    seen_starts: Set[datetime.datetime] = set()

    for txn in sorted_txns:
        w_start_ist = txn.ts_ist
        if w_start_ist in seen_starts:
            continue
        seen_starts.add(w_start_ist)

        w_end_ist = w_start_ist + window_delta
        crosses_midnight = w_end_ist.date() > w_start_ist.date()

        # Eligible prior complete covered dates in IST strictly before w_start_ist.date()
        eligible_prior_dates: List[datetime.date] = []
        for d in sorted_covered_dates:
            if d >= w_start_ist.date():
                break
            if crosses_midnight:
                next_d = d + datetime.timedelta(days=1)
                if next_d not in covered_dates_ist:
                    continue
                # Ensure historical window end strictly precedes current window start
                hist_start = datetime.datetime.combine(d, w_start_ist.timetz())
                hist_end = hist_start + window_delta
                if hist_end >= w_start_ist:
                    continue
            eligible_prior_dates.append(d)

        if len(eligible_prior_dates) < FREQUENCY_MIN_PRIOR_DAYS:
            insufficient_windows += 1
            continue

        evaluated_windows += 1

        # Current window count [w_start_ist, w_end_ist] inclusive
        cur_lo = bisect_left(ts_epochs, w_start_ist.timestamp())
        cur_hi = bisect_right(ts_epochs, w_end_ist.timestamp())
        cur_txns = sorted_txns[cur_lo:cur_hi]
        cur_count = len(cur_txns)

        # Historical counts on identical IST clock-time window [hist_start, hist_start + 30m]
        hist_counts: List[int] = []
        for d in eligible_prior_dates:
            h_start = datetime.datetime.combine(d, w_start_ist.timetz())
            h_end = h_start + window_delta
            h_lo = bisect_left(ts_epochs, h_start.timestamp())
            h_hi = bisect_right(ts_epochs, h_end.timestamp())
            hist_counts.append(h_hi - h_lo)

        med_val = statistics.median(hist_counts)
        med_dec = Decimal(str(med_val))
        required = max(Decimal(FREQUENCY_MIN_CURRENT_COUNT), FREQUENCY_MULTIPLIER * med_dec)
        is_match = Decimal(cur_count) >= required

        candidate = {
            "current_window_count": cur_count,
            "current_window_start_ist": w_start_ist.isoformat(),
            "current_window_end_ist": w_end_ist.isoformat(),
            "crosses_midnight_ist": crosses_midnight,
            "historical_dates": [d.isoformat() for d in eligible_prior_dates],
            "historical_counts": hist_counts,
            "median": str(med_dec.normalize()) if med_dec != int(med_dec) else str(int(med_dec)),
            "multiplier": int(FREQUENCY_MULTIPLIER),
            "required_threshold": str(required.normalize()) if required != int(required) else str(int(required)),
            "supporting_txn_ids": [t.txn_id for t in cur_txns],
            "_sort_key": (cur_count, float(Decimal(cur_count) - required), -w_start_ist.timestamp()),
        }

        if is_match:
            if best_match is None or candidate["_sort_key"] > best_match["_sort_key"]:
                best_match = candidate
        else:
            if best_non_match is None or candidate["_sort_key"] > best_non_match["_sort_key"]:
                best_non_match = candidate

    coverage_note = (
        f"{insufficient_windows} candidate window(s) had fewer than {FREQUENCY_MIN_PRIOR_DAYS} eligible prior complete covered IST days "
        f"and were not evaluated as non-matches."
        if insufficient_windows > 0
        else None
    )

    if best_match is not None:
        best_match.pop("_sort_key", None)
        return {
            "rule_code": "FREQUENCY_SPIKE",
            "rule_name": "Frequency Spike (30-Minute IST Rolling Window)",
            "weight": WEIGHT_FREQUENCY_SPIKE,
            "status": STATUS_MATCHED,
            "points": WEIGHT_FREQUENCY_SPIKE,
            "timezone": "Asia/Kolkata",
            "window_boundary_convention": "Closed interval [W_start, W_start + 30 min] in Asia/Kolkata (IST)",
            **best_match,
            "evaluated_window_count": evaluated_windows,
            "insufficient_history_window_count": insufficient_windows,
            "coverage_limitations": coverage_note,
            "explanation": (
                f"Detected {best_match['current_window_count']} eligible transfers in IST window "
                f"[{best_match['current_window_start_ist']}, {best_match['current_window_end_ist']}], "
                f"meeting required threshold {best_match['required_threshold']} "
                f"(max(4, 3 × historical median {best_match['median']}) across {len(best_match['historical_dates'])} "
                f"complete covered prior IST days). Awarded {WEIGHT_FREQUENCY_SPIKE} points."
            ),
        }

    if evaluated_windows > 0 and best_non_match is not None:
        best_non_match.pop("_sort_key", None)
        return {
            "rule_code": "FREQUENCY_SPIKE",
            "rule_name": "Frequency Spike (30-Minute IST Rolling Window)",
            "weight": WEIGHT_FREQUENCY_SPIKE,
            "status": STATUS_NOT_MATCHED,
            "points": 0,
            "timezone": "Asia/Kolkata",
            "window_boundary_convention": "Closed interval [W_start, W_start + 30 min] in Asia/Kolkata (IST)",
            **best_non_match,
            "evaluated_window_count": evaluated_windows,
            "insufficient_history_window_count": insufficient_windows,
            "coverage_limitations": coverage_note,
            "explanation": (
                f"Evaluated {evaluated_windows} eligible 30-minute IST window(s) for {account_id}; peak count was "
                f"{best_non_match['current_window_count']} vs required threshold {best_non_match['required_threshold']} "
                f"(historical median {best_non_match['median']} across {len(best_non_match['historical_dates'])} prior covered days). "
                f"Awarded 0 points."
            ),
        }

    return {
        "rule_code": "FREQUENCY_SPIKE",
        "rule_name": "Frequency Spike (30-Minute IST Rolling Window)",
        "weight": WEIGHT_FREQUENCY_SPIKE,
        "status": STATUS_INSUFFICIENT_HISTORY,
        "points": 0,
        "timezone": "Asia/Kolkata",
        "window_boundary_convention": "Closed interval [W_start, W_start + 30 min] in Asia/Kolkata (IST)",
        "current_window_count": None,
        "current_window_start_ist": None,
        "current_window_end_ist": None,
        "historical_dates": [d.isoformat() for d in sorted_covered_dates],
        "historical_counts": [],
        "median": None,
        "multiplier": int(FREQUENCY_MULTIPLIER),
        "required_threshold": None,
        "supporting_txn_ids": [],
        "evaluated_window_count": 0,
        "insufficient_history_window_count": insufficient_windows,
        "coverage_limitations": coverage_note or (
            f"Fewer than {FREQUENCY_MIN_PRIOR_DAYS} eligible prior complete covered IST days preceded any transaction window."
        ),
        "explanation": (
            f"Insufficient history for {account_id}: none of the {insufficient_windows} candidate window(s) had at least "
            f"{FREQUENCY_MIN_PRIOR_DAYS} complete covered prior IST days. Unavailable history is not treated as normal activity. "
            f"Awarded 0 points."
        ),
    }


# ---------------------------------------------------------------------------
# Rule 4 — Multi-Sender Outflow (10 points)
# ---------------------------------------------------------------------------


def evaluate_multi_sender_outflow(
    account_id: str,
    incoming_txns: Sequence[CleanTxn],
    outgoing_txns: Sequence[CleanTxn],
) -> Dict[str, Any]:
    """Rule 4 (10 points): >= 2 distinct senders pay account, followed by outgoing transfer to a
    counterparty different from the supporting senders within 30 minutes of the earliest supporting receipt.
    """
    window_delta = datetime.timedelta(minutes=MULTI_SENDER_WINDOW_MINUTES)

    left = 0
    right = 0
    best: Optional[Dict[str, Any]] = None
    best_sort_key: Optional[Tuple[int, float, float]] = None

    for out_txn in outgoing_txns:
        t_out = out_txn.ts_utc
        t_start = t_out - window_delta
        counterparty = out_txn.receiver_account_id

        while right < len(incoming_txns) and incoming_txns[right].ts_utc < t_out:
            right += 1
        while left < right and incoming_txns[left].ts_utc < t_start:
            left += 1

        # Filter to preceding receipts from senders strictly different from the outgoing counterparty
        supporting_in = [
            t for t in incoming_txns[left:right]
            if t.sender_account_id != counterparty and t.sender_account_id != account_id
        ]
        unique_senders = set(t.sender_account_id for t in supporting_in)

        if len(unique_senders) >= MULTI_SENDER_MIN_DISTINCT:
            first_receipt_ts = min(t.ts_utc for t in supporting_in)
            elapsed_sec = (t_out - first_receipt_ts).total_seconds()
            elapsed_min = round(elapsed_sec / 60.0, 2)
            # Highest distinct sender count, then shortest elapsed window, then earliest outgoing txn
            sort_key = (len(unique_senders), -elapsed_sec, -t_out.timestamp())
            if best is None or sort_key > best_sort_key:  # type: ignore[operator]
                best_sort_key = sort_key
                best = {
                    "distinct_sender_count": len(unique_senders),
                    "supporting_sender_account_ids": sorted(unique_senders),
                    "supporting_incoming_txn_ids": [t.txn_id for t in supporting_in],
                    "outgoing_txn_id": out_txn.txn_id,
                    "outgoing_counterparty": counterparty,
                    "first_supporting_receipt_time_utc": _iso_utc(first_receipt_ts),
                    "outgoing_timestamp_utc": _iso_utc(t_out),
                    "first_supporting_receipt_time_ist": _iso_ist(first_receipt_ts),
                    "outgoing_timestamp_ist": _iso_ist(t_out),
                    "elapsed_seconds": round(elapsed_sec, 2),
                    "elapsed_minutes": elapsed_min,
                }

    if best is None:
        return {
            "rule_code": "MULTI_SENDER_OUTFLOW",
            "rule_name": "Multi-Sender Outflow (30-Minute Window)",
            "weight": WEIGHT_MULTI_SENDER_OUTFLOW,
            "status": STATUS_NOT_MATCHED,
            "points": 0,
            "distinct_sender_count": 0,
            "supporting_sender_account_ids": [],
            "supporting_incoming_txn_ids": [],
            "outgoing_txn_id": None,
            "outgoing_counterparty": None,
            "first_supporting_receipt_time_utc": None,
            "outgoing_timestamp_utc": None,
            "elapsed_seconds": None,
            "elapsed_minutes": None,
            "explanation": (
                f"Account {account_id} did not receive funds from >= 2 distinct senders followed within 30 minutes "
                f"by an outgoing transfer to a different counterparty. Awarded 0 points."
            ),
        }

    return {
        "rule_code": "MULTI_SENDER_OUTFLOW",
        "rule_name": "Multi-Sender Outflow (30-Minute Window)",
        "weight": WEIGHT_MULTI_SENDER_OUTFLOW,
        "status": STATUS_MATCHED,
        "points": WEIGHT_MULTI_SENDER_OUTFLOW,
        **best,
        "explanation": (
            f"Account {account_id} received transfers from {best['distinct_sender_count']} distinct senders "
            f"({', '.join(best['supporting_sender_account_ids'])}) and transferred onward via {best['outgoing_txn_id']} "
            f"to distinct counterparty {best['outgoing_counterparty']} within {best['elapsed_minutes']} minutes "
            f"of the earliest supporting receipt. Awarded {WEIGHT_MULTI_SENDER_OUTFLOW} points."
        ),
    }


# ---------------------------------------------------------------------------
# Score Aggregation & Persistence
# ---------------------------------------------------------------------------


def _compute_data_sufficiency(r1_status: str, r3_status: str) -> str:
    miss_ev = r1_status == STATUS_INSUFFICIENT_EVIDENCE
    miss_hist = r3_status == STATUS_INSUFFICIENT_HISTORY
    if miss_ev and miss_hist:
        return "INSUFFICIENT_DATA"
    if miss_ev:
        return "INSUFFICIENT_EVIDENCE"
    if miss_hist:
        return "INSUFFICIENT_HISTORY"
    return "COMPLETE"


def _compute_input_fingerprint(
    dataset_scope: str,
    account_id: str,
    account_txns: Sequence[CleanTxn],
    r1_complaint_ids: Sequence[str],
    covered_dates_ist: Set[datetime.date],
) -> str:
    payload = {
        "rule_config_version": RULE_CONFIG_VERSION,
        "dataset_scope": dataset_scope,
        "account_id": account_id,
        "txns": [
            (t.txn_id, t.sender_account_id, t.receiver_account_id, fmt_money(t.amount), _iso_utc(t.ts_utc))
            for t in account_txns
        ],
        "complaints": list(r1_complaint_ids),
        "covered_dates_ist": sorted(d.isoformat() for d in covered_dates_ist),
    }
    raw = json.dumps(payload, sort_keys=True)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _resolve_target_accounts(
    db: Session,
    dataset_scope: str,
    eligible_txns: Sequence[CleanTxn],
    registry_by_acc: Dict[str, List[Dict[str, Any]]],
    explicit_account_ids: Optional[Sequence[str]] = None,
) -> List[str]:
    if explicit_account_ids:
        existing = {
            r[0]
            for r in db.query(Account.account_id)
            .filter(Account.account_id.in_(list(explicit_account_ids)))
            .all()
        }
        return sorted(existing)

    acc_ids: Set[str] = set()
    for t in eligible_txns:
        acc_ids.add(t.sender_account_id)
        acc_ids.add(t.receiver_account_id)
    acc_ids.update(registry_by_acc.keys())

    if dataset_scope == VALIDATION_DATASET_SCOPE:
        # Include any isolated validation accounts even if they have 0 completed txns
        val_accs = [
            r[0]
            for r in db.query(Account.account_id)
            .filter(Account.account_id.like("ACC_DV_%"))
            .all()
        ]
        acc_ids.update(val_accs)
    elif dataset_scope == ACTIVE_LEDGER_SCOPE:
        all_non_val = [
            r[0]
            for r in db.query(Account.account_id)
            .filter(~Account.account_id.like("ACC_DV_%"))
            .all()
        ]
        acc_ids.update(all_non_val)
        acc_ids = {a for a in acc_ids if not a.startswith("ACC_DV_")}

    return sorted(acc_ids)


def _append_detect_audit(
    db: Session,
    actor_id: str,
    action_type: str,
    description: str,
    payload: Dict[str, Any],
) -> None:
    last = (
        db.query(AuditLog)
        .filter(AuditLog.case_id.is_(None), AuditLog.action_type.like("DETECT_%"))
        .order_by(AuditLog.id.desc())
        .first()
    )
    prev_hash = last.verification_hash if last else GENESIS_HASH
    actor = f"DetectEngine ({actor_id})"
    ts = datetime.datetime.utcnow()
    db.add(
        AuditLog(
            case_id=None,
            alert_id=None,
            actor=actor,
            action_type=action_type,
            description=description,
            input_payload={"rule_config_version": RULE_CONFIG_VERSION},
            output_payload=payload,
            execution_time_ms=0.0,
            verification_hash=entry_hash(actor, action_type, ts, payload, prev_hash),
            prev_hash=prev_hash,
            timestamp=ts,
        )
    )


def run_detect_evaluation(
    db: Session,
    dataset_scope: str = ACTIVE_LEDGER_SCOPE,
    account_ids: Optional[Sequence[str]] = None,
    evaluated_by: str = "system",
    persist: bool = True,
) -> Dict[str, Any]:
    """Execute deterministic DETECT scoring across all target accounts in `dataset_scope`."""
    eligible_txns, scan_stats = _load_eligible_transactions(db, dataset_scope)
    auth_links = _load_authoritative_complaint_links(db, dataset_scope)
    global_covered_dates, per_acc_covered_dates = _load_complete_coverage_dates(db, dataset_scope)
    registry_by_acc = _load_registry_entries(db, dataset_scope)

    target_accounts = _resolve_target_accounts(
        db, dataset_scope, eligible_txns, registry_by_acc, explicit_account_ids=account_ids
    )

    txns_by_id: Dict[str, CleanTxn] = {t.txn_id: t for t in eligible_txns}
    incoming_by_acc: Dict[str, List[CleanTxn]] = defaultdict(list)
    outgoing_by_acc: Dict[str, List[CleanTxn]] = defaultdict(list)
    all_by_acc: Dict[str, List[CleanTxn]] = defaultdict(list)

    for t in eligible_txns:
        outgoing_by_acc[t.sender_account_id].append(t)
        incoming_by_acc[t.receiver_account_id].append(t)
        all_by_acc[t.sender_account_id].append(t)
        all_by_acc[t.receiver_account_id].append(t)

    reachability, valid_link_count = build_complaint_reachability_index(
        txns_by_id, outgoing_by_acc, auth_links
    )

    run_id = f"DTRUN_{uuid.uuid4().hex[:10].upper()}"
    now_utc = datetime.datetime.utcnow()
    is_synth = dataset_scope in {VALIDATION_DATASET_SCOPE, "SYNTHETIC_SEED"}

    results: List[DetectEvaluation] = []
    priority_counts = {"HIGH": 0, "MEDIUM": 0, "LOW": 0}

    for acc_id in target_accounts:
        in_txns = incoming_by_acc.get(acc_id, [])
        out_txns = outgoing_by_acc.get(acc_id, [])
        acc_txns = all_by_acc.get(acc_id, [])
        covered = global_covered_dates | per_acc_covered_dates.get(acc_id, set())

        r1 = evaluate_complaint_convergence(acc_id, reachability, valid_link_count)
        r2 = evaluate_rapid_outflow(acc_id, in_txns, out_txns)
        r3 = evaluate_frequency_spike(acc_id, acc_txns, covered)
        r4 = evaluate_multi_sender_outflow(acc_id, in_txns, out_txns)

        total_score = (
            (WEIGHT_COMPLAINT_CONVERGENCE if r1["status"] == STATUS_MATCHED else 0)
            + (WEIGHT_RAPID_OUTFLOW if r2["status"] == STATUS_MATCHED else 0)
            + (WEIGHT_FREQUENCY_SPIKE if r3["status"] == STATUS_MATCHED else 0)
            + (WEIGHT_MULTI_SENDER_OUTFLOW if r4["status"] == STATUS_MATCHED else 0)
        )
        band = priority_band_for_score(total_score)
        priority_counts[band] += 1
        sufficiency = _compute_data_sufficiency(r1["status"], r3["status"])

        supporting_txns = sorted(
            set(
                r1.get("reported_txn_ids", [])
                + r1.get("subsequent_txn_ids", [])
                + ([r2["outgoing_txn_id"]] if r2.get("outgoing_txn_id") else [])
                + r2.get("supporting_incoming_txn_ids", [])
                + r3.get("supporting_txn_ids", [])
                + ([r4["outgoing_txn_id"]] if r4.get("outgoing_txn_id") else [])
                + r4.get("supporting_incoming_txn_ids", [])
            )
        )
        supporting_complaints = list(r1.get("complaint_ids", []))

        in_vol = sum((t.amount for t in in_txns), ZERO)
        out_vol = sum((t.amount for t in out_txns), ZERO)
        volume_ctx = {
            "incoming_count": len(in_txns),
            "outgoing_count": len(out_txns),
            "total_completed_count": len(acc_txns),
            "incoming_volume_inr": fmt_money(in_vol),
            "outgoing_volume_inr": fmt_money(out_vol),
            "total_volume_inr": fmt_money(in_vol + out_vol),
            "detect_points_contributed": 0,
            "note": "Supplementary context only — transaction volume contributes 0 points to DETECT.",
        }

        reg_entries = registry_by_acc.get(acc_id, [])
        registry_ctx = {
            "flagged": len(reg_entries) > 0,
            "flag_count": len(reg_entries),
            "entries": reg_entries,
            "detect_points_contributed": 0,
            "note": "Supplementary context only — suspect-registry flags contribute 0 points to DETECT.",
        }

        rule_results = {
            "complaint_convergence": r1,
            "rapid_outflow": r2,
            "frequency_spike": r3,
            "multi_sender_outflow": r4,
        }

        fingerprint = _compute_input_fingerprint(
            dataset_scope, acc_id, acc_txns, supporting_complaints, covered
        )

        ev = DetectEvaluation(
            evaluation_id=f"DTEVAL_{uuid.uuid4().hex[:10].upper()}",
            run_id=run_id,
            account_id=acc_id,
            dataset_scope=dataset_scope,
            rule_config_version=RULE_CONFIG_VERSION,
            evaluated_at=now_utc,
            evaluated_by=evaluated_by,
            total_score=total_score,
            priority_band=band,
            complaint_convergence_status=r1["status"],
            complaint_convergence_points=r1["points"],
            rapid_outflow_status=r2["status"],
            rapid_outflow_points=r2["points"],
            frequency_spike_status=r3["status"],
            frequency_spike_points=r3["points"],
            multi_sender_outflow_status=r4["status"],
            multi_sender_outflow_points=r4["points"],
            data_sufficiency=sufficiency,
            rule_results_json=rule_results,
            supporting_txn_ids_json=supporting_txns,
            supporting_complaint_ids_json=supporting_complaints,
            registry_context_json=registry_ctx,
            volume_context_json=volume_ctx,
            input_fingerprint=fingerprint,
            is_synthetic=is_synth,
        )
        results.append(ev)
        if persist:
            db.add(ev)

    if persist:
        _append_detect_audit(
            db,
            actor_id=evaluated_by,
            action_type="DETECT_EVALUATION_CREATED",
            description=(
                f"Executed DETECT {RULE_CONFIG_VERSION} run {run_id} on scope '{dataset_scope}' "
                f"({len(results)} accounts: {priority_counts['HIGH']} HIGH, "
                f"{priority_counts['MEDIUM']} MEDIUM, {priority_counts['LOW']} LOW)."
            ),
            payload={
                "run_id": run_id,
                "dataset_scope": dataset_scope,
                "accounts_evaluated": len(results),
                "priority_counts": priority_counts,
                "scan_stats": scan_stats,
            },
        )
        db.commit()

    return {
        "run_id": run_id,
        "dataset_scope": dataset_scope,
        "rule_config_version": RULE_CONFIG_VERSION,
        "evaluated_at": _iso_utc(now_utc),
        "accounts_evaluated": len(results),
        "priority_counts": priority_counts,
        "scan_stats": scan_stats,
        "evaluations": results,
    }


def _latest_evaluations_for_scope(db: Session, dataset_scope: str) -> List[DetectEvaluation]:
    """Return the latest DetectEvaluation row per account for `dataset_scope`."""
    subq = (
        db.query(
            DetectEvaluation.account_id,
            func.max(DetectEvaluation.id).label("max_id"),
        )
        .filter(DetectEvaluation.dataset_scope == dataset_scope)
        .group_by(DetectEvaluation.account_id)
        .subquery()
    )
    return (
        db.query(DetectEvaluation)
        .join(subq, DetectEvaluation.id == subq.c.max_id)
        .order_by(DetectEvaluation.total_score.desc(), DetectEvaluation.account_id.asc())
        .all()
    )


def ensure_latest_evaluations(
    db: Session,
    dataset_scope: str = ACTIVE_LEDGER_SCOPE,
    evaluated_by: str = "system",
) -> List[DetectEvaluation]:
    rows = _latest_evaluations_for_scope(db, dataset_scope)
    if not rows:
        run_res = run_detect_evaluation(db, dataset_scope=dataset_scope, evaluated_by=evaluated_by, persist=True)
        rows = run_res["evaluations"]
    return rows


def serialize_detect_evaluation(
    db: Session,
    ev: DetectEvaluation,
    include_detail: bool = False,
    account_map: Optional[Dict[str, Tuple[Account, Optional[Customer]]]] = None,
    verification_map: Optional[Dict[str, VerificationReview]] = None,
) -> Dict[str, Any]:
    if account_map is not None and ev.account_id in account_map:
        acc, cust = account_map[ev.account_id]
    else:
        acc = db.query(Account).filter(Account.account_id == ev.account_id).first()
        cust = db.query(Customer).filter(Customer.customer_id == acc.customer_id).first() if acc else None

    if verification_map is not None:
        latest_ver = verification_map.get(ev.account_id)
    else:
        latest_ver = (
            db.query(VerificationReview)
            .filter(
                VerificationReview.account_id == ev.account_id,
                VerificationReview.dataset_scope == ev.dataset_scope,
            )
            .order_by(VerificationReview.created_at.desc(), VerificationReview.id.desc())
            .first()
        )

    base = {
        "evaluation_id": ev.evaluation_id,
        "run_id": ev.run_id,
        "account_id": ev.account_id,
        "customer_id": acc.customer_id if acc else None,
        "holder_name": cust.full_name if cust else ev.account_id,
        "account_type": acc.account_type if acc else None,
        "dataset_scope": ev.dataset_scope,
        "rule_config_version": ev.rule_config_version,
        "evaluated_at": _iso_utc(ev.evaluated_at),
        "total_score": ev.total_score,
        "priority_band": ev.priority_band,
        "complaint_convergence_status": ev.complaint_convergence_status,
        "complaint_convergence_points": ev.complaint_convergence_points,
        "rapid_outflow_status": ev.rapid_outflow_status,
        "rapid_outflow_points": ev.rapid_outflow_points,
        "frequency_spike_status": ev.frequency_spike_status,
        "frequency_spike_points": ev.frequency_spike_points,
        "multi_sender_outflow_status": ev.multi_sender_outflow_status,
        "multi_sender_outflow_points": ev.multi_sender_outflow_points,
        "data_sufficiency": ev.data_sufficiency,
        "verification_status": latest_ver.workflow_status if latest_ver else None,
        "verification_id": latest_ver.verification_id if latest_ver else None,
        "verification_assessment": latest_ver.assessment if latest_ver else None,
        "is_synthetic": bool(ev.is_synthetic),
        "score_source": "DETECT Investigation Priority Score",
    }
    if not include_detail:
        return base

    return {
        **base,
        "rule_results": ev.rule_results_json or {},
        "supporting_txn_ids": ev.supporting_txn_ids_json or [],
        "supporting_complaint_ids": ev.supporting_complaint_ids_json or [],
        "registry_context": ev.registry_context_json or {
            "flagged": False,
            "flag_count": 0,
            "entries": [],
            "detect_points_contributed": 0,
        },
        "volume_context": ev.volume_context_json or {
            "incoming_count": 0,
            "outgoing_count": 0,
            "total_completed_count": 0,
            "incoming_volume_inr": "0.00",
            "outgoing_volume_inr": "0.00",
            "total_volume_inr": "0.00",
            "detect_points_contributed": 0,
        },
        "input_fingerprint": ev.input_fingerprint,
        "disclaimer": DETECT_DISCLAIMER,
    }


def get_detect_summary(db: Session, dataset_scope: str = ACTIVE_LEDGER_SCOPE) -> Dict[str, Any]:
    rows = ensure_latest_evaluations(db, dataset_scope=dataset_scope)
    high = sum(1 for r in rows if r.priority_band == "HIGH")
    med = sum(1 for r in rows if r.priority_band == "MEDIUM")
    low = sum(1 for r in rows if r.priority_band == "LOW")
    insuff_ev = sum(1 for r in rows if r.complaint_convergence_status == STATUS_INSUFFICIENT_EVIDENCE)
    insuff_hist = sum(1 for r in rows if r.frequency_spike_status == STATUS_INSUFFICIENT_HISTORY)

    global_dates, per_acc_dates = _load_complete_coverage_dates(db, dataset_scope)
    all_cov_dates = set(global_dates)
    for ds in per_acc_dates.values():
        all_cov_dates.update(ds)
    sorted_cov = sorted(all_cov_dates)

    auth_links = _load_authoritative_complaint_links(db, dataset_scope)
    distinct_complaints = sorted({l.complaint_id for l in auth_links})
    latest_ts = max((r.evaluated_at for r in rows), default=None)

    available_scopes = [ACTIVE_LEDGER_SCOPE]
    raw_scopes = [
        r[0]
        for r in db.query(Transaction.source_dataset).distinct().all()
        if r[0]
    ]
    for s in sorted(set(raw_scopes)):
        if s not in available_scopes:
            available_scopes.append(s)

    return {
        "dataset_scope": dataset_scope,
        "available_scopes": available_scopes,
        "rule_config_version": RULE_CONFIG_VERSION,
        "score_source": "DETECT Investigation Priority Score",
        "evaluated_at": _iso_utc(latest_ts) if latest_ts else None,
        "accounts_evaluated": len(rows),
        "high_priority_accounts": high,
        "medium_priority_accounts": med,
        "low_priority_accounts": low,
        "accounts_with_insufficient_evidence": insuff_ev,
        "accounts_with_insufficient_history": insuff_hist,
        "dataset_coverage": {
            "complete_covered_ist_days": len(sorted_cov),
            "earliest_covered_ist_date": sorted_cov[0].isoformat() if sorted_cov else None,
            "latest_covered_ist_date": sorted_cov[-1].isoformat() if sorted_cov else None,
            "authoritative_complaint_links": len(auth_links),
            "distinct_authoritative_complaints": len(distinct_complaints),
        },
        "weights": {
            "complaint_convergence": WEIGHT_COMPLAINT_CONVERGENCE,
            "rapid_outflow": WEIGHT_RAPID_OUTFLOW,
            "frequency_spike": WEIGHT_FREQUENCY_SPIKE,
            "multi_sender_outflow": WEIGHT_MULTI_SENDER_OUTFLOW,
        },
        "priority_bands": {
            "LOW": "0-34",
            "MEDIUM": "35-64",
            "HIGH": "65-100",
        },
        "is_synthetic": dataset_scope in {VALIDATION_DATASET_SCOPE, "SYNTHETIC_SEED"},
        "disclaimer": DETECT_DISCLAIMER,
    }
