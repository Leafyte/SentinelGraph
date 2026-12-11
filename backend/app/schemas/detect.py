"""Pydantic schemas for SentinelGraph DETECT API."""
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class RunDetectEvaluationRequest(BaseModel):
    dataset_scope: str = Field(default="ACTIVE_LEDGER", description="Dataset scope to evaluate (e.g., ACTIVE_LEDGER, SYNTHETIC_SEED, DETECT_VALIDATION_V1)")
    account_ids: Optional[List[str]] = Field(default=None, description="Optional explicit subset of accounts to evaluate")
    force_recompute: bool = Field(default=True, description="Persist a fresh reproducible evaluation run")


class CreateComplaintLinkRequest(BaseModel):
    complaint_id: str = Field(..., min_length=2, max_length=64)
    txn_id: str = Field(..., min_length=2, max_length=64)
    source_system: str = Field(default="NCRP_INTAKE", max_length=128)
    external_reference: Optional[str] = Field(default=None, max_length=128)
    complainant_account_id: Optional[str] = Field(default=None, max_length=64)
    description: Optional[str] = Field(default=None, max_length=2000)
    provenance_source: str = Field(default="AUTHORITATIVE_COMPLAINT_REGISTRY", max_length=128)
    dataset_scope: Optional[str] = Field(default=None, max_length=128)


class RegisterCoverageRequest(BaseModel):
    dataset_scope: str = Field(..., min_length=2, max_length=128)
    covered_dates_ist: List[str] = Field(..., min_length=1, description="Complete IST dates (YYYY-MM-DD)")
    account_id: Optional[str] = Field(default=None, description="Optional account-specific coverage; omit for dataset-wide")
    coverage_source: str = Field(default="LEDGER_INGESTION_ATTESTATION", max_length=128)
    notes: Optional[str] = Field(default=None, max_length=1000)


class DetectRuleResultResponse(BaseModel):
    rule_code: str
    rule_name: str
    weight: int
    status: str  # MATCHED | NOT_MATCHED | INSUFFICIENT_EVIDENCE | INSUFFICIENT_HISTORY
    points: int
    explanation: str
    details: Dict[str, Any] = Field(default_factory=dict)


class DetectAccountSummaryResponse(BaseModel):
    evaluation_id: str
    run_id: str
    account_id: str
    customer_id: Optional[str] = None
    holder_name: Optional[str] = None
    account_type: Optional[str] = None
    dataset_scope: str
    rule_config_version: str
    evaluated_at: str
    total_score: int
    priority_band: str
    complaint_convergence_status: str
    complaint_convergence_points: int
    rapid_outflow_status: str
    rapid_outflow_points: int
    frequency_spike_status: str
    frequency_spike_points: int
    multi_sender_outflow_status: str
    multi_sender_outflow_points: int
    data_sufficiency: str
    verification_status: Optional[str] = None
    verification_id: Optional[str] = None
    verification_assessment: Optional[str] = None
    is_synthetic: bool = False
    score_source: str = "DETECT Investigation Priority Score"


class DetectAccountDetailResponse(DetectAccountSummaryResponse):
    rule_results: Dict[str, Any]
    supporting_txn_ids: List[str]
    supporting_complaint_ids: List[str]
    registry_context: Dict[str, Any]
    volume_context: Dict[str, Any]
    input_fingerprint: Optional[str] = None
    disclaimer: str
