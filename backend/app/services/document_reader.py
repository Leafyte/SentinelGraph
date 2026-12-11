"""
Phase 7: AI Document Reader for Uploaded Evidence (PDF, Images, Text, CSV, JSON, XLSX).

Extracts raw text (via pypdf / openpyxl / PIL+pytesseract when available, or safe built-in
extractors), then uses the provider-agnostic LLM service (with deterministic regex fallback)
to extract structured fields (`business_name`, `gst_number`, `dates`, `amounts`, `counterparties`).

CRITICAL PROVENANCE RULE:
  * Every extracted fact is strictly labelled `"from customer document"` — NEVER `"verified from ledger"`.
  * Raw document text is always wrapped with `wrap_untrusted_data()` against prompt injection.
"""
from __future__ import annotations

import io
import json
import os
import re
import zlib
from typing import Any, Dict, List, Optional, Tuple

from pydantic import BaseModel, Field

from app.services.llm import LLMService, llm_service as default_llm_service, wrap_untrusted_data

_GSTIN_RE = re.compile(r"\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b")
_DATE_RE = re.compile(r"\b(?:\d{4}-\d{2}-\d{2}|\d{2}[-/]\d{2}[-/]\d{4})\b")
_AMOUNT_RE = re.compile(r"(?:INR|Rs\.?|₹)\s*([\d,]+(?:\.\d{1,2})?)", re.IGNORECASE)
_BIZ_RE = re.compile(
    r"(?:Business Name|Vendor|Supplier|Merchant|Company|M/s\.?|Bill From)\s*[:\-]\s*([A-Za-z0-9 &.,'()-]{3,80})",
    re.IGNORECASE,
)


class ExtractedDocumentSchema(BaseModel):
    document_type: str = "CUSTOMER_DOCUMENT"
    business_name: Optional[str] = None
    gst_number: Optional[str] = None
    dates: List[str] = Field(default_factory=list)
    amounts: List[str] = Field(default_factory=list)
    counterparties: List[str] = Field(default_factory=list)
    summary: str = ""


def _extract_pdf_text(data: bytes) -> Tuple[str, str]:
    try:
        import pypdf  # type: ignore
        reader = pypdf.PdfReader(io.BytesIO(data))
        text = "\n".join((p.extract_text() or "") for p in reader.pages).strip()
        return text, "pypdf"
    except Exception:
        pass

    # Built-in fallback PDF literal string extractor (handles uncompressed & FlateDecode streams)
    chunks: List[str] = []
    for m in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", data, re.DOTALL):
        raw_stream = m.group(1)
        try:
            decoded = zlib.decompress(raw_stream)
        except Exception:
            decoded = raw_stream
        for lit in re.findall(rb"\(([^()]{2,200})\)", decoded):
            try:
                chunks.append(lit.decode("latin-1"))
            except Exception:
                pass
    if not chunks:
        # Also catch raw literal text outside streams in simple PDFs
        for lit in re.findall(rb"\(([^()]{3,200})\)", data):
            try:
                chunks.append(lit.decode("latin-1"))
            except Exception:
                pass
    text = " ".join(c.strip() for c in chunks if c.strip()).strip()
    return text, "builtin_pdf_parser"


def _extract_image_text(data: bytes) -> Tuple[str, str]:
    try:
        from PIL import Image
        import pytesseract  # type: ignore
        img = Image.open(io.BytesIO(data))
        text = pytesseract.image_to_string(img).strip()
        return text, "pytesseract_ocr"
    except Exception:
        return "", "ocr_unavailable"


def _extract_xlsx_text(data: bytes) -> Tuple[str, str]:
    try:
        from openpyxl import load_workbook
        wb = load_workbook(io.BytesIO(data), data_only=True, read_only=True)
        lines: List[str] = []
        for sheet in wb.sheetnames[:3]:
            ws = wb[sheet]
            for row in list(ws.iter_rows(values_only=True))[:100]:
                vals = [str(v).strip() for v in row if v is not None and str(v).strip()]
                if vals:
                    lines.append(" | ".join(vals))
        return "\n".join(lines), "openpyxl"
    except Exception:
        return "", "xlsx_error"


def extract_raw_text(data: bytes, filename: str) -> Tuple[str, str]:
    ext = os.path.splitext(filename or "")[1].lower()
    if ext in {".txt", ".md", ".csv", ".json"}:
        return data.decode("utf-8", errors="replace").strip(), "utf8_text"
    if ext == ".pdf":
        return _extract_pdf_text(data)
    if ext in {".png", ".jpg", ".jpeg"}:
        return _extract_image_text(data)
    if ext == ".xlsx":
        return _extract_xlsx_text(data)
    return data.decode("utf-8", errors="ignore").strip()[:4000], "raw_decode"


def _regex_extract_fields(text: str, filename: str) -> Dict[str, Any]:
    gst = _GSTIN_RE.search(text)
    biz = _BIZ_RE.search(text)
    dates = list(dict.fromkeys(_DATE_RE.findall(text)))[:10]
    amounts = list(dict.fromkeys(f"INR {m.strip()}" for m in _AMOUNT_RE.findall(text)))[:15]

    lower = f"{filename} {text}".lower()
    if "invoice" in lower or "gst" in lower:
        doc_type = "INVOICE"
    elif "salary" in lower or "payslip" in lower:
        doc_type = "SALARY_STATEMENT"
    elif "agreement" in lower or "contract" in lower:
        doc_type = "COMMERCIAL_AGREEMENT"
    elif "statement" in lower:
        doc_type = "BANK_STATEMENT"
    elif "receipt" in lower:
        doc_type = "PAYMENT_RECEIPT"
    else:
        doc_type = "CUSTOMER_DOCUMENT"

    snippet = re.sub(r"\s+", " ", text).strip()[:220]
    return {
        "document_type": doc_type,
        "business_name": biz.group(1).strip() if biz else None,
        "gst_number": gst.group(0) if gst else None,
        "dates": dates,
        "amounts": amounts,
        "counterparties": [biz.group(1).strip()] if biz else [],
        "summary": snippet or "No machine-readable text could be extracted from this file.",
    }


def read_and_extract_document(
    data: bytes,
    filename: str,
    *,
    llm: Optional[LLMService] = None,
) -> Dict[str, Any]:
    """Extract text + structured fields from an uploaded customer document.
    All extracted facts are explicitly labelled 'from customer document', never 'verified from ledger'.
    """
    raw_text, extractor_used = extract_raw_text(data, filename)
    clipped = raw_text[:6000]
    client = llm or default_llm_service

    if not clipped:
        return {
            "provenance_label": "from customer document",
            "verified_from_ledger": False,
            "extractor": extractor_used,
            "mode": "unavailable",
            "fields": {
                "document_type": "UNREADABLE_OR_IMAGE_ONLY",
                "business_name": None,
                "gst_number": None,
                "dates": [],
                "amounts": [],
                "counterparties": [],
                "summary": (
                    "OCR engine (pytesseract) is not installed in this environment; image text could not be extracted."
                    if extractor_used == "ocr_unavailable"
                    else "No readable text found in document."
                ),
            },
            "disclaimer": "Extracted from customer document — NOT verified from the bank ledger.",
        }

    def _fallback() -> Dict[str, Any]:
        return _regex_extract_fields(clipped, filename)

    sys_prompt = (
        "You extract structured metadata from a customer-submitted AML supporting document (invoice, GST bill, "
        "salary slip, bank statement, contract). Extract ONLY fields explicitly written in the document. "
        "Never guess or invent values; use null or [] when absent."
    )
    usr_prompt = (
        f"Filename: {filename}\n"
        f"{wrap_untrusted_data('UPLOADED_CUSTOMER_DOCUMENT', clipped)}\n"
        'Respond in JSON: {"document_type":"INVOICE|SALARY_STATEMENT|RECEIPT|AGREEMENT|STATEMENT|CUSTOMER_DOCUMENT",'
        '"business_name":null,"gst_number":null,"dates":[],"amounts":[],"counterparties":[],"summary":"..."}'
    )
    fields, rec = client.complete_structured(
        step="document_reader",
        system_prompt=sys_prompt,
        user_prompt=usr_prompt,
        response_model=ExtractedDocumentSchema,
        fallback_fn=_fallback,
    )
    return {
        "provenance_label": "from customer document",
        "verified_from_ledger": False,
        "extractor": extractor_used,
        "mode": rec["mode"],
        "extracted_text_chars": len(raw_text),
        "fields": fields,
        "disclaimer": "Extracted from customer document — NOT verified from the bank ledger.",
    }


def sidecar_path_for(storage_path: str) -> str:
    return f"{storage_path}.extracted.json"


def save_extraction_sidecar(storage_path: str, extraction: Dict[str, Any]) -> None:
    try:
        with open(sidecar_path_for(storage_path), "w", encoding="utf-8") as fh:
            json.dump(extraction, fh, indent=2, ensure_ascii=False)
    except Exception:
        pass


def load_extraction_sidecar(storage_path: str) -> Optional[Dict[str, Any]]:
    path = sidecar_path_for(storage_path)
    if not os.path.exists(path):
        return None
    try:
        with open(path, "r", encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return None
