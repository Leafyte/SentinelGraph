# SentinelGraph VERIFY — Evidence Investigation Workflow (`VERIFY_WORKFLOW.md`)

**Implementation:** `backend/app/services/verification_service.py`, `backend/app/api/verify.py`, `frontend/src/pages/VerifyPage.tsx`, `frontend/src/pages/VerificationDetailPage.tsx`.  
**Assessment Label:** `VERIFY Evidence Assessment` (an evidence-based human review module — NOT a second numerical fraud score).

---

## 1. Core Principles

1. **DETECT Score Immutability:** Completing or reopening a VERIFY review NEVER modifies `DetectEvaluation.total_score`, `priority_band`, `Account.balance`, `Account.status`, existing AML risk scores, STR filing decisions, or fund recovery records.
2. **Separation of Status vs Assessment:**
   - **Workflow Status** tracks investigative progress: `OPEN` → `EVIDENCE_COLLECTION` ↔ `UNDER_REVIEW` ↔ `PENDING_INFORMATION` → `REVIEW_COMPLETED`.
   - **Investigative Assessment** records the authorized human finding:
     - `LEGITIMATE_ACTIVITY_SUPPORTED`
     - `SUSPECTED_KNOWING_MULE_ACTIVITY`
     - `SUSPECTED_UNWITTING_MULE_ACTIVITY`
     - `SUSPECTED_ACCOUNT_COMPROMISE`
     - `INSUFFICIENT_EVIDENCE`
3. **No Automatic Accusations or Actions:** SentinelGraph never infers guilt or intent automatically and never auto-freezes accounts or auto-files STRs.

---

## 2. Five Structured VERIFY Evidence Components

Each `VerificationReview` maintains five `VerificationEvidenceCheck` records with statuses:
`NOT_REVIEWED` | `EVIDENCE_UNAVAILABLE` | `EVIDENCE_SUPPORTS_EXPLANATION` | `EVIDENCE_RAISES_CONCERNS` | `CONFLICTING_EVIDENCE`.

1. **Source of Funds (`SOURCE_OF_FUNDS`):** Reuses ledger transactions and complaint reachability to display incoming/outgoing history, observable source and intermediary accounts, and relationship classifications (`CONFIRMED_COMPLAINT_LINKED`, `CONFIRMED_TRANSACTION_RELATIONSHIP`, `UNCONFIRMED_RELATIONSHIP`, `MISSING_EVIDENCE`) with explicit attribution disclaimers.
2. **Customer & KYC Profile (`CUSTOMER_KYC_PROFILE`):** Displays `Customer` and `Account` metadata without demographic proxies or invented occupational baselines. Investigators record: `CONSISTENT_WITH_DOCUMENTED_PROFILE`, `REQUIRES_CLARIFICATION`, `INCONSISTENT_WITH_DOCUMENTED_PROFILE`, or `INSUFFICIENT_INFORMATION`.
3. **Device & Account Access (`DEVICE_ACCOUNT_ACCESS`):** Displays `"Device and account-access evidence unavailable."` when bank security records are absent. Supports authorized bank-provided security/ATO records via Evidence Vault. Explicitly rejects passwords, OTPs, PINs, CVVs, or session secrets (`HTTP 400`).
4. **Transaction Purpose (`TRANSACTION_PURPOSE`):** Integrates directly with the existing Digital Evidence Vault (`/api/evidence/*`) for uploading/linking invoices, receipts, salary statements, or commercial records with SHA-256 hashes, download verification, access logs, and manual validation statuses (`UNVALIDATED`, `AUTHENTICITY_CONFIRMED`, `INCONSISTENT_WITH_LEDGER`, `REQUIRES_ISSUER_CONFIRMATION`). Explicitly notes that a SHA-256 hash verifies **file integrity only, not truthfulness**.
5. **Account Holder Involvement (`ACCOUNT_HOLDER_INVOLVEMENT`):** Structured documentation of customer explanations, unauthorized transaction reports, evidence of deception, account compromise reports, corroborating/contradictory records, and investigator findings.

---

## 3. State Transitions, Validation & Audit Trail

- **Duplicate Protection:** `POST /api/verify/reviews` rejects duplicate active reviews for the same `(account_id, detect_evaluation_id)` with `HTTP 409` unless `get_or_create=true` is explicitly passed.
- **Decision Gate (`POST /api/verify/reviews/{id}/decision`):**
  - Requires justification (≥ 15 characters).
  - Substantive assessments require supporting Evidence Vault or transaction references.
  - `SUSPECTED_KNOWING_MULE_ACTIVITY` and `SUSPECTED_UNWITTING_MULE_ACTIVITY` additionally require `ACCOUNT_HOLDER_INVOLVEMENT` to be reviewed and corroborating Digital Evidence Vault references.
  - `INSUFFICIENT_EVIDENCE` is allowed when reliable evidence is unavailable.
- **Completed Review Lock & Reopen:** Completed reviews reject direct `PATCH` edits (`HTTP 409`). Reopening via `POST /api/verify/reviews/{id}/reopen` requires a mandatory justification (≥ 10 characters) and records an auditable `REVIEW_REOPENED` transition.
- **RBAC & Case-Level Access:** `READ_ONLY_REVIEWER` cannot create, edit, upload evidence, complete, or reopen reviews (`HTTP 403`). Linked `InvestigationCase` access boundaries (`allowed_roles_json` and `X-Allowed-Cases`) are enforced on every read and write.
- **Hash-Chained Audit Log:** All review creations, assignments, evidence links, check updates, decisions, reopenings, and case links are written to `verification_decision_history` and SHA-256 hash-chained `audit_logs` (preserving `GET /api/audit/verify/{case_id}` integrity).
