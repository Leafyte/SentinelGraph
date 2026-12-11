"""Pydantic schemas for Customer / Mobile Complaint Intake API."""
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


COMPLAINT_CATEGORIES = (
    "UPI_FRAUD",
    "UNAUTHORIZED_DEBIT",
    "PHISHING_SCAM",
    "INVESTMENT_SCAM",
    "IMPERSONATION",
    "MERCHANT_DISPUTE",
    "OTHER",
)


class FileComplaintRequest(BaseModel):
    complainant_name: str = Field(..., min_length=2, max_length=128)
    complainant_account_id: Optional[str] = Field(default=None, max_length=64)
    contact_phone: Optional[str] = Field(default=None, max_length=32)
    category: str = Field(default="UPI_FRAUD", max_length=48)
    txn_id: Optional[str] = Field(default=None, max_length=64)
    payment_reference: Optional[str] = Field(default=None, max_length=128)
    amount_disputed: Optional[str] = Field(default=None, max_length=32)
    ncrp_reference: Optional[str] = Field(default=None, max_length=128)
    description: str = Field(..., min_length=10, max_length=2000)
    incident_timestamp: Optional[str] = Field(default=None, max_length=64)
    evidence_ids: List[str] = Field(default_factory=list)
    trigger_detect_reeval: bool = Field(default=True)


class ComplaintSummaryResponse(BaseModel):
    complaint_id: str
    status: str
    category: str
    complainant_name: str
    complainant_account_id: Optional[str] = None
    source_system: str
    ncrp_reference: Optional[str] = None
    txn_id: Optional[str] = None
    payment_reference: Optional[str] = None
    amount_disputed: Optional[str] = None
    counterparty_account_id: Optional[str] = None
    description: str
    reported_at: str
    created_at: str
    linked_to_ledger: bool
    evidence_count: int
    detect_priority: Optional[str] = None
    detect_score: Optional[int] = None
    alert_id: Optional[str] = None
    linked_case_id: Optional[str] = None
    receipt_hash: str
    tracking_steps: List[Dict[str, Any]] = Field(default_factory=list)
