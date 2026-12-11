# SentinelGraph — DETECT & VERIFY Integration Analysis (`DETECT_VERIFY_INTEGRATION.md`)

## 1. Repository Inspection Findings (Phase 1)

### 1.1 Existing Reusable Components
- **Financial Ledger & Entities**: `Customer`, `Account`, `Transaction` in `backend/app/db/models.py` (with `txn_status`, `source_dataset`, `payment_reference`, `source_institution`, `evidence_ref` added in Alembic revision `0003`).
- **Exact Financial Arithmetic**: `backend/app/services/money.py` (`Decimal` helpers `to_decimal`, `parse_strict_positive_decimal`, `fmt_money`, `ZERO`, `QUANT`).
- **Fund-Flow & Timeline**: `backend/app/services/fund_flow.py` (`reconstruct_fund_flow`, `query_interactive_graph`, `build_investigation_timeline`) and frontend `FundFlowPage.tsx`, `TransactionExplorerPage.tsx`, `NetworkGraphView.tsx`.
- **Digital Evidence Vault**: `DigitalEvidence` & `EvidenceAccessLog` models + `/api/evidence/*` endpoints in `backend/app/api/evidence.py` (immutable content-addressed file storage, SHA-256 hashing, download integrity verification, access audit trail).
- **Case Management & Collaboration**: `InvestigationCase`, `CaseTask`, `CaseComment`, `InvestigatorFeedback` + `/api/workspace/*` endpoints in `backend/app/api/workspace.py`.
- **Tamper-Evident Audit Chain**: `AuditLog` + `entry_hash` / `verify_chain` in `backend/app/agents/auditing.py` and `/api/audit/verify/{case_id}` in `backend/app/api/audit.py`.
- **RBAC & Case-Level Access Controls**: `backend/app/security.py` (`ADMINISTRATOR`, `SENIOR_INVESTIGATOR`, `INVESTIGATOR`, `ANALYST`, `READ_ONLY_REVIEWER`, `UserContext`, `require_write_access`, `assert_case_access`, `require_admin`).
- **Frontend UI Shell**: `Layout.tsx`, `App.tsx`, `apiClient` in `frontend/src/api/client.ts` (strict honesty rules: never fake writes, explicit unavailable/offline banners), neo-brutalist black-and-white visual design with Comic Relief typography.

### 1.2 Active Dataset Contents (Observed Before Integration)
Inspected `backend/sentinelgraph.db` at Alembic head `0003`:
- `customers`: 40
- `accounts`: 54
- `transactions`: 363 (`source_dataset='SYNTHETIC_SEED'`, `txn_status='COMPLETED'`, UTC range `2026-10-11 18:25:40` to `2026-12-11 03:08:32`)
- `alerts`: 26
- `evaluation_metrics`: 9
- `investigation_cases`: 0
- Authoritative complaint-to-transaction links: **0** (none exist in the existing schema)
- Explicit complete-day IST data coverage attestations: **0** (none exist in the existing schema)

Because the active dataset lacks authoritative complaint links and explicit complete-day coverage attestations, DETECT honestly reports `INSUFFICIENT_EVIDENCE` for Rule 1 and `INSUFFICIENT_HISTORY` for Rule 3 on `SYNTHETIC_SEED` unless authoritative records are supplied—never fabricating evidence.

### 1.3 Provenance Assessment of Existing `InvestigationCase.complaint_ref` and `origin_txn_id`
`InvestigationCase` has nullable string columns `complaint_ref` and `origin_txn_id` (added in revision `0003`). Inspection of `backend/app/api/workspace.py` shows these are free-text metadata fields entered during manual case creation without foreign-key verification against `transactions` or an authoritative complaint registry. Therefore:
- They are **not** used directly as authoritative complaint links for DETECT Rule 1.
- Additive models `Complaint` and `ComplaintTransactionLink` (with `is_authoritative`, `provenance_status`, FK to `transactions.txn_id`, and `dataset_scope`) establish strict evidence provenance.

### 1.4 Separation Between Existing Risk Engine and SentinelGraph DETECT

| Aspect | Existing AML Risk Engine (`services/risk_engine.py`) | Existing Agent Risk Scoring (`agents/risk_scoring.py`) | Existing ML Anomaly (`services/anomaly_engine.py`) | **New SentinelGraph DETECT (`services/detect_engine.py`)** |
|---|---|---|---|---|
| **Purpose** | Dynamic behavioral account risk leaderboard | Case-level multi-agent score for STR tiering | Unsupervised outlier detection (IF / LOF / Z-score / Graph) | Deterministic 4-rule investigation priority triage |
| **Indicators** | Volume spike, 24h burst, 6h pass-through, alert/case links, circular flow, counterparty fan | Sub-agent signals (evidence, graph, behavior, KYC, screening) | Feature-space statistical & graph anomalies | Complaint convergence (40), Rapid outflow 30m ≥70% (35), Frequency spike 30m IST (15), Multi-sender outflow 30m (10) |
| **Scoring Style** | Continuous partial weights | Weighted composite | Anomaly scores | Strict binary full-weight rules (0 or full weight, max 100) |
| **Bands** | `LOW` / `MEDIUM` / `HIGH` / `CRITICAL` | `LOW` / `MEDIUM` / `HIGH` / `CRITICAL` | Anomaly severity | `LOW` (0–34) / `MEDIUM` (35–64) / `HIGH` (65–100) |
| **Volume / Registry Flags** | Volume contributes up to 18 pts | Contributes via sub-agents | Volume is a feature | **Strictly 0 points** (supplementary context only) |
| **Persistence** | Computed on demand | Stored on `InvestigationCase` | Computed on demand | Immutable snapshot in `detect_evaluations` |

All four engines remain completely separate and clearly labeled in APIs and UI.

### 1.5 Authentication, Authorization & Demo Security Limitations
- Current demo authentication (`frontend/src/auth/demoAuth.ts`) stores a client-side `sessionStorage` profile and attaches `X-User-Id` and `X-User-Role` headers via Axios interceptor.
- Backend `backend/app/security.py` enforces RBAC (`READ_ONLY_REVIEWER` cannot write) and case-level boundaries (`X-Allowed-Cases`, `InvestigationCase.allowed_roles_json`).
- **Demo limitation (documented explicitly)**: Client-supplied `X-User-Id` / `X-User-Role` headers are suitable for local demonstration only and are **not** production authentication. Production deployments must place SentinelGraph behind a trusted identity provider (OAuth2/OIDC JWT or mTLS gateway) that strips untrusted client headers and injects verified identity claims server-side.

### 1.6 Baseline Test Results (Before Changes)
- Command: `cd backend && .venv/bin/python -m pytest tests -q`
- Result: **41 passed** in 5.78s.
- Frontend build: `cd frontend && npm run build` passed cleanly.

### 1.7 Integration Risk & Impact Assessment
- **Zero overwrites** to `risk_engine.py`, `anomaly_engine.py`, `agents/risk_scoring.py`, `agents/filing_decision.py`, `agents/fact_checker.py`, or existing tables/migrations (`0001`–`0003`).
- Additive Alembic revision `0004_detect_and_verify` adds 8 new tables without altering existing table rows or dropping columns.
- Synthetic DETECT/VERIFY validation fixtures live strictly under isolated `dataset_scope = "DETECT_VALIDATION_V1"` (`is_synthetic = True`) so they never contaminate `SYNTHETIC_SEED` or evaluation splits.

---

## 2. Migration, Backup & Rollback Instructions

### 2.1 Database Backup Before Migrating
- **SQLite (local):** `cp backend/sentinelgraph.db backend/sentinelgraph.db.bak.$(date +%Y%m%d_%H%M%S)`
- **PostgreSQL:** `pg_dump "$DATABASE_URL" > sentinelgraph_backup_$(date +%Y%m%d_%H%M%S).sql`

### 2.2 Applying Revision `0004`
Migrations run automatically on startup via `init_db()`, or explicitly:
```bash
cd backend && .venv/bin/alembic upgrade head
```

### 2.3 Rollback to Revision `0003`
```bash
cd backend && .venv/bin/alembic downgrade 0003
```
Downgrading drops only the 8 additive DETECT/VERIFY tables (`complaints`, `complaint_transaction_links`, `dataset_coverages`, `suspect_registry_entries`, `detect_evaluations`, `verification_reviews`, `verification_evidence_checks`, `verification_decision_history`) and leaves all pre-existing tables and records intact.

---

## 3. Features Requiring Real Banking Data or Production Credentials
- **Authoritative Complaint Feeds:** Real NCRP / banking dispute complaint-to-transaction links via `POST /api/detect/complaints/link` or an authorized upstream ingestion pipeline.
- **Complete-Day IST Coverage Attestations:** Real core-banking/UPI ingestion completeness attestations via `POST /api/detect/coverage`.
- **Device & Account-Access Telemetry:** Real bank security / ATO / login-session incident extracts uploaded into the Evidence Vault by authorized security teams.
- **Production Identity Provider:** Replace client-supplied demo headers (`X-User-Id`, `X-User-Role`, `X-Allowed-Cases`) with server-verified OIDC/JWT or mTLS identity claims.
- **External Watchlist / Suspect Registry Feeds:** Real sanctioned/suspect registry feeds (always kept strictly 0-point supplementary context in DETECT).
- **Optional LLM Narrative Rewording:** `GROQ_API_KEY` (only affects existing LangGraph/assistant prose formatting; DETECT and VERIFY are 100% deterministic and never use an LLM).
