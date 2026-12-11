# SentinelGraph AI — Database Schema (`DATABASE_SCHEMA.md`)

Schema is managed via **Alembic** (`backend/alembic/versions/`) and supports **SQLite** (local/dev) and **PostgreSQL 16** (Docker/production) identically.

---

## 1. Existing Tables (Revisions `0001` & `0002`, Preserved)

- `customers`: Subject KYC profiles (`customer_id`, `full_name`, `email`, `risk_tier`, `kyc_status`, `occupation`, `country`, `is_pep`, `is_sanctioned`, `kyc_notes`).
- `accounts`: Bank/UPI accounts (`account_id`, `customer_id`, `account_type`, `balance`, `currency`, `opened_at`, `status`, `fraud_role` [eval-only]).
- `transactions`: Core financial ledger (`txn_id`, `sender_account_id`, `receiver_account_id`, `amount`, `currency`, `txn_type`, `channel`, `timestamp`, `is_fraud_injected`, `fraud_pattern_type`).
- `alerts`: Monitoring alerts (`alert_id`, `entity_type`, `entity_id`, `alert_type`, `severity`, `raw_score`, `priority_rank`, `status`, `trigger_reason`, `features_json`, `split_type`).
- `investigation_cases`: Multi-agent & manual cases (`case_id`, `alert_id` [nullable for manual cases in `0003`], `planner_mode`, `status`, `final_risk_score`, `final_risk_band`, `final_decision`, `sar_report_text`, `sar_narrative_json`, `agent_trail_json`, plus workspace metadata added in `0003`).
- `evidence_items`, `hypotheses`, `audit_logs` (with `prev_hash` SHA-256 chain), `investigator_feedback`, `evaluation_metrics`.

---

## 2. Schema Additions in Revision `0003` (`financial_intelligence_platform`)

### 2.1 Extended Columns on `transactions`
| Column | Type | Purpose |
|---|---|---|
| `payment_reference` | `String(128)` (indexed) | UTR / UPI ref / NEFT ref / complaint linkage |
| `source_institution` | `String(128)` | Originating bank / PSP name (default `"Susheva Bank"`) |
| `txn_status` | `String(32)` | `COMPLETED`, `PENDING`, `REVERSED`, `FROZEN` |
| `source_dataset` | `String(128)` (indexed) | Ingestion batch ID or `"SYNTHETIC_SEED"` |
| `evidence_ref` | `String(128)` | Optional link to uploaded source file / evidence ID |

### 2.2 Extended Columns on `investigation_cases`
| Column | Type | Purpose |
|---|---|---|
| `title` | `String(255)` | Human-readable case title |
| `priority` | `String(32)` | `CRITICAL`, `HIGH`, `MEDIUM`, `LOW` |
| `assigned_to` | `String(128)` (indexed) | Assigned investigator ID/name |
| `complaint_ref` | `String(128)` (indexed) | Cybercrime / NCRP / internal complaint reference |
| `reported_loss_amount` | `String(32)` | Exact decimal string of reported fraud loss |
| `origin_txn_id` | `String(64)` | Originating fraud transaction reference |
| `fiu_workflow_status` | `String(32)` | `NOT_STARTED`, `DRAFT`, `INTERNAL_REVIEW`, `PO_APPROVED`, `EXPORTED_FOR_FILING` |
| `allowed_roles_json` | `JSON` | Optional case-level access restriction list |

### 2.3 New Tables

1. **`ingestion_batches`** (Module A)
   - `batch_id` (unique), `source_name`, `file_format` (`CSV`/`JSON`/`XLSX`/`API`), `institution_name`, `uploaded_by`, `total_rows`, `imported_rows`, `duplicate_rows`, `invalid_rows`, `validation_errors_json`, `column_mapping_json`, `status`, `created_at`.
2. **`digital_evidence`** (Module L)
   - `evidence_id` (unique), `case_id` (FK, nullable), `account_id`, `txn_id`, `filename`, `content_type`, `file_size_bytes`, `sha256_hash` (indexed), `storage_path`, `description`, `tags_json`, `uploaded_by`, `created_at`.
3. **`evidence_access_logs`** (Module L)
   - `id`, `evidence_id` (FK), `actor`, `action` (`UPLOAD`, `VIEW_METADATA`, `DOWNLOAD`, `NOTE_ADDED`), `notes`, `timestamp`.
4. **`case_tasks`** (Modules M & O)
   - `id`, `case_id` (FK), `title`, `description`, `assigned_to`, `priority`, `status` (`OPEN`, `IN_PROGRESS`, `COMPLETED`, `BLOCKED`), `due_date`, `created_by`, `created_at`, `updated_at`.
5. **`case_comments`** (Modules M & O)
   - `id`, `case_id` (FK), `author`, `author_role`, `comment_type` (`NOTE`, `OBSERVATION`, `REVIEW`, `NOTIFICATION`), `body`, `linked_txn_id`, `linked_account_id`, `created_at`.
6. **`fund_recovery_records`** (Module N)
   - `id`, `recovery_id` (unique), `case_id` (FK), `txn_id`, `account_id`, `institution_name`, `reported_amount`, `identified_amount`, `traced_amount`, `notified_amount`, `bank_action_amount`, `frozen_amount`, `recovered_amount`, `untraced_amount` (all exact decimal strings `String(32)`), `status`, `bank_reference`, `notes`, `updated_by`, `created_at`, `updated_at`.
7. **`fund_recovery_events`** (Module N)
   - `id`, `recovery_id` (FK), `previous_status`, `new_status`, `amount_delta`, `actor`, `notes`, `timestamp`.
8. **`assistant_messages`** (Module J)
   - `id`, `case_id` (indexed), `session_id`, `actor`, `role` (`user`/`assistant`), `content`, `tools_used_json`, `citations_json`, `created_at`.

---

## 3. Schema Additions in Revision `0004` (`0004_detect_and_verify`)

Strictly additive tables preserving all existing records across SQLite and PostgreSQL:

1. **`complaints`**: Authoritative complaint records (`complaint_id` unique, `source_system`, `external_reference`, `complainant_account_id`, `reported_at`, `description`, `dataset_scope`, `provenance_status`, `is_synthetic`, `created_by`, `created_at`).
2. **`complaint_transaction_links`**: Explicit authoritative links between complaints and reported transactions (`link_id` unique, `complaint_id` FK, `txn_id` FK, `link_type`, `provenance_source`, `is_authoritative`, `dataset_scope`, `is_synthetic`, unique `(complaint_id, txn_id)`).
3. **`dataset_coverages`**: Complete-day `Asia/Kolkata` (IST) coverage attestations (`coverage_id` unique, `dataset_scope`, `account_scope_key` [`*` or `account_id`], `covered_date_ist`, `is_complete_day`, `coverage_source`, `is_synthetic`, unique `(dataset_scope, account_scope_key, covered_date_ist)`).
4. **`suspect_registry_entries`**: Supplementary suspect-registry context (`entry_id` unique, `account_id` FK, `registry_source`, `flag_label`, `notes`, `dataset_scope`, `is_synthetic` — contributes 0 points in DETECT).
5. **`detect_evaluations`**: Immutable reproducible DETECT snapshots (`evaluation_id` unique, `run_id`, `account_id` FK, `dataset_scope`, `rule_config_version`, `evaluated_at`, `total_score`, `priority_band`, per-rule status & points columns, `data_sufficiency`, `rule_results_json`, `supporting_txn_ids_json`, `supporting_complaint_ids_json`, `registry_context_json`, `volume_context_json`, `input_fingerprint`, `is_synthetic`).
6. **`verification_reviews`**: VERIFY review records (`verification_id` unique, `account_id` FK, `detect_evaluation_id` FK, `case_id` nullable FK, `dataset_scope`, immutable `original_detect_score` & `original_detect_priority`, `workflow_status`, `assessment`, `assessment_justification`, `assigned_investigator`, `reviewer_observations`, `limitations`, `linked_evidence_ids_json`, `supporting_txn_ids_json`, `kyc_profile_assessment`, `device_access_summary_json`, `involvement_findings_json`, `completed_by`, `completed_at`, `is_synthetic`).
7. **`verification_evidence_checks`**: Five structured evidence checks per review (`verification_id` FK, `check_type`, `status`, `notes`, `evidence_refs_json`, `supporting_txn_ids_json`, `structured_data_json`, unique `(verification_id, check_type)`).
8. **`verification_decision_history`**: Append-only state transition, evidence linkage, assessment, and reopening history (`verification_id` FK, `action_type`, `previous_status`, `new_status`, `previous_assessment`, `new_assessment`, `justification`, `details_json`, `actor`, `actor_role`, `timestamp`).
