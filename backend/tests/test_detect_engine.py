"""Comprehensive unit & integration tests for SentinelGraph DETECT (all 4 rules + invariants)."""
import datetime
import uuid
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest

from app.db.models import (
    Account,
    Complaint,
    ComplaintTransactionLink,
    Customer,
    DatasetCoverage,
    InvestigationCase,
    SuspectRegistryEntry,
    Transaction,
)
from app.db.session import SessionLocal, init_db
from app.services.detect_engine import (
    RULE_CONFIG_VERSION,
    STATUS_INSUFFICIENT_EVIDENCE,
    STATUS_INSUFFICIENT_HISTORY,
    STATUS_MATCHED,
    STATUS_NOT_MATCHED,
    run_detect_evaluation,
)

IST = ZoneInfo("Asia/Kolkata")
UTC = datetime.timezone.utc


@pytest.fixture(scope="module", autouse=True)
def _ensure_schema():
    init_db()


def _new_scope(name: str) -> str:
    return f"TEST_DETECT_{name}_{uuid.uuid4().hex[:6].upper()}"


def _ensure_account(db, account_id: str, account_type: str = "SAVINGS", fraud_role: str | None = None):
    cid = f"CUST_{account_id}"
    if not db.query(Customer).filter(Customer.customer_id == cid).first():
        db.add(
            Customer(
                customer_id=cid,
                full_name=f"Holder {account_id}",
                email=f"{cid.lower()}@test.local",
                risk_tier="MEDIUM",
                occupation="Merchant",
            )
        )
        db.flush()
    if not db.query(Account).filter(Account.account_id == account_id).first():
        db.add(
            Account(
                account_id=account_id,
                customer_id=cid,
                account_type=account_type,
                balance=50000.0,
                currency="INR",
                fraud_role=fraud_role,
            )
        )
        db.flush()


def _add_txn(
    db,
    scope: str,
    txn_id: str,
    sender: str,
    receiver: str,
    amount: float,
    ts_utc: datetime.datetime,
    status: str = "COMPLETED",
    is_fraud_injected: bool = False,
    fraud_pattern_type: str = "NONE",
):
    _ensure_account(db, sender)
    _ensure_account(db, receiver)
    naive_utc = ts_utc.astimezone(UTC).replace(tzinfo=None) if ts_utc.tzinfo else ts_utc
    db.add(
        Transaction(
            txn_id=txn_id,
            sender_account_id=sender,
            receiver_account_id=receiver,
            amount=amount,
            currency="INR",
            txn_type="UPI",
            channel="UPI",
            timestamp=naive_utc,
            txn_status=status,
            source_dataset=scope,
            is_fraud_injected=is_fraud_injected,
            fraud_pattern_type=fraud_pattern_type,
        )
    )


def _add_complaint_link(
    db,
    scope: str,
    complaint_id: str,
    txn_id: str,
    provenance_status: str = "AUTHORITATIVE",
    is_authoritative: bool = True,
):
    if not db.query(Complaint).filter(Complaint.complaint_id == complaint_id).first():
        db.add(
            Complaint(
                complaint_id=complaint_id,
                source_system="NCRP_TEST",
                dataset_scope=scope,
                provenance_status=provenance_status,
                is_synthetic=True,
                created_by="test",
            )
        )
        db.flush()
    db.add(
        ComplaintTransactionLink(
            link_id=f"LNK_{uuid.uuid4().hex[:8].upper()}",
            complaint_id=complaint_id,
            txn_id=txn_id,
            is_authoritative=is_authoritative,
            dataset_scope=scope,
            is_synthetic=True,
            linked_by="test",
        )
    )
    db.flush()


def _add_coverage(db, scope: str, ist_dates: list[str], account_scope_key: str = "*"):
    for d in ist_dates:
        db.add(
            DatasetCoverage(
                coverage_id=f"COV_{uuid.uuid4().hex[:8].upper()}",
                dataset_scope=scope,
                account_scope_key=account_scope_key,
                covered_date_ist=d,
                is_complete_day=True,
                is_synthetic=True,
            )
        )


def _eval_one(db, scope: str, account_id: str):
    res = run_detect_evaluation(db, dataset_scope=scope, account_ids=[account_id], evaluated_by="pytest", persist=False)
    assert len(res["evaluations"]) == 1
    return res["evaluations"][0]


# ---------------------------------------------------------------------------
# RULE 1: COMPLAINT CONVERGENCE (40 pts)
# ---------------------------------------------------------------------------


def test_rule1_two_distinct_complaints_hop1_and_direct_hop0():
    db = SessionLocal()
    try:
        scope = _new_scope("R1_MATCH")
        t0 = datetime.datetime(2026, 11, 10, 4, 0, 0, tzinfo=UTC)
        # C1 -> TX1 (V1 -> B) -> TX3 (B -> X strictly later)
        # C2 -> TX2 (V2 -> D) -> TX4 (D -> X strictly later)
        # Also C1 & C2 direct to Y
        _add_txn(db, scope, f"TX1_{scope}", f"V1_{scope}", f"B_{scope}", 10000, t0)
        _add_txn(db, scope, f"TX2_{scope}", f"V2_{scope}", f"D_{scope}", 12000, t0 + datetime.timedelta(minutes=5))
        _add_txn(db, scope, f"TX3_{scope}", f"B_{scope}", f"X_{scope}", 9000, t0 + datetime.timedelta(minutes=45))
        _add_txn(db, scope, f"TX4_{scope}", f"D_{scope}", f"X_{scope}", 11000, t0 + datetime.timedelta(minutes=50))
        # Direct recipients for Y
        _add_txn(db, scope, f"TXD1_{scope}", f"V3_{scope}", f"Y_{scope}", 5000, t0)
        _add_txn(db, scope, f"TXD2_{scope}", f"V4_{scope}", f"Y_{scope}", 6000, t0 + datetime.timedelta(minutes=10))
        # Hop 2 from X -> Z (MUST NOT be reached by C1/C2)
        _add_txn(db, scope, f"TX5_{scope}", f"X_{scope}", f"Z_{scope}", 18000, t0 + datetime.timedelta(hours=2))
        db.flush()

        _add_complaint_link(db, scope, f"C1_{scope}", f"TX1_{scope}")
        _add_complaint_link(db, scope, f"C2_{scope}", f"TX2_{scope}")
        _add_complaint_link(db, scope, f"C3_{scope}", f"TXD1_{scope}")
        _add_complaint_link(db, scope, f"C4_{scope}", f"TXD2_{scope}")
        db.commit()

        ev_x = _eval_one(db, scope, f"X_{scope}")
        assert ev_x.complaint_convergence_status == STATUS_MATCHED
        assert ev_x.complaint_convergence_points == 40
        assert ev_x.rule_results_json["complaint_convergence"]["distinct_complaint_count"] == 2
        assert ev_x.total_score == 40
        assert ev_x.priority_band == "MEDIUM"

        ev_y = _eval_one(db, scope, f"Y_{scope}")
        assert ev_y.complaint_convergence_status == STATUS_MATCHED
        assert ev_y.complaint_convergence_points == 40

        # Hop 2 disallowed
        ev_z = _eval_one(db, scope, f"Z_{scope}")
        assert ev_z.complaint_convergence_status == STATUS_NOT_MATCHED
        assert ev_z.complaint_convergence_points == 0
    finally:
        db.close()


def test_rule1_duplicate_complaint_simultaneous_and_reversed_time_rejected():
    db = SessionLocal()
    try:
        scope = _new_scope("R1_EDGE")
        t0 = datetime.datetime(2026, 11, 10, 5, 0, 0, tzinfo=UTC)
        # Same complaint linked to two different transactions reaching X -> distinct count = 1 -> NOT_MATCHED
        _add_txn(db, scope, f"TX1_{scope}", f"V1_{scope}", f"B1_{scope}", 5000, t0)
        _add_txn(db, scope, f"TX2_{scope}", f"V2_{scope}", f"B2_{scope}", 5000, t0)
        _add_txn(db, scope, f"TX3_{scope}", f"B1_{scope}", f"X_{scope}", 4000, t0 + datetime.timedelta(hours=1))
        _add_txn(db, scope, f"TX4_{scope}", f"B2_{scope}", f"X_{scope}", 4000, t0 + datetime.timedelta(hours=1))

        # Second account W: C_SIM has simultaneous hop (ts == origin), C_REV has reversed-time hop (ts < origin)
        _add_txn(db, scope, f"TXS1_{scope}", f"V3_{scope}", f"S1_{scope}", 5000, t0)
        _add_txn(db, scope, f"TXS2_{scope}", f"S1_{scope}", f"W_{scope}", 4000, t0)  # simultaneous -> rejected
        _add_txn(db, scope, f"TXR1_{scope}", f"V4_{scope}", f"R1_{scope}", 5000, t0)
        _add_txn(db, scope, f"TXR2_{scope}", f"R1_{scope}", f"W_{scope}", 4000, t0 - datetime.timedelta(minutes=1))  # earlier -> rejected
        db.flush()

        _add_complaint_link(db, scope, f"C_DUP_{scope}", f"TX1_{scope}")
        _add_complaint_link(db, scope, f"C_DUP_{scope}", f"TX2_{scope}")
        _add_complaint_link(db, scope, f"C_SIM_{scope}", f"TXS1_{scope}")
        _add_complaint_link(db, scope, f"C_REV_{scope}", f"TXR1_{scope}")
        db.commit()

        ev_x = _eval_one(db, scope, f"X_{scope}")
        assert ev_x.complaint_convergence_status == STATUS_NOT_MATCHED
        assert ev_x.rule_results_json["complaint_convergence"]["distinct_complaint_count"] == 1
        assert ev_x.complaint_convergence_points == 0

        ev_w = _eval_one(db, scope, f"W_{scope}")
        assert ev_w.complaint_convergence_status == STATUS_NOT_MATCHED
        assert ev_w.rule_results_json["complaint_convergence"]["distinct_complaint_count"] == 0
    finally:
        db.close()


def test_rule1_missing_authoritative_links_returns_insufficient_evidence():
    db = SessionLocal()
    try:
        scope = _new_scope("R1_NOAUTH")
        t0 = datetime.datetime(2026, 11, 10, 6, 0, 0, tzinfo=UTC)
        _add_txn(db, scope, f"TX1_{scope}", f"V1_{scope}", f"X_{scope}", 10000, t0)
        _add_txn(db, scope, f"TX2_{scope}", f"V2_{scope}", f"X_{scope}", 10000, t0 + datetime.timedelta(hours=1))
        # Even if InvestigationCase has complaint_ref & origin_txn_id, or non-authoritative link exists:
        db.add(
            InvestigationCase(
                case_id=f"CASE_NONAUTH_{scope}",
                complaint_ref="NCRP-UNVERIFIED-1",
                origin_txn_id=f"TX1_{scope}",
                status="OPEN",
            )
        )
        db.flush()
        _add_complaint_link(db, scope, f"C_UNVER_{scope}", f"TX1_{scope}", provenance_status="UNVERIFIED", is_authoritative=False)
        db.commit()

        ev = _eval_one(db, scope, f"X_{scope}")
        assert ev.complaint_convergence_status == STATUS_INSUFFICIENT_EVIDENCE
        assert ev.complaint_convergence_points == 0
    finally:
        db.close()


# ---------------------------------------------------------------------------
# RULE 2: RAPID OUTFLOW (35 pts)
# ---------------------------------------------------------------------------


def test_rule2_exact_70pct_below_threshold_zero_denom_simultaneous_and_30m_boundary():
    db = SessionLocal()
    try:
        scope = _new_scope("R2_MATH")
        t0 = datetime.datetime(2026, 11, 10, 8, 0, 0, tzinfo=UTC)

        # Account EXACT: 10000 in at t0, 7000 out at t0+30m (exact 30m boundary & exact 70%!) -> MATCHED (35)
        _add_txn(db, scope, f"TXE1_{scope}", f"S1_{scope}", f"EXACT_{scope}", 10000.00, t0)
        _add_txn(db, scope, f"TXE2_{scope}", f"EXACT_{scope}", f"R1_{scope}", 7000.00, t0 + datetime.timedelta(minutes=30))

        # Account BELOW: 10000 in at t0, 6999.99 out at t0+10m -> 0.699999 < 0.70 -> NOT_MATCHED
        _add_txn(db, scope, f"TXB1_{scope}", f"S1_{scope}", f"BELOW_{scope}", 10000.00, t0)
        _add_txn(db, scope, f"TXB2_{scope}", f"BELOW_{scope}", f"R1_{scope}", 6999.99, t0 + datetime.timedelta(minutes=10))

        # Account ZERODENOM: outgoing only, no preceding incoming -> NOT_MATCHED (never 100%)
        _add_txn(db, scope, f"TXZ1_{scope}", f"ZERODENOM_{scope}", f"R1_{scope}", 50000.00, t0)

        # Account SIMULT: incoming at exact same timestamp as outgoing -> excluded -> zero denom -> NOT_MATCHED
        _add_txn(db, scope, f"TXS1_{scope}", f"S1_{scope}", f"SIMULT_{scope}", 10000.00, t0)
        _add_txn(db, scope, f"TXS2_{scope}", f"SIMULT_{scope}", f"R1_{scope}", 9500.00, t0)

        # Account PAST30: incoming at t0, outgoing at t0 + 30m + 1s -> outside 30m -> NOT_MATCHED
        _add_txn(db, scope, f"TXP1_{scope}", f"S1_{scope}", f"PAST30_{scope}", 10000.00, t0)
        _add_txn(db, scope, f"TXP2_{scope}", f"PAST30_{scope}", f"R1_{scope}", 9500.00, t0 + datetime.timedelta(minutes=30, seconds=1))

        # Account OVER100: no upper cap (15000 / 10000 = 1.50 >= 0.70) -> MATCHED (35)
        _add_txn(db, scope, f"TXO1_{scope}", f"S1_{scope}", f"OVER100_{scope}", 10000.00, t0)
        _add_txn(db, scope, f"TXO2_{scope}", f"OVER100_{scope}", f"R1_{scope}", 15000.00, t0 + datetime.timedelta(minutes=5))
        db.commit()

        ev_exact = _eval_one(db, scope, f"EXACT_{scope}")
        assert ev_exact.rapid_outflow_status == STATUS_MATCHED
        assert ev_exact.rapid_outflow_points == 35
        assert Decimal(ev_exact.rule_results_json["rapid_outflow"]["strongest_ratio"]) == Decimal("0.7000")

        ev_below = _eval_one(db, scope, f"BELOW_{scope}")
        assert ev_below.rapid_outflow_status == STATUS_NOT_MATCHED
        assert ev_below.rapid_outflow_points == 0

        ev_zero = _eval_one(db, scope, f"ZERODENOM_{scope}")
        assert ev_zero.rapid_outflow_status == STATUS_NOT_MATCHED
        assert ev_zero.rapid_outflow_points == 0

        ev_sim = _eval_one(db, scope, f"SIMULT_{scope}")
        assert ev_sim.rapid_outflow_status == STATUS_NOT_MATCHED
        assert ev_sim.rapid_outflow_points == 0

        ev_past = _eval_one(db, scope, f"PAST30_{scope}")
        assert ev_past.rapid_outflow_status == STATUS_NOT_MATCHED
        assert ev_past.rapid_outflow_points == 0

        ev_over = _eval_one(db, scope, f"OVER100_{scope}")
        assert ev_over.rapid_outflow_status == STATUS_MATCHED
        assert ev_over.rapid_outflow_points == 35
    finally:
        db.close()


# ---------------------------------------------------------------------------
# RULE 3: FREQUENCY SPIKE (15 pts)
# ---------------------------------------------------------------------------


def test_rule3_median_multiplier_min4_and_coverage_rules():
    db = SessionLocal()
    try:
        scope = _new_scope("R3_FREQ")
        # Covered prior days: Nov 10, 11, 12 (IST). Current day: Nov 13 (IST) at 10:00-10:30 IST.
        _add_coverage(db, scope, ["2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13"])

        # Account ACC_MED2: prior counts [2, 1, 2] -> median=2 -> required=max(4, 3*2)=6
        # Give current window 6 txns -> MATCHED (15)
        for day, cnt in [(10, 2), (11, 1), (12, 2), (13, 6)]:
            base_ist = datetime.datetime(2026, 11, day, 10, 0, 0, tzinfo=IST)
            for k in range(cnt):
                _add_txn(
                    db, scope, f"TM2_{day}_{k}_{scope}", f"P_{scope}", f"ACC_MED2_{scope}",
                    1000, base_ist + datetime.timedelta(minutes=k * 4)
                )

        # Account ACC_MED2_LOW: prior [2, 1, 2] at 10:15/10:20 -> median=2 -> required=6;
        # current=5 clustered at 10:00-10:04 so every rolling window with >=4 txns overlaps all prior txns -> NOT_MATCHED
        for day, offsets in [(10, [15, 20]), (11, [15]), (12, [15, 20]), (13, [0, 1, 2, 3, 4])]:
            base_ist = datetime.datetime(2026, 11, day, 10, 0, 0, tzinfo=IST)
            for k, off in enumerate(offsets):
                _add_txn(
                    db, scope, f"TM2L_{day}_{k}_{scope}", f"P_{scope}", f"ACC_MED2_LOW_{scope}",
                    1000, base_ist + datetime.timedelta(minutes=off)
                )

        # Account ACC_ZERO_HIST: 0 txns on all 3 covered prior days -> median=0 -> required=max(4, 0)=4
        # 4 txns on Nov 13 -> MATCHED (15)
        base13 = datetime.datetime(2026, 11, 13, 14, 0, 0, tzinfo=IST)
        for k in range(4):
            _add_txn(db, scope, f"TZ_{k}_{scope}", f"P_{scope}", f"ACC_ZERO_HIST_{scope}", 500, base13 + datetime.timedelta(minutes=k * 5))

        # Account ACC_MIN3: 0 txns on prior 3 covered days, only 3 txns on Nov 13 (< min 4) -> NOT_MATCHED
        for k in range(3):
            _add_txn(db, scope, f"TM3_{k}_{scope}", f"P_{scope}", f"ACC_MIN3_{scope}", 500, base13 + datetime.timedelta(minutes=k * 5))

        db.commit()

        ev_med2 = _eval_one(db, scope, f"ACC_MED2_{scope}")
        assert ev_med2.frequency_spike_status == STATUS_MATCHED
        assert ev_med2.frequency_spike_points == 15
        assert ev_med2.rule_results_json["frequency_spike"]["median"] == "2"
        assert ev_med2.rule_results_json["frequency_spike"]["required_threshold"] == "6"

        ev_med2_low = _eval_one(db, scope, f"ACC_MED2_LOW_{scope}")
        assert ev_med2_low.frequency_spike_status == STATUS_NOT_MATCHED
        assert ev_med2_low.frequency_spike_points == 0

        ev_zero = _eval_one(db, scope, f"ACC_ZERO_HIST_{scope}")
        assert ev_zero.frequency_spike_status == STATUS_MATCHED
        assert ev_zero.frequency_spike_points == 15
        assert ev_zero.rule_results_json["frequency_spike"]["historical_counts"] == [0, 0, 0]

        ev_min3 = _eval_one(db, scope, f"ACC_MIN3_{scope}")
        assert ev_min3.frequency_spike_status == STATUS_NOT_MATCHED
        assert ev_min3.frequency_spike_points == 0
    finally:
        db.close()


def test_rule3_fewer_than_3_prior_days_missing_coverage_and_ist_midnight_crossing():
    db = SessionLocal()
    try:
        # 1. Missing coverage: txns exist on 4 days, but zero DatasetCoverage rows -> INSUFFICIENT_HISTORY
        scope_nocov = _new_scope("R3_NOCOV")
        for day in [10, 11, 12, 13]:
            base_ist = datetime.datetime(2026, 11, day, 11, 0, 0, tzinfo=IST)
            for k in range(5 if day == 13 else 1):
                _add_txn(db, scope_nocov, f"NC_{day}_{k}_{scope_nocov}", f"P_{scope_nocov}", f"A_{scope_nocov}", 500, base_ist + datetime.timedelta(minutes=k * 2))
        db.commit()
        ev_nc = _eval_one(db, scope_nocov, f"A_{scope_nocov}")
        assert ev_nc.frequency_spike_status == STATUS_INSUFFICIENT_HISTORY
        assert ev_nc.frequency_spike_points == 0

        # 2. Only 2 prior covered days (< 3) -> INSUFFICIENT_HISTORY
        scope_2d = _new_scope("R3_2DAYS")
        _add_coverage(db, scope_2d, ["2026-11-11", "2026-11-12", "2026-11-13"])
        base13 = datetime.datetime(2026, 11, 13, 11, 0, 0, tzinfo=IST)
        for k in range(5):
            _add_txn(db, scope_2d, f"D2_{k}_{scope_2d}", f"P_{scope_2d}", f"A_{scope_2d}", 500, base13 + datetime.timedelta(minutes=k * 2))
        db.commit()
        ev_2d = _eval_one(db, scope_2d, f"A_{scope_2d}")
        assert ev_2d.frequency_spike_status == STATUS_INSUFFICIENT_HISTORY
        assert ev_2d.frequency_spike_points == 0

        # 3. IST midnight-crossing window: 23:45 IST Nov 13 -> 00:15 IST Nov 14
        # Requires 3 prior pairs (P, P+1): (10,11), (11,12), (12,13) => dates 10, 11, 12, 13 all covered!
        scope_mid = _new_scope("R3_MIDNIGHT")
        _add_coverage(db, scope_mid, ["2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14"])
        # 4 txns spanning IST midnight: 23:45, 23:55 (Nov 13 IST) and 00:05, 00:15 (Nov 14 IST)
        t_start = datetime.datetime(2026, 11, 13, 23, 45, 0, tzinfo=IST)
        for idx, delta_m in enumerate([0, 10, 20, 30]):
            _add_txn(db, scope_mid, f"MID_{idx}_{scope_mid}", f"P_{scope_mid}", f"AM_{scope_mid}", 1000, t_start + datetime.timedelta(minutes=delta_m))
        db.commit()
        ev_mid = _eval_one(db, scope_mid, f"AM_{scope_mid}")
        assert ev_mid.frequency_spike_status == STATUS_MATCHED
        assert ev_mid.frequency_spike_points == 15
        assert ev_mid.rule_results_json["frequency_spike"]["crosses_midnight_ist"] is True
        assert ev_mid.rule_results_json["frequency_spike"]["current_window_count"] == 4
    finally:
        db.close()


# ---------------------------------------------------------------------------
# RULE 4: MULTI-SENDER OUTFLOW (10 pts)
# ---------------------------------------------------------------------------


def test_rule4_multi_sender_distinct_counterparty_and_30m_boundary():
    db = SessionLocal()
    try:
        scope = _new_scope("R4_MULTI")
        t0 = datetime.datetime(2026, 11, 10, 9, 0, 0, tzinfo=UTC)

        # Valid: A -> X (t0), B -> X (t0+10m), X -> C (t0+30m exact boundary!) -> MATCHED (10)
        _add_txn(db, scope, f"M1_{scope}", f"A_{scope}", f"X_{scope}", 2000, t0)
        _add_txn(db, scope, f"M2_{scope}", f"B_{scope}", f"X_{scope}", 2000, t0 + datetime.timedelta(minutes=10))
        _add_txn(db, scope, f"M3_{scope}", f"X_{scope}", f"C_{scope}", 1000, t0 + datetime.timedelta(minutes=30))

        # Duplicate sender: A -> DUP (t0), A -> DUP (t0+5m), DUP -> C (t0+10m) -> NOT_MATCHED
        _add_txn(db, scope, f"D1_{scope}", f"A_{scope}", f"DUP_{scope}", 2000, t0)
        _add_txn(db, scope, f"D2_{scope}", f"A_{scope}", f"DUP_{scope}", 2000, t0 + datetime.timedelta(minutes=5))
        _add_txn(db, scope, f"D3_{scope}", f"DUP_{scope}", f"C_{scope}", 1000, t0 + datetime.timedelta(minutes=10))

        # Same counterparty as one of only 2 senders: A -> SAME, B -> SAME, SAME -> A -> only {B} left -> NOT_MATCHED
        _add_txn(db, scope, f"S1_{scope}", f"A_{scope}", f"SAME_{scope}", 2000, t0)
        _add_txn(db, scope, f"S2_{scope}", f"B_{scope}", f"SAME_{scope}", 2000, t0 + datetime.timedelta(minutes=5))
        _add_txn(db, scope, f"S3_{scope}", f"SAME_{scope}", f"A_{scope}", 1000, t0 + datetime.timedelta(minutes=10))

        # Past 30m from earliest receipt: A -> LATE (t0), B -> LATE (t0+10m), LATE -> C (t0+30m+1s) -> NOT_MATCHED
        _add_txn(db, scope, f"L1_{scope}", f"A_{scope}", f"LATE_{scope}", 2000, t0)
        _add_txn(db, scope, f"L2_{scope}", f"B_{scope}", f"LATE_{scope}", 2000, t0 + datetime.timedelta(minutes=10))
        _add_txn(db, scope, f"L3_{scope}", f"LATE_{scope}", f"C_{scope}", 1000, t0 + datetime.timedelta(minutes=30, seconds=1))
        db.commit()

        ev_x = _eval_one(db, scope, f"X_{scope}")
        assert ev_x.multi_sender_outflow_status == STATUS_MATCHED
        assert ev_x.multi_sender_outflow_points == 10
        assert ev_x.rule_results_json["multi_sender_outflow"]["distinct_sender_count"] == 2

        assert _eval_one(db, scope, f"DUP_{scope}").multi_sender_outflow_status == STATUS_NOT_MATCHED
        assert _eval_one(db, scope, f"SAME_{scope}").multi_sender_outflow_status == STATUS_NOT_MATCHED
        assert _eval_one(db, scope, f"LATE_{scope}").multi_sender_outflow_status == STATUS_NOT_MATCHED
    finally:
        db.close()


# ---------------------------------------------------------------------------
# INVARIANTS: EXCLUSIONS, ZERO-POINT CONTEXTS, 100-PT MAX & DETERMINISM
# ---------------------------------------------------------------------------


def test_invariants_self_transfer_non_completed_registry_volume_and_eval_labels():
    db = SessionLocal()
    try:
        scope = _new_scope("INV")
        _add_coverage(db, scope, ["2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13"])
        t0 = datetime.datetime(2026, 11, 13, 10, 0, 0, tzinfo=IST)

        # Account CLEAN_BIG: huge ₹50M volume + suspect registry flag + eval-only fraud labels +
        # self-transfers + PENDING/REVERSED txns that would otherwise trigger rules -> MUST score 0 (LOW)!
        _ensure_account(db, f"CLEAN_BIG_{scope}", fraud_role="UPI_MULE")
        _add_txn(
            db, scope, f"BIG1_{scope}", f"BIGS_{scope}", f"CLEAN_BIG_{scope}", 50_000_000.00,
            t0 - datetime.timedelta(hours=5), is_fraud_injected=True, fraud_pattern_type="MULE_ACCOUNT"
        )
        # Self-transfers (must be excluded from all rules)
        for k in range(5):
            _add_txn(db, scope, f"SELF_{k}_{scope}", f"CLEAN_BIG_{scope}", f"CLEAN_BIG_{scope}", 10000, t0 + datetime.timedelta(minutes=k))
        # Non-completed txns (PENDING / REVERSED must be excluded)
        _add_txn(db, scope, f"PEND1_{scope}", f"S1_{scope}", f"CLEAN_BIG_{scope}", 10000, t0 + datetime.timedelta(minutes=1), status="PENDING")
        _add_txn(db, scope, f"PEND2_{scope}", f"S2_{scope}", f"CLEAN_BIG_{scope}", 10000, t0 + datetime.timedelta(minutes=2), status="REVERSED")
        _add_txn(db, scope, f"PEND3_{scope}", f"CLEAN_BIG_{scope}", f"R1_{scope}", 19000, t0 + datetime.timedelta(minutes=5), status="PENDING")
        # Suspect registry flag (must contribute 0 points)
        db.add(
            SuspectRegistryEntry(
                entry_id=f"REG_{scope}",
                account_id=f"CLEAN_BIG_{scope}",
                registry_source="TEST_WATCHLIST",
                flag_label="SUSPECT_REGISTRY_HIT",
                dataset_scope=scope,
                is_synthetic=True,
            )
        )
        db.commit()

        ev = _eval_one(db, scope, f"CLEAN_BIG_{scope}")
        assert ev.total_score == 0
        assert ev.priority_band == "LOW"
        assert ev.registry_context_json["flagged"] is True
        assert ev.registry_context_json["detect_points_contributed"] == 0
        assert ev.volume_context_json["detect_points_contributed"] == 0
    finally:
        db.close()


def test_all_four_rules_score_100_and_deterministic_repeatability():
    db = SessionLocal()
    try:
        scope = _new_scope("ALL100")
        _add_coverage(db, scope, ["2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13"])
        t0 = datetime.datetime(2026, 11, 13, 12, 0, 0, tzinfo=IST)

        # Two distinct complaints via 1-hop into ACC_ALL
        _add_txn(db, scope, f"C1_ORIG_{scope}", f"VIC1_{scope}", f"HOP1_{scope}", 10000, t0 - datetime.timedelta(minutes=20))
        _add_txn(db, scope, f"C2_ORIG_{scope}", f"VIC2_{scope}", f"HOP2_{scope}", 10000, t0 - datetime.timedelta(minutes=15))
        # Both forward into ACC_ALL within 30m (gives 2 distinct senders + 20,000 incoming + complaint convergence)
        _add_txn(db, scope, f"IN1_{scope}", f"HOP1_{scope}", f"ACC_ALL_{scope}", 10000, t0)
        _add_txn(db, scope, f"IN2_{scope}", f"HOP2_{scope}", f"ACC_ALL_{scope}", 10000, t0 + datetime.timedelta(minutes=5))
        # Extra incoming from HOP3 + rapid outgoing to DEST (18000 / 22000 = 81.8% >= 70%, 4 txns in 30m vs median 0 -> spike!)
        _add_txn(db, scope, f"IN3_{scope}", f"HOP3_{scope}", f"ACC_ALL_{scope}", 2000, t0 + datetime.timedelta(minutes=8))
        _add_txn(db, scope, f"OUT1_{scope}", f"ACC_ALL_{scope}", f"DEST_{scope}", 18000, t0 + datetime.timedelta(minutes=15))
        db.flush()

        _add_complaint_link(db, scope, f"CMP1_{scope}", f"C1_ORIG_{scope}")
        _add_complaint_link(db, scope, f"CMP2_{scope}", f"C2_ORIG_{scope}")
        db.commit()

        ev1 = _eval_one(db, scope, f"ACC_ALL_{scope}")
        ev2 = _eval_one(db, scope, f"ACC_ALL_{scope}")

        assert ev1.total_score == 100
        assert ev1.priority_band == "HIGH"
        assert ev1.complaint_convergence_points == 40
        assert ev1.rapid_outflow_points == 35
        assert ev1.frequency_spike_points == 15
        assert ev1.multi_sender_outflow_points == 10
        assert ev1.rule_config_version == RULE_CONFIG_VERSION
        # Determinism
        assert ev1.total_score == ev2.total_score
        assert ev1.input_fingerprint == ev2.input_fingerprint
        assert ev1.rule_results_json == ev2.rule_results_json
    finally:
        db.close()
