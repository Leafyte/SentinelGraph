# SentinelGraph DETECT & VERIFY — Test & Verification Report (`DETECT_VERIFY_TEST_REPORT.md`)

## 1. Executed Test Commands & Actual Results

### 1.1 Alembic Database Migration Verification (Fresh & Existing SQLite DB)
- **Command:** Upgraded a fresh temporary SQLite DB (`0001 -> 0004`) and upgraded existing `backend/sentinelgraph.db` (`0003 -> 0004`) in place via `init_db()`.
- **Result:**
  - Fresh DB created all **27 tables** including all 8 additive DETECT & VERIFY tables (`complaints`, `complaint_transaction_links`, `dataset_coverages`, `suspect_registry_entries`, `detect_evaluations`, `verification_reviews`, `verification_evidence_checks`, `verification_decision_history`).
  - Existing `sentinelgraph.db` upgraded cleanly to revision `0004` with all **54 accounts** and **363 transactions** preserved untouched.

### 1.2 Backend Automated Test Suite (Regression + DETECT + VERIFY)
- **Command:** `cd backend && .venv/bin/python -m pytest tests -q`
- **Actual Result:** **`53 passed` in `5.70s`** (0 failed, 0 errors).

| Test Module | Scope Covered | Status |
|---|---|---|
| `tests/test_detect_engine.py` (9 test suites) | All 4 DETECT rules, duplicate complaints, 1-hop vs 2-hop, simultaneous/reversed timestamps, missing authoritative links, exact 70% Decimal ratio, below-threshold, zero denominator, simultaneous receipt exclusion, exact 30m boundaries, duplicate senders, counterparty exclusion, IST rolling window & midnight crossing, median & min-4, 3 vs <3 prior days, missing coverage, covered zero-txn days, self-transfer & non-completed exclusions, zero-point volume/registry/eval-labels, max score 100, deterministic repeatability | **PASSED (9/9)** |
| `tests/test_detect_verify_api.py` (3 test suites) | Validation Scenarios A–H exact scores (0, 0, 10, 25, 35, 40, 75, 100), isolated scope separation from `ACTIVE_LEDGER`, all 5 synthetic VERIFY demo outcomes, duplicate review 409 guard & `get_or_create`, read-only 403 block, case-level access control 403, invalid evidence rejection, secret/OTP rejection, Evidence Vault upload & association, partial save, state transition guards, justification & corroboration guards, DETECT score & Account immutability, reopen with justification, persistence after refetch, SHA-256 audit-chain verification (`GET /api/audit/verify/{case_id}`), `INSUFFICIENT_EVIDENCE` without docs | **PASSED (3/3)** |
| Existing regression suite (11 files, 41 tests) | Login/security headers/admin token/503 guard, alerts, monitor/triage, planner, subagents, workflow graph, risk scoring, fact checker & filing policy, audit chain, external IBM dataset, Modules A–P (ingestion, Decimal fund-flow, cycles, risk, ML anomalies, hidden networks, cross-case RBAC, NL assistant, reports, Evidence Vault, case workspace, fund recovery) | **PASSED (41/41)** |

### 1.3 Frontend TypeScript & Production Build Verification
- **Command:** `cd frontend && npm run build` (`tsc && vite build`)
- **Actual Result:** **PASSED** (`2377 modules transformed`, built in `2.20s`, 0 TypeScript errors, self-hosted Comic Relief font bundled cleanly).

---

## 2. Validation Scenario Verification Matrix (`DETECT_VALIDATION_V1`)

Every scenario was executed end-to-end via `POST /api/detect/validation-fixtures/seed` and asserted in `tests/test_detect_verify_api.py`:

| Scenario | Account ID | Expected | Actual | Priority | Verified |
|---|---|---:|---:|---|---|
| A | `ACC_DV_SCEN_A_CLEAN` | 0 | **0** | `LOW` | PASS |
| B | `ACC_DV_SCEN_B_REGISTRY_ONLY` | 0 | **0** | `LOW` | PASS |
| C | `ACC_DV_SCEN_C_MULTI_SENDER` | 10 | **10** | `LOW` | PASS |
| D | `ACC_DV_SCEN_D_FREQ_MULTI` | 25 | **25** | `LOW` | PASS |
| E | `ACC_DV_SCEN_E_RAPID_ONLY` | 35 | **35** | `MEDIUM` | PASS |
| F | `ACC_DV_SCEN_F_COMPLAINT_ONLY` | 40 | **40** | `MEDIUM` | PASS |
| G | `ACC_DV_SCEN_G_COMPLAINT_RAPID` | 75 | **75** | `HIGH` | PASS |
| H | `ACC_DV_SCEN_H_ALL_FOUR` | 100 | **100** | `HIGH` | PASS |

---

## 3. Environment & Limitations Note
- Backend & frontend automated suites were executed locally in this environment. Headless browser automation was not run separately; TypeScript compilation, Vite bundling, and full FastAPI `TestClient` end-to-end API flows were all executed directly and passed.
