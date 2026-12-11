# SentinelGraph DETECT — Authoritative Rule Specification (`DETECT_RULE_SPECIFICATION.md`)

**Rule Configuration Version:** `DETECT_V1.0`  
**Implementation:** `backend/app/services/detect_engine.py`  
**Score Label:** `DETECT Investigation Priority Score` (completely separate from Existing AML Risk Score and Existing ML Anomaly Score).

---

## 1. Scoring Model & Invariants

| Rule | Weight | Condition |
|---|---:|---|
| 1. Complaint Convergence | **40** | ≥ 2 distinct authoritatively linked complaints reach account within ≤ 1 strictly later outgoing hop |
| 2. Rapid Outflow | **35** | Strongest `outgoing_amount / preceding_30m_incoming_amount >= 0.70` |
| 3. Frequency Spike | **15** | Any rolling 30-min IST window with `count >= max(4, 3 × historical_median)` across ≥ 3 complete prior covered IST days |
| 4. Multi-Sender Outflow | **10** | ≥ 2 distinct senders pay account, followed within 30 min of earliest receipt by outgoing transfer to a different counterparty |
| **Maximum Total** | **100** | Binary sum: `40·R1 + 35·R2 + 15·R3 + 10·R4` |

### Priority Bands
- **LOW:** `0–34`
- **MEDIUM:** `35–64`
- **HIGH:** `65–100`

### Non-Negotiable Invariants
- **Binary full weights only** — zero partial points; each rule contributes at most once per account per evaluation.
- **Zero-point contexts:** Transaction volume (`0` pts) and Suspect-registry flags (`0` pts) are returned strictly as supplementary context.
- **Eligible transactions only:** Completed (`txn_status == "COMPLETED"`), positive amount (`Decimal > 0.00`), non-self-transfer (`sender_account_id != receiver_account_id`).
- **Evaluation-only labels never read:** `Account.fraud_role`, `Transaction.is_fraud_injected`, and `Transaction.fraud_pattern_type` are never queried or accessed by DETECT.
- **Exact Decimal math:** Monetary sums and the `0.70` ratio check (`outgoing * 100 >= incoming * 70`) use `decimal.Decimal`.
- **Distinct rule statuses:** `MATCHED`, `NOT_MATCHED`, `INSUFFICIENT_EVIDENCE`, `INSUFFICIENT_HISTORY`. Zero points never prove an account is safe.

---

## 2. Rule Definitions & Boundary Conventions

### Rule 1 — Complaint Convergence (40 pts)
- **Authoritative provenance required:** Only `ComplaintTransactionLink` rows where `is_authoritative = True` joined to `Complaint` with `provenance_status = "AUTHORITATIVE"` (and pointing to an eligible completed transaction in the dataset scope) are used.
- `InvestigationCase.complaint_ref` / `origin_txn_id` are NOT treated as authoritative without explicit registry links.
- If zero authoritative complaint links exist in the scope: returns `INSUFFICIENT_EVIDENCE` (`0` pts).
- **Traversal:**
  - Hop 0: Direct recipient `B` of explicitly reported transaction `origin_txn`.
  - Hop 1: Recipient `X` of any eligible outgoing transaction `next_txn` from `B` with `next_txn.timestamp > origin_txn.timestamp` (**strictly later**; simultaneous and earlier transfers are rejected).
  - Hop 2+: Disallowed.
- Deduplicated by `complaint_id`. Matches iff distinct complaint count ≥ 2.
- Explicit disclaimer: *Transaction-path reachability does not prove ownership or attribution of particular funds.*

### Rule 2 — Rapid Outflow (35 pts)
- **Preceding interval:** `[outgoing_timestamp - 30 min, outgoing_timestamp)` — **inclusive** at exact 30-minute start (`<=`), **strictly exclusive** at outgoing timestamp (`<`), excluding simultaneous receipts.
- Uses an `O(N + M)` sliding window over sorted UTC timestamps.
- If `preceding_incoming_amount == 0`: that outgoing transaction cannot match (never treated as 100%).
- Exact threshold check: `outgoing_amount * 100 >= preceding_incoming_amount * 70`. No upper ratio cap.
- Completely independent of `risk_engine.py`'s 6-hour pass-through heuristic.

### Rule 3 — Frequency Spike (15 pts)
- **Timezone:** Explicit `Asia/Kolkata` (`ZoneInfo("Asia/Kolkata")`) converted from UTC storage.
- **Window boundary convention (identical in current and historical windows):** Closed rolling interval `[W_start, W_start + 30 minutes]` anchored at each eligible transaction's IST timestamp. Each eligible non-self-transfer completed transaction involving the account (incoming or outgoing) is counted once.
- **Complete-day coverage requirement:** Prior dates are drawn ONLY from `dataset_coverages` where `is_complete_day = True` (`account_scope_key` matching `*` or `account_id`). Transactions existing on an earlier date never imply complete coverage. Covered prior days with zero transactions contribute `0` to the historical distribution.
- **Midnight-crossing windows (`W_end.date() > W_start.date()`):** A prior IST date `P < W_start.date()` is eligible iff **both** `P` and `P + 1 day` are complete covered IST dates and the historical window ends strictly before `W_start`.
- **Threshold:** Requires ≥ 3 eligible prior complete covered days. `required = max(4, 3 × median(historical_counts))`. Matches iff `current_count >= required`.
- If no candidate window has ≥ 3 eligible prior complete covered days (or no coverage metadata exists), returns `INSUFFICIENT_HISTORY` (`0` pts).

### Rule 4 — Multi-Sender Outflow (10 pts)
- For each eligible outgoing transfer `out_txn` to counterparty `C` at time `t_out`:
  - Collect preceding incoming transfers `inc` with `t_out - 30 min <= inc.timestamp < t_out` and `inc.sender_account_id != C` (excluding self-transfers).
  - Compute unique sender set `S = {inc.sender_account_id}`.
  - Matches iff `|S| >= 2` (since every supporting receipt is within `[t_out - 30 min, t_out)`, the earliest supporting receipt is guaranteed within `<= 30 minutes` of `t_out`).

---

## 3. Isolated Synthetic Validation Scenarios (`DETECT_VALIDATION_V1`)

| Scenario | Account ID | Rules Matched | Expected Score | Expected Priority |
|---|---|---|---:|---|
| A | `ACC_DV_SCEN_A_CLEAN` | None | **0** | `LOW` |
| B | `ACC_DV_SCEN_B_REGISTRY_ONLY` | None (registry flag + ₹15L volume = 0 pts) | **0** | `LOW` |
| C | `ACC_DV_SCEN_C_MULTI_SENDER` | Multi-sender outflow | **10** | `LOW` |
| D | `ACC_DV_SCEN_D_FREQ_MULTI` | Frequency spike + Multi-sender outflow | **25** | `LOW` |
| E | `ACC_DV_SCEN_E_RAPID_ONLY` | Rapid outflow | **35** | `MEDIUM` |
| F | `ACC_DV_SCEN_F_COMPLAINT_ONLY` | Complaint convergence | **40** | `MEDIUM` |
| G | `ACC_DV_SCEN_G_COMPLAINT_RAPID` | Complaint convergence + Rapid outflow | **75** | `HIGH` |
| H | `ACC_DV_SCEN_H_ALL_FOUR` | All four rules | **100** | `HIGH` |
