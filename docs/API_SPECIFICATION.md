# SentinelGraph AI — API Specification (`API_SPECIFICATION.md`)

Base prefix: `/api`  
Interactive OpenAPI docs: `/docs`  
Security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`) and in-memory rate limiting apply globally.

### Common Identity & Access Headers (Optional for Local Dev, Enforced for Restricted Roles)
- `X-User-Id`: Investigator identifier (e.g., `Meera Kulkarni (SB-PO-1042)`)
- `X-User-Role`: `ADMINISTRATOR` | `SENIOR_INVESTIGATOR` | `INVESTIGATOR` | `ANALYST` | `READ_ONLY_REVIEWER`
- `X-Allowed-Cases`: Optional comma-separated case IDs for case-level authorization checks
- `X-Admin-Token`: Required for destructive/expensive admin actions when `ADMIN_TOKEN` is configured

---

## 1. Existing Preserved Endpoints
- `GET /api/health`
- `GET /api/alerts`, `GET /api/alerts/stats/summary`, `GET /api/alerts/{alert_id}`, `POST /api/alerts/generate`, `POST /api/alerts/prioritize`
- `GET /api/investigations`, `GET /api/investigations/{case_id}`, `POST /api/investigations/start`, `POST /api/investigations/{case_id}/feedback`
- `GET /api/audit`, `GET /api/audit/verify/{case_id}`
- `GET /api/evaluation/latest`, `GET /api/evaluation/history`, `POST /api/evaluation/run`
- `GET /api/entities/{entity_id}`

---

## 2. New Financial Intelligence Endpoints

### Module A — Transaction Explorer & Ingestion (`/api/transactions`, `/api/ingestion`)
- `GET /api/transactions`: Search/filter ledger by `account_id`, `txn_type`, `institution`, `min_amount`, `max_amount`, `start_date`, `end_date`, `search`, `source_dataset`, `limit`, `offset`.
- `POST /api/ingestion/preview`: Upload CSV, JSON, or Excel (`.xlsx`) with optional column mapping JSON. Returns normalized preview, duplicate count, and row-level validation errors **without modifying the DB**.
- `POST /api/ingestion/import`: Commit validated rows into `transactions` (auto-creating missing accounts/customers safely with provenance) and persist an `IngestionBatch` record.
- `GET /api/ingestion/batches`: List ingestion history & summaries.
- `POST /api/ingestion/connector/sync`: Run the clearly labeled synthetic banking API connector demonstration.

### Module B, C, D, E — Fund Flow, Interactive Graph, Circular Flows & Timeline (`/api/intelligence`)
- `POST /api/intelligence/fund-flow`: Reconstruct multi-layer fund flows from an originating `txn_id` (or `account_id`) with configurable `max_hops`, `time_window_hours`, `allocation_method` (`PROPORTIONAL` | `FIFO`), `min_amount`. Returns exact `Decimal` traced/untraced totals, paths, split/consolidation events, conservation checks, uncertainty flags, and interactive graph nodes/edges.
- `GET /api/intelligence/graph`: Query interactive transaction graph by `account_id` (or global top flows), `max_hops`, `min_amount`, `start_date`, `end_date`, `institution`, `risk_tier`, `max_nodes`.
- `GET /api/intelligence/cycles`: Detect time-ordered circular fund movements (`account_id` optional, `max_hops`, `window_hours`, `limit`) with involved accounts, txns, exact `Decimal` volume, duration, and neutral explanation.
- `GET /api/intelligence/timeline`: Chronological investigation timeline by `case_id` or `account_id` with `start_date`, `end_date`, `event_type` filters.

### Module F, G, H, I — Dynamic Risk, Anomalies, Hidden Networks & Cross-Case (`/api/intelligence`)
- `GET /api/intelligence/risk/{account_id}`: Dynamic explainable 0–100 account risk score with indicator breakdown, supporting txn IDs, confidence & data completeness.
- `GET /api/intelligence/risk-leaderboard`: Top scored accounts across the ledger with configurable weights.
- `POST /api/intelligence/anomalies/scan`: Run multi-model anomaly scan (`isolation_forest`, `lof`, `statistical`, `graph`) with configurable `contamination` / `z_threshold` and per-anomaly explanations.
- `GET /api/intelligence/hidden-networks`: Discover connected components, communities, common intermediaries, and hubs — strictly labeled as `DIRECTLY_OBSERVED`, `ALGORITHMICALLY_INFERRED`, or `REQUIRES_VERIFICATION`.
- `GET /api/intelligence/cross-case`: Search recurring accounts, shared payment references, and overlapping networks across authorized cases (enforcing `X-Allowed-Cases` & role permissions).

### Module J — Natural Language Investigation Assistant (`/api/assistant`)
- `POST /api/assistant/query`: Ask an investigation question scoped to `case_id` (or authorized workspace). Executes validated SQL/graph analytical tools and returns grounded answer, supporting `txn_ids`, `accounts`, `tools_executed`, and `uncertainty_notes`.
- `GET /api/assistant/history/{case_id}`: Retrieve conversation history for a case.

### Module K & P — Automated Reports & AML/FIU Workflow (`/api/reports`)
- `GET /api/reports/{case_id}/dossier`: Full structured 15-section investigation report JSON.
- `GET /api/reports/{case_id}/export?format=pdf|csv|xlsx|json`: Download reproducible report in PDF, CSV, Excel, or JSON.
- `POST /api/reports/{case_id}/fiu-workflow`: Advance or annotate internal AML/FIU review status (`DRAFT` → `INTERNAL_REVIEW` → `PO_APPROVED` → `EXPORTED_FOR_FILING`). Clearly disclaims non-direct FIU-IND submission.

### Module L — Digital Evidence Vault (`/api/evidence`)
- `POST /api/evidence/upload`: Multipart file upload (validated size & extension), computes SHA-256 hash, stores immutably, attaches to `case_id` / `account_id` / `txn_id`, and writes an audit entry.
- `GET /api/evidence`: List evidence records (filterable by `case_id`, `account_id`, `txn_id`).
- `GET /api/evidence/{evidence_id}/download`: Download original immutable file (logs access in `evidence_access_logs`).
- `GET /api/evidence/{evidence_id}/history`: View evidence access & verification history.

### Module M & O — Case Workspace & Collaboration (`/api/workspace`)
- `POST /api/workspace/cases`: Create a new manual or complaint-linked investigation case.
- `PATCH /api/workspace/cases/{case_id}`: Update assignment, priority, status, complaint ref, reported loss, or origin transaction (audit-logged).
- `GET /api/workspace/cases/{case_id}/tasks`, `POST /api/workspace/cases/{case_id}/tasks`, `PATCH /api/workspace/tasks/{task_id}`: Task management.
- `GET /api/workspace/cases/{case_id}/comments`, `POST /api/workspace/cases/{case_id}/comments`: Internal notes, observations, and collaboration feed.
- `GET /api/workspace/cases/{case_id}/activity`: Unified chronological case activity feed.

### Module N — Fund Recovery Monitoring (`/api/recovery`)
- `GET /api/recovery`: Summary dashboard across all authorized cases (exact `Decimal` totals by distinct recovery stage — never conflating traced with recovered).
- `GET /api/recovery/{case_id}`: Case-level recovery ledger & event history.
- `POST /api/recovery/{case_id}`: Create or update a transaction/account recovery record (with audit event log).
- `PATCH /api/recovery/record/{recovery_id}`: Update confirmed bank action, frozen/lien-marked amount, or recovered amount with historical transition logging.

---

## 3. SentinelGraph DETECT & VERIFY Endpoints

### SentinelGraph DETECT (`/api/detect`)
- `GET /api/detect/summary?dataset_scope=ACTIVE_LEDGER`: Overview KPIs (accounts evaluated, HIGH/MEDIUM/LOW counts, insufficient evidence/history counts, complete IST day coverage, authoritative complaint count, last evaluation timestamp).
- `GET /api/detect/accounts`: Searchable, filterable (`priority`, `data_sufficiency`, `rule_matched`), sortable, paginated DETECT account evaluations with linked VERIFY status.
- `GET /api/detect/accounts/{account_id}`: Full 4-rule explainability breakdown, supporting txn IDs, complaint paths, supplementary volume & registry context (0 pts), and `input_fingerprint`.
- `POST /api/detect/evaluations`: Execute and persist a deterministic DETECT evaluation run (`require_write_access`).
- `GET /api/detect/evaluations/{evaluation_id}`: Retrieve a persisted immutable DETECT evaluation snapshot.
- `POST /api/detect/complaints/link`: Register an authoritative complaint-to-transaction link (`require_write_access`).
- `POST /api/detect/coverage`: Register complete-day IST coverage attestations (`require_write_access`).
- `POST /api/detect/validation-fixtures/seed`: Idempotently seed isolated synthetic validation Scenarios A–H and 5 synthetic VERIFY demo reviews under `DETECT_VALIDATION_V1` (`require_write_access`).

### SentinelGraph VERIFY (`/api/verify`)
- `POST /api/verify/reviews`: Create a VERIFY review linked to an account and DETECT evaluation (returns `409` on duplicate open review unless `get_or_create=true`; `require_write_access`).
- `GET /api/verify/reviews`: List verification queue filtered by `dataset_scope`, `workflow_status`, `assessment`, `account_id`, `case_id`, `assigned_investigator` (enforces case-level access control).
- `GET /api/verify/reviews/{verification_id}`: Enriched workspace detail with immutable DETECT comparison, 5 evidence checks, Source of Funds, Customer/KYC Profile, Device/Access status, linked Evidence Vault documents, Involvement findings, linked case summary, and decision history.
- `PATCH /api/verify/reviews/{verification_id}`: Save partial progress, update evidence checks, assign investigator, update workflow status (`require_write_access`; rejects edits on `REVIEW_COMPLETED` with `409`).
- `POST /api/verify/reviews/{verification_id}/evidence`: Associate an existing Digital Evidence Vault record with manual validation status (`require_write_access`).
- `POST /api/verify/reviews/{verification_id}/decision`: Record authorized investigative assessment with mandatory justification & corroboration guards; preserves original DETECT score (`require_write_access`).
- `POST /api/verify/reviews/{verification_id}/reopen`: Reopen a completed review with mandatory justification and auditable transition (`require_write_access`).
- `GET /api/verify/reviews/{verification_id}/history`: Chronological state-transition and decision history.
- `POST /api/verify/reviews/{verification_id}/case`: Link an existing or create a new `InvestigationCase` from a VERIFY review (`require_write_access`).
