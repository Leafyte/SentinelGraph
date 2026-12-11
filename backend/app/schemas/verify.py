"""Pydantic schemas for SentinelGraph VERIFY API."""
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


WORKFLOW_STATUSES = (
    "OPEN",
    "EVIDENCE_COLLECTION",
    "UNDER_REVIEW",
    "PENDING_INFORMATION",
    "REVIEW_COMPLETED",
)

VERIFY_ASSESSMENTS = (
    "LEGITIMATE_ACTIVITY_SUPPORTED",
    "SUSPECTED_KNOWING_MULE_ACTIVITY",
    "SUSPECTED_UNWITTING_MULE_ACTIVITY",
    "SUSPECTED_ACCOUNT_COMPROMISE",
    "INSUFFICIENT_EVIDENCE",
)

CHECK_TYPES = (
    "SOURCE_OF_FUNDS",
    "CUSTOMER_KYC_PROFILE",
    "DEVICE_ACCOUNT_ACCESS",
    "TRANSACTION_PURPOSE",
    "ACCOUNT_HOLDER_INVOLVEMENT",
)

CHECK_STATUSES = (
    "NOT_REVIEWED",
    "EVIDENCE_UNAVAILABLE",
    "EVIDENCE_SUPPORTS_EXPLANATION",
    "EVIDENCE_RAISES_CONCERNS",
    "CONFLICTING_EVIDENCE",
)

KYC_ASSESSMENTS = (
    "CONSISTENT_WITH_DOCUMENTED_PROFILE",
    "REQUIRES_CLARIFICATION",
    "INCONSISTENT_WITH_DOCUMENTED_PROFILE",
    "INSUFFICIENT_INFORMATION",
)


class CreateVerificationReviewRequest(BaseModel):
    account_id: str = Field(..., min_length=2, max_length=64)
    detect_evaluation_id: Optional[str] = Field(default=None, max_length=64)
    dataset_scope: str = Field(default="ACTIVE_LEDGER", max_length=128)
    case_id: Optional[str] = Field(default=None, max_length=64)
    assigned_investigator: Optional[str] = Field(default=None, max_length=128)
    initial_notes: Optional[str] = Field(default=None, max_length=4000)
    get_or_create: bool = Field(default=False, description="If true, return an existing open review for this evaluation instead of 409")


class EvidenceCheckUpdateInput(BaseModel):
    check_type: str = Field(..., description="One of the 5 VERIFY evidence check types")
    status: str = Field(..., description="One of the 5 evidence-review statuses")
    notes: Optional[str] = Field(default=None, max_length=4000)
    evidence_refs: Optional[List[str]] = None
    supporting_txn_ids: Optional[List[str]] = None
    structured_data: Optional[Dict[str, Any]] = None


class UpdateVerificationReviewRequest(BaseModel):
    workflow_status: Optional[str] = None
    assigned_investigator: Optional[str] = Field(default=None, max_length=128)
    case_id: Optional[str] = Field(default=None, max_length=64)
    reviewer_observations: Optional[str] = Field(default=None, max_length=8000)
    limitations: Optional[str] = Field(default=None, max_length=4000)
    supporting_txn_ids: Optional[List[str]] = None
    kyc_profile_assessment: Optional[str] = None
    device_access_summary: Optional[Dict[str, Any]] = None
    involvement_findings: Optional[Dict[str, Any]] = None
    evidence_checks: Optional[List[EvidenceCheckUpdateInput]] = None


class AssociateEvidenceRequest(BaseModel):
    evidence_id: str = Field(..., min_length=2, max_length=64)
    check_type: Optional[str] = Field(default="TRANSACTION_PURPOSE", max_length=48)
    manual_validation_status: str = Field(default="UNVALIDATED", max_length=48)
    notes: Optional[str] = Field(default=None, max_length=2000)
    linked_txn_id: Optional[str] = Field(default=None, max_length=64)


class RecordVerificationDecisionRequest(BaseModel):
    assessment: str = Field(..., description="Authorized investigative assessment")
    justification: str = Field(..., min_length=15, max_length=8000)
    supporting_evidence_ids: Optional[List[str]] = None
    supporting_txn_ids: Optional[List[str]] = None
    limitations: Optional[str] = Field(default=None, max_length=4000)


class ReopenVerificationReviewRequest(BaseModel):
    justification: str = Field(..., min_length=10, max_length=4000)
    target_status: str = Field(default="UNDER_REVIEW")


class LinkOrCreateCaseRequest(BaseModel):
    case_id: Optional[str] = Field(default=None, max_length=64)
    title: Optional[str] = Field(default=None, max_length=255)
    priority: str = Field(default="HIGH")
    notes: Optional[str] = Field(default=None, max_length=4000)
