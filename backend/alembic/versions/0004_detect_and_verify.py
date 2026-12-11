"""SentinelGraph DETECT and VERIFY additive tables

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-11 16:15:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0004"
down_revision: Union[str, Sequence[str], None] = "0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create additive tables for SentinelGraph DETECT and VERIFY without modifying existing records."""
    op.create_table(
        "complaints",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("complaint_id", sa.String(length=64), nullable=False),
        sa.Column("source_system", sa.String(length=128), nullable=False),
        sa.Column("external_reference", sa.String(length=128), nullable=True),
        sa.Column("complainant_account_id", sa.String(length=64), nullable=True),
        sa.Column("reported_at", sa.DateTime(), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("dataset_scope", sa.String(length=128), nullable=False),
        sa.Column("provenance_status", sa.String(length=32), nullable=False),
        sa.Column("is_synthetic", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_by", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index(op.f("ix_complaints_complaint_id"), "complaints", ["complaint_id"], unique=True)
    op.create_index(op.f("ix_complaints_external_reference"), "complaints", ["external_reference"], unique=False)
    op.create_index(op.f("ix_complaints_complainant_account_id"), "complaints", ["complainant_account_id"], unique=False)
    op.create_index(op.f("ix_complaints_dataset_scope"), "complaints", ["dataset_scope"], unique=False)
    op.create_index(op.f("ix_complaints_provenance_status"), "complaints", ["provenance_status"], unique=False)
    op.create_index(op.f("ix_complaints_is_synthetic"), "complaints", ["is_synthetic"], unique=False)

    op.create_table(
        "complaint_transaction_links",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("link_id", sa.String(length=64), nullable=False),
        sa.Column("complaint_id", sa.String(length=64), sa.ForeignKey("complaints.complaint_id"), nullable=False),
        sa.Column("txn_id", sa.String(length=64), sa.ForeignKey("transactions.txn_id"), nullable=False),
        sa.Column("link_type", sa.String(length=32), nullable=False),
        sa.Column("provenance_source", sa.String(length=128), nullable=False),
        sa.Column("is_authoritative", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("dataset_scope", sa.String(length=128), nullable=False),
        sa.Column("is_synthetic", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("linked_by", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("complaint_id", "txn_id", name="uq_complaint_txn_link"),
    )
    op.create_index(op.f("ix_complaint_transaction_links_link_id"), "complaint_transaction_links", ["link_id"], unique=True)
    op.create_index(op.f("ix_complaint_transaction_links_complaint_id"), "complaint_transaction_links", ["complaint_id"], unique=False)
    op.create_index(op.f("ix_complaint_transaction_links_txn_id"), "complaint_transaction_links", ["txn_id"], unique=False)
    op.create_index(op.f("ix_complaint_transaction_links_is_authoritative"), "complaint_transaction_links", ["is_authoritative"], unique=False)
    op.create_index(op.f("ix_complaint_transaction_links_dataset_scope"), "complaint_transaction_links", ["dataset_scope"], unique=False)
    op.create_index(op.f("ix_complaint_transaction_links_is_synthetic"), "complaint_transaction_links", ["is_synthetic"], unique=False)

    op.create_table(
        "dataset_coverages",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("coverage_id", sa.String(length=64), nullable=False),
        sa.Column("dataset_scope", sa.String(length=128), nullable=False),
        sa.Column("account_scope_key", sa.String(length=64), nullable=False),
        sa.Column("covered_date_ist", sa.String(length=10), nullable=False),
        sa.Column("is_complete_day", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("coverage_source", sa.String(length=128), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("is_synthetic", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("dataset_scope", "account_scope_key", "covered_date_ist", name="uq_dataset_coverage_day"),
    )
    op.create_index(op.f("ix_dataset_coverages_coverage_id"), "dataset_coverages", ["coverage_id"], unique=True)
    op.create_index(op.f("ix_dataset_coverages_dataset_scope"), "dataset_coverages", ["dataset_scope"], unique=False)
    op.create_index(op.f("ix_dataset_coverages_account_scope_key"), "dataset_coverages", ["account_scope_key"], unique=False)
    op.create_index(op.f("ix_dataset_coverages_covered_date_ist"), "dataset_coverages", ["covered_date_ist"], unique=False)
    op.create_index(op.f("ix_dataset_coverages_is_synthetic"), "dataset_coverages", ["is_synthetic"], unique=False)

    op.create_table(
        "suspect_registry_entries",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("entry_id", sa.String(length=64), nullable=False),
        sa.Column("account_id", sa.String(length=64), sa.ForeignKey("accounts.account_id"), nullable=False),
        sa.Column("registry_source", sa.String(length=128), nullable=False),
        sa.Column("flag_label", sa.String(length=128), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("dataset_scope", sa.String(length=128), nullable=False),
        sa.Column("is_synthetic", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index(op.f("ix_suspect_registry_entries_entry_id"), "suspect_registry_entries", ["entry_id"], unique=True)
    op.create_index(op.f("ix_suspect_registry_entries_account_id"), "suspect_registry_entries", ["account_id"], unique=False)
    op.create_index(op.f("ix_suspect_registry_entries_dataset_scope"), "suspect_registry_entries", ["dataset_scope"], unique=False)
    op.create_index(op.f("ix_suspect_registry_entries_is_synthetic"), "suspect_registry_entries", ["is_synthetic"], unique=False)

    op.create_table(
        "detect_evaluations",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("evaluation_id", sa.String(length=64), nullable=False),
        sa.Column("run_id", sa.String(length=64), nullable=False),
        sa.Column("account_id", sa.String(length=64), sa.ForeignKey("accounts.account_id"), nullable=False),
        sa.Column("dataset_scope", sa.String(length=128), nullable=False),
        sa.Column("rule_config_version", sa.String(length=32), nullable=False),
        sa.Column("evaluated_at", sa.DateTime(), nullable=False),
        sa.Column("evaluated_by", sa.String(length=128), nullable=False),
        sa.Column("total_score", sa.Integer(), nullable=False),
        sa.Column("priority_band", sa.String(length=16), nullable=False),
        sa.Column("complaint_convergence_status", sa.String(length=32), nullable=False),
        sa.Column("complaint_convergence_points", sa.Integer(), nullable=False),
        sa.Column("rapid_outflow_status", sa.String(length=32), nullable=False),
        sa.Column("rapid_outflow_points", sa.Integer(), nullable=False),
        sa.Column("frequency_spike_status", sa.String(length=32), nullable=False),
        sa.Column("frequency_spike_points", sa.Integer(), nullable=False),
        sa.Column("multi_sender_outflow_status", sa.String(length=32), nullable=False),
        sa.Column("multi_sender_outflow_points", sa.Integer(), nullable=False),
        sa.Column("data_sufficiency", sa.String(length=32), nullable=False),
        sa.Column("rule_results_json", sa.JSON(), nullable=False),
        sa.Column("supporting_txn_ids_json", sa.JSON(), nullable=False),
        sa.Column("supporting_complaint_ids_json", sa.JSON(), nullable=False),
        sa.Column("registry_context_json", sa.JSON(), nullable=True),
        sa.Column("volume_context_json", sa.JSON(), nullable=True),
        sa.Column("input_fingerprint", sa.String(length=64), nullable=True),
        sa.Column("is_synthetic", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_index(op.f("ix_detect_evaluations_evaluation_id"), "detect_evaluations", ["evaluation_id"], unique=True)
    op.create_index(op.f("ix_detect_evaluations_run_id"), "detect_evaluations", ["run_id"], unique=False)
    op.create_index(op.f("ix_detect_evaluations_account_id"), "detect_evaluations", ["account_id"], unique=False)
    op.create_index(op.f("ix_detect_evaluations_dataset_scope"), "detect_evaluations", ["dataset_scope"], unique=False)
    op.create_index(op.f("ix_detect_evaluations_evaluated_at"), "detect_evaluations", ["evaluated_at"], unique=False)
    op.create_index(op.f("ix_detect_evaluations_priority_band"), "detect_evaluations", ["priority_band"], unique=False)
    op.create_index(op.f("ix_detect_evaluations_data_sufficiency"), "detect_evaluations", ["data_sufficiency"], unique=False)
    op.create_index(op.f("ix_detect_evaluations_is_synthetic"), "detect_evaluations", ["is_synthetic"], unique=False)
    op.create_index("ix_detect_eval_scope_account", "detect_evaluations", ["dataset_scope", "account_id", "evaluated_at"], unique=False)

    op.create_table(
        "verification_reviews",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("verification_id", sa.String(length=64), nullable=False),
        sa.Column("account_id", sa.String(length=64), sa.ForeignKey("accounts.account_id"), nullable=False),
        sa.Column("detect_evaluation_id", sa.String(length=64), sa.ForeignKey("detect_evaluations.evaluation_id"), nullable=False),
        sa.Column("case_id", sa.String(length=64), sa.ForeignKey("investigation_cases.case_id"), nullable=True),
        sa.Column("dataset_scope", sa.String(length=128), nullable=False),
        sa.Column("original_detect_score", sa.Integer(), nullable=False),
        sa.Column("original_detect_priority", sa.String(length=16), nullable=False),
        sa.Column("workflow_status", sa.String(length=32), nullable=False),
        sa.Column("assessment", sa.String(length=48), nullable=True),
        sa.Column("assessment_justification", sa.Text(), nullable=True),
        sa.Column("assigned_investigator", sa.String(length=128), nullable=True),
        sa.Column("reviewer_observations", sa.Text(), nullable=True),
        sa.Column("limitations", sa.Text(), nullable=True),
        sa.Column("linked_evidence_ids_json", sa.JSON(), nullable=True),
        sa.Column("supporting_txn_ids_json", sa.JSON(), nullable=True),
        sa.Column("kyc_profile_assessment", sa.String(length=48), nullable=True),
        sa.Column("device_access_summary_json", sa.JSON(), nullable=True),
        sa.Column("involvement_findings_json", sa.JSON(), nullable=True),
        sa.Column("created_by", sa.String(length=128), nullable=False),
        sa.Column("completed_by", sa.String(length=128), nullable=True),
        sa.Column("completed_at", sa.DateTime(), nullable=True),
        sa.Column("is_synthetic", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )
    op.create_index(op.f("ix_verification_reviews_verification_id"), "verification_reviews", ["verification_id"], unique=True)
    op.create_index(op.f("ix_verification_reviews_account_id"), "verification_reviews", ["account_id"], unique=False)
    op.create_index(op.f("ix_verification_reviews_detect_evaluation_id"), "verification_reviews", ["detect_evaluation_id"], unique=False)
    op.create_index(op.f("ix_verification_reviews_case_id"), "verification_reviews", ["case_id"], unique=False)
    op.create_index(op.f("ix_verification_reviews_dataset_scope"), "verification_reviews", ["dataset_scope"], unique=False)
    op.create_index(op.f("ix_verification_reviews_workflow_status"), "verification_reviews", ["workflow_status"], unique=False)
    op.create_index(op.f("ix_verification_reviews_assessment"), "verification_reviews", ["assessment"], unique=False)
    op.create_index(op.f("ix_verification_reviews_assigned_investigator"), "verification_reviews", ["assigned_investigator"], unique=False)
    op.create_index(op.f("ix_verification_reviews_is_synthetic"), "verification_reviews", ["is_synthetic"], unique=False)

    op.create_table(
        "verification_evidence_checks",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("verification_id", sa.String(length=64), sa.ForeignKey("verification_reviews.verification_id"), nullable=False),
        sa.Column("check_type", sa.String(length=48), nullable=False),
        sa.Column("status", sa.String(length=48), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("evidence_refs_json", sa.JSON(), nullable=True),
        sa.Column("supporting_txn_ids_json", sa.JSON(), nullable=True),
        sa.Column("structured_data_json", sa.JSON(), nullable=True),
        sa.Column("updated_by", sa.String(length=128), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("verification_id", "check_type", name="uq_verification_check_type"),
    )
    op.create_index(op.f("ix_verification_evidence_checks_verification_id"), "verification_evidence_checks", ["verification_id"], unique=False)

    op.create_table(
        "verification_decision_history",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("verification_id", sa.String(length=64), sa.ForeignKey("verification_reviews.verification_id"), nullable=False),
        sa.Column("action_type", sa.String(length=48), nullable=False),
        sa.Column("previous_status", sa.String(length=32), nullable=True),
        sa.Column("new_status", sa.String(length=32), nullable=True),
        sa.Column("previous_assessment", sa.String(length=48), nullable=True),
        sa.Column("new_assessment", sa.String(length=48), nullable=True),
        sa.Column("justification", sa.Text(), nullable=True),
        sa.Column("details_json", sa.JSON(), nullable=True),
        sa.Column("actor", sa.String(length=128), nullable=False),
        sa.Column("actor_role", sa.String(length=64), nullable=False),
        sa.Column("timestamp", sa.DateTime(), nullable=False),
    )
    op.create_index(op.f("ix_verification_decision_history_verification_id"), "verification_decision_history", ["verification_id"], unique=False)
    op.create_index(op.f("ix_verification_decision_history_timestamp"), "verification_decision_history", ["timestamp"], unique=False)


def downgrade() -> None:
    op.drop_table("verification_decision_history")
    op.drop_table("verification_evidence_checks")
    op.drop_table("verification_reviews")
    op.drop_table("detect_evaluations")
    op.drop_table("suspect_registry_entries")
    op.drop_table("dataset_coverages")
    op.drop_table("complaint_transaction_links")
    op.drop_table("complaints")
