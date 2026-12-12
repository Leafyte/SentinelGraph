"""
Modules K & P:
  - Reproducible 15-Section Investigation Report Generator (PDF, CSV, Excel .xlsx, JSON)
  - Executive Unit21 Woblo PDF Dossier Renderer (DM Sans + Space Mono + Vector Charts/Tables)
  - AML & FIU-Related Internal Workflow Support (clearly NOT an official FIU-IND submission tool)
"""
from __future__ import annotations

import csv
import datetime
import io
import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from fpdf import FPDF
from fpdf.enums import XPos, YPos
from openpyxl import Workbook
from sqlalchemy.orm import Session

from app.agents.auditing import verify_chain
from app.db.models import AuditLog, CaseComment, CaseTask, FundRecoveryRecord, InvestigationCase
from app.security import UserContext, assert_case_access
from app.services.cross_case import analyze_cross_case_intelligence
from app.services.fund_flow import reconstruct_fund_flow
from app.services.money import ZERO, fmt_money, to_decimal
from app.services.network_discovery import detect_circular_flows
from app.services.risk_engine import score_account_risk


FIU_WORKFLOW_STATES = {"NOT_STARTED", "DRAFT", "INTERNAL_REVIEW", "PO_APPROVED", "EXPORTED_FOR_FILING"}

# Bundled OFL Google Fonts (DM Sans + Space Mono)
_FONTS_DIR = Path(__file__).resolve().parent.parent / "assets" / "fonts"
_FONT_FILES = {
    ("DMSans", ""): _FONTS_DIR / "DMSans_400Regular.ttf",
    ("DMSans", "B"): _FONTS_DIR / "DMSans_700Bold.ttf",
    ("SpaceMono", ""): _FONTS_DIR / "SpaceMono_400Regular.ttf",
    ("SpaceMono", "B"): _FONTS_DIR / "SpaceMono_700Bold.ttf",
}

# Unit21 Woblo Color Palette (RGB)
_C_INK = (7, 7, 7)
_C_DARK = (24, 24, 27)
_C_NAVY = (16, 46, 68)
_C_CORAL = (231, 74, 68)
_C_CORAL_DARK = (186, 44, 42)
_C_CORAL_BG = (255, 236, 232)
_C_CORAL_BORDER = (255, 204, 196)
_C_CYAN = (0, 155, 190)
_C_CYAN_BG = (240, 251, 254)
_C_CYAN_DARK = (0, 88, 112)
_C_EMERALD = (21, 190, 116)
_C_EMERALD_BG = (232, 250, 241)
_C_EMERALD_DARK = (13, 122, 74)
_C_AMBER = (245, 158, 11)
_C_CREAM = (255, 244, 206)
_C_AMBER_DARK = (133, 77, 14)
_C_CANVAS = (245, 245, 245)
_C_BORDER = (222, 222, 222)
_C_TEXT_SEC = (72, 72, 76)
_C_TEXT_MUTED = (112, 112, 118)
_C_WHITE = (255, 255, 255)


def _safe_latin1(text: Any) -> str:
    """Sanitize text for core Helvetica PDF font (replace ₹ with INR for crisp rendering)."""
    s = (
        str(text or "")
        .replace("\u2011", "-")
        .replace("\u2010", "-")
        .replace("\u00a0", " ")
        .replace("₹", "INR ")
        .replace("→", "->")
        .replace("—", "-")
        .replace("–", "-")
        .replace("·", "|")
        .replace("•", "-")
        .replace("✓", "[OK]")
        .replace("✕", "[X]")
        .replace("\u2018", "'")
        .replace("\u2019", "'")
        .replace("\u201c", '"')
        .replace("\u201d", '"')
    )
    return s.encode("latin-1", errors="replace").decode("latin-1")


def _clean_unicode(text: Any) -> str:
    """Normalize rare typographic glyphs that can be missing from subset TTF fonts."""
    return (
        str(text or "")
        .replace("\u2011", "-")
        .replace("\u2010", "-")
        .replace("\u00a0", " ")
        .replace("\u200b", "")
        .replace("→", "->")
        .replace("✓", "OK")
        .replace("✕", "X")
        .replace("\u2018", "'")
        .replace("\u2019", "'")
        .replace("\u201c", '"')
        .replace("\u201d", '"')
    )


def _fmt_inr(amount: Any, unicode_fonts: bool = True) -> str:
    """Format monetary value with Indian Rupee sign (or INR prefix in fallback mode)."""
    try:
        val = float(str(amount).replace(",", ""))
        formatted = f"{val:,.2f}"
    except Exception:
        formatted = str(amount or "0.00")
    return f"₹{formatted}" if unicode_fonts else f"INR {formatted}"


def build_case_dossier(db: Session, case_id: str, user: UserContext) -> Dict[str, Any]:
    """Assemble a complete, reproducible 15-section forensic investigation report."""
    case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
    if not case_obj:
        raise ValueError(f"Investigation case '{case_id}' not found.")
    assert_case_access(user, case_id, case_obj.allowed_roles_json)

    nar = case_obj.sar_narrative_json or {}
    reas = case_obj.reasoning_json or {}
    fd = nar.get("filing_decision") or {}
    ver = nar.get("verification") or {}

    subject_accounts = list(nar.get("subject_accounts") or [])
    if not subject_accounts and case_obj.alert and case_obj.alert.entity_id:
        subject_accounts = [case_obj.alert.entity_id]
    primary_account = subject_accounts[0] if subject_accounts else None

    # Reconstruct fund flow where available
    fund_flow = None
    if case_obj.origin_txn_id or primary_account:
        try:
            fund_flow = reconstruct_fund_flow(
                db, origin_txn_id=case_obj.origin_txn_id, account_id=primary_account, max_hops=4
            )
        except ValueError:
            fund_flow = None

    # Dynamic account risk
    account_risk = None
    if primary_account:
        try:
            account_risk = score_account_risk(db, primary_account)
        except ValueError:
            account_risk = None

    # Circular flow check
    cycles = (
        detect_circular_flows(db, account_id=primary_account, max_hops=4, window_hours=72, limit=5)
        if primary_account
        else {"total_cycles_detected": 0, "cycles": []}
    )

    # Cross-case links scoped to authorized user
    cross_case = analyze_cross_case_intelligence(db, user=user, account_query=primary_account, min_shared_cases=1)

    # Recovery records (strictly separate statuses)
    rec_rows = db.query(FundRecoveryRecord).filter(FundRecoveryRecord.case_id == case_id).all()
    rec_totals = {
        "reported_amount": fmt_money(sum((to_decimal(r.reported_amount) for r in rec_rows), ZERO)),
        "identified_amount": fmt_money(sum((to_decimal(r.identified_amount) for r in rec_rows), ZERO)),
        "traced_amount": fmt_money(sum((to_decimal(r.traced_amount) for r in rec_rows), ZERO)),
        "notified_amount": fmt_money(sum((to_decimal(r.notified_amount) for r in rec_rows), ZERO)),
        "bank_action_amount": fmt_money(sum((to_decimal(r.bank_action_amount) for r in rec_rows), ZERO)),
        "frozen_amount": fmt_money(sum((to_decimal(r.frozen_amount) for r in rec_rows), ZERO)),
        "recovered_amount": fmt_money(sum((to_decimal(r.recovered_amount) for r in rec_rows), ZERO)),
        "untraced_amount": fmt_money(sum((to_decimal(r.untraced_amount) for r in rec_rows), ZERO)),
    }

    comments = db.query(CaseComment).filter(CaseComment.case_id == case_id).order_by(CaseComment.created_at.asc()).all()
    tasks = db.query(CaseTask).filter(CaseTask.case_id == case_id).order_by(CaseTask.created_at.asc()).all()
    audit_logs = db.query(AuditLog).filter(AuditLog.case_id == case_id).order_by(AuditLog.id.asc()).all()
    chain_info = verify_chain(audit_logs) if audit_logs else {"valid": True, "entries": 0, "head_hash": None}

    reported_loss = case_obj.reported_loss_amount or (
        fund_flow["summary"]["original_amount"] if fund_flow else rec_totals["reported_amount"]
    )
    traceable_amount = fund_flow["summary"]["traced_downstream_amount"] if fund_flow else rec_totals["traced_amount"]
    untraced_amount = fund_flow["summary"]["untraced_or_retained_amount"] if fund_flow else rec_totals["untraced_amount"]

    supporting_txns: List[str] = []
    if fund_flow:
        supporting_txns.extend(e["txn_id"] for e in fund_flow["chronological_flow"])
    for c in nar.get("claims") or []:
        supporting_txns.extend(e for e in (c.get("evidence_ids") or []) if str(e).startswith(("TXN_", "ING_", "API_", "IBM_")))
    supporting_txns = list(dict.fromkeys(supporting_txns))

    feedback_rows = [
        {
            "investigator": f.investigator_name,
            "decision": f.feedback_type,
            "notes": f.notes or "",
            "timestamp": f.timestamp.isoformat() if f.timestamp else None,
        }
        for f in (case_obj.feedback or [])
    ]

    limitations = [
        "Machine-generated indicators, fund-flow attributions, and risk scores are analytical leads requiring human investigator verification.",
        "Where intermediary accounts contain commingled credits or multiple outgoing transfers, attribution is conservation-bounded and not legal proof of fund ownership.",
        "Traced amounts represent observed ledger transfers and must never be treated as frozen or recovered funds.",
        "SentinelGraph AI is internal workflow-support software for Susheva Bank compliance review — it is NOT an official FIU-IND direct submission portal.",
    ]

    return {
        "generated_at": datetime.datetime.utcnow().isoformat() + "Z",
        "generated_by": user.user_id,
        "institution": "Susheva Bank",
        "audit_chain_verification": chain_info,
        "fiu_workflow_status": case_obj.fiu_workflow_status or "DRAFT",
        "disclaimer": (
            "ANALYTICAL LEAD — REQUIRES HUMAN VERIFICATION. Internal compliance review dossier; "
            "not an official FIU-IND submission or legal determination."
        ),
        "ai_intelligence": {
            "subject_name": case_obj.subject_name or case_obj.title or case_obj.case_id,
            "subject_id": nar.get("subject_id"),
            "subject_accounts": subject_accounts,
            "alert_type": nar.get("alert_type") or (case_obj.alert.alert_type if case_obj.alert else None),
            "window_label": nar.get("window_label"),
            "ai_mode": case_obj.ai_mode,
            "ai_confidence": case_obj.ai_confidence,
            "file_by_date": case_obj.file_by_date,
            "grounds_summary": fd.get("grounds_summary") or reas.get("synthesis_summary") or case_obj.decision_rationale,
            "recommended_action": fd.get("recommended_action") or nar.get("recommended_action"),
            "downgraded_by_corroboration_rule": bool(fd.get("downgraded_by_corroboration_rule")),
            "downgrade_reason": fd.get("downgrade_reason"),
            "shap_top_reasons": list(nar.get("shap_top_reasons") or [])[:6],
            "verification": ver,
            "claims": list(nar.get("claims") or []),
            "uncertainty_notes": list(nar.get("uncertainty_notes") or reas.get("uncertainty_notes") or []),
            "missing_evidence_reasons": list(reas.get("missing_evidence_reasons") or []),
            "analyst_feedback": feedback_rows,
        },
        "sections": {
            "1_case_overview": {
                "case_id": case_obj.case_id,
                "title": case_obj.title or case_obj.subject_name or case_obj.case_id,
                "alert_id": case_obj.alert_id,
                "complaint_ref": case_obj.complaint_ref,
                "status": case_obj.status,
                "priority": case_obj.priority or case_obj.final_risk_band,
                "assigned_to": case_obj.assigned_to or "Unassigned",
                "filing_decision": case_obj.filing_decision or "PENDING",
                "filing_tier": case_obj.filing_tier,
                "created_at": case_obj.created_at.isoformat() if case_obj.created_at else None,
            },
            "2_reported_fraud_amount": {
                "currency": "INR",
                "amount": reported_loss,
            },
            "3_originating_transaction": fund_flow["origin_transaction"] if fund_flow else None,
            "4_reconstruction_methodology": (
                fund_flow["methodology_disclaimer"]
                if fund_flow
                else "No multi-hop flow reconstruction available for this case."
            ),
            "5_intermediary_accounts": fund_flow["intermediary_accounts"] if fund_flow else [],
            "6_transaction_flow": fund_flow["chronological_flow"][:50] if fund_flow else [],
            "7_suspicious_patterns": {
                "grounds_of_suspicion": nar.get("grounds_of_suspicion") or [],
                "circular_flows_detected": cycles["total_cycles_detected"],
                "circular_flows": cycles["cycles"],
            },
            "8_risk_assessment": {
                "case_risk_score": case_obj.final_risk_score,
                "case_risk_band": case_obj.final_risk_band,
                "dynamic_account_risk": account_risk,
            },
            "9_cross_case_relationships": {
                "authorized_cases_scanned": cross_case["authorized_cases_scanned"],
                "restricted_cases_excluded": cross_case["restricted_cases_excluded"],
                "recurring_accounts": cross_case["recurring_accounts"][:10],
            },
            "10_traceable_amount": {"currency": "INR", "amount": traceable_amount},
            "11_untraced_amount": {"currency": "INR", "amount": untraced_amount},
            "12_recovery_status": {
                "totals": rec_totals,
                "records_count": len(rec_rows),
            },
            "13_supporting_transaction_references": supporting_txns,
            "14_limitations_and_uncertainty": limitations,
            "15_investigator_observations": [
                {
                    "author": c.author,
                    "role": c.author_role,
                    "type": c.comment_type,
                    "body": c.body,
                    "timestamp": c.created_at.isoformat(),
                }
                for c in comments
            ],
            "follow_up_tasks": [
                {"title": t.title, "status": t.status, "assigned_to": t.assigned_to, "priority": t.priority}
                for t in tasks
            ],
        },
    }


# ---------------------------------------------------------------------------
# Unit21 Woblo Executive PDF Dossier Renderer
# ---------------------------------------------------------------------------

class _DossierPDF(FPDF):
    """Executive Unit21 Woblo PDF renderer for Susheva Bank AML Case Dossiers."""

    def __init__(self, case_id: str, subject_name: str, chain_valid: bool):
        super().__init__(orientation="P", unit="mm", format="A4")
        self.case_id = case_id
        self.subject_name = subject_name
        self.chain_valid = chain_valid
        self.set_auto_page_break(auto=True, margin=15)
        self.set_margins(14, 16, 14)

        self.unicode_fonts = all(p.exists() for p in _FONT_FILES.values())
        if self.unicode_fonts:
            for (family, style), path in _FONT_FILES.items():
                self.add_font(family, style, str(path))
            self.font_sans = "DMSans"
            self.font_mono = "SpaceMono"
        else:
            self.font_sans = "Helvetica"
            self.font_mono = "Courier"

    def t(self, text: Any) -> str:
        return _clean_unicode(text) if self.unicode_fonts else _safe_latin1(text)

    def money(self, amount: Any) -> str:
        return _fmt_inr(amount, unicode_fonts=self.unicode_fonts)

    def header(self):
        if self.page_no() == 1:
            return
        self.set_fill_color(*_C_INK)
        self.rect(0, 0, 210, 10.5, style="F")
        self.set_fill_color(*_C_CORAL)
        self.rect(0, 0, 3.8, 10.5, style="F")

        self.set_xy(14, 2.5)
        self.set_font(self.font_mono, "B", 7.2)
        self.set_text_color(*_C_WHITE)
        self.cell(110, 5.2, self.t(f"SUSHEVA BANK  |  SENTINELGRAPH DOSSIER  ·  {self.case_id}"))

        self.set_xy(126, 2.5)
        self.set_font(self.font_mono, "", 6.8)
        self.set_text_color(170, 225, 240)
        self.cell(70, 5.2, self.t("INTERNAL COMPLIANCE REVIEW ONLY"), align="R")
        self.set_y(15)

    def footer(self):
        self.set_y(-11)
        self.set_draw_color(*_C_BORDER)
        self.set_line_width(0.25)
        self.line(14, self.get_y(), 196, self.get_y())
        self.set_y(-9.5)
        self.set_font(self.font_mono, "", 6.6)
        self.set_text_color(*_C_TEXT_MUTED)
        chain_txt = "SHA-256 AUDIT CHAIN: VERIFIED" if self.chain_valid else "SHA-256 AUDIT CHAIN: CHECK REQUIRED"
        self.cell(132, 5.5, self.t(f"Susheva Bank SentinelGraph  ·  {self.case_id}  ·  {chain_txt}"))
        self.set_font(self.font_mono, "B", 7.0)
        self.set_text_color(*_C_INK)
        self.cell(50, 5.5, f"PAGE {self.page_no()} / {{nb}}", align="R")

    def ensure_space(self, needed_mm: float):
        if self.get_y() + needed_mm > 280:
            self.add_page()

    def section_heading(self, num: str, title: str, accent=_C_CORAL, right_tag: str = ""):
        self.ensure_space(36)
        y = self.get_y() + 1.5
        # Number chip
        self.set_fill_color(*accent)
        self.rect(14, y, 6.2, 5.4, style="F")
        self.set_xy(14, y + 0.5)
        self.set_font(self.font_mono, "B", 6.8)
        self.set_text_color(*_C_WHITE)
        self.cell(6.2, 4.4, num, align="C")

        # Title
        self.set_xy(22, y - 0.1)
        self.set_font(self.font_sans, "B", 10.5)
        self.set_text_color(*_C_INK)
        self.cell(126, 5.6, self.t(title))

        if right_tag:
            self.set_xy(148, y + 0.4)
            self.set_font(self.font_mono, "B", 6.6)
            self.set_text_color(*_C_CYAN_DARK)
            self.cell(48, 4.6, self.t(right_tag.upper()), align="R")

        y_line = y + 6.4
        self.set_draw_color(*_C_BORDER)
        self.set_line_width(0.25)
        self.line(14, y_line, 196, y_line)
        self.set_y(y_line + 2.5)

    def callout(self, title: str, body: str, bg=_C_CYAN_BG, border=_C_CYAN, title_color=_C_CYAN_DARK):
        body_clean = self.t(body)
        self.set_font(self.font_sans, "", 8.0)
        lines = self.multi_cell(173, 4.0, body_clean, dry_run=True, output="LINES")
        h = 8.5 + max(1, len(lines)) * 4.0 + 2.5
        self.ensure_space(h + 3)

        y0 = self.get_y()
        self.set_fill_color(*bg)
        self.set_draw_color(*border)
        self.set_line_width(0.28)
        self.rect(14, y0, 182, h, style="DF")
        self.set_fill_color(*border)
        self.rect(14, y0, 2.4, h, style="F")

        self.set_xy(18.8, y0 + 2.0)
        self.set_font(self.font_mono, "B", 7.0)
        self.set_text_color(*title_color)
        self.cell(173, 4.2, self.t(title.upper()), new_x=XPos.LMARGIN, new_y=YPos.NEXT)

        self.set_xy(18.8, y0 + 6.6)
        self.set_font(self.font_sans, "", 8.0)
        self.set_text_color(*_C_INK)
        self.multi_cell(173, 4.0, body_clean)
        self.set_y(y0 + h + 2.8)

    def kpi_row(self, cards: List[Tuple[str, str, str, Tuple[int, int, int], bool]]):
        self.ensure_space(25)
        n = len(cards)
        gap = 2.8
        w = (182.0 - gap * (n - 1)) / n
        h = 21.0
        y0 = self.get_y()
        for idx, (label, val, sub, accent, dark) in enumerate(cards):
            x = 14 + idx * (w + gap)
            self.set_fill_color(*(_C_INK if dark else _C_WHITE))
            self.set_draw_color(*(_C_DARK if dark else _C_BORDER))
            self.set_line_width(0.25)
            self.rect(x, y0, w, h, style="DF")
            self.set_fill_color(*accent)
            self.rect(x, y0, w, 1.5, style="F")

            self.set_xy(x + 2.4, y0 + 2.8)
            self.set_font(self.font_mono, "B", 6.0)
            self.set_text_color(*((175, 225, 240) if dark else _C_TEXT_MUTED))
            self.cell(w - 4.8, 3.4, self.t(label.upper()))

            # Auto-fit KPI value
            val_txt = self.t(val)
            vsize = 12.2
            self.set_font(self.font_sans, "B", vsize)
            while self.get_string_width(val_txt) > (w - 4.8) and vsize > 7.8:
                vsize -= 0.5
                self.set_font(self.font_sans, "B", vsize)
            self.set_xy(x + 2.4, y0 + 6.8)
            self.set_text_color(*(_C_WHITE if dark else _C_INK))
            self.cell(w - 4.8, 6.2, val_txt)

            self.set_xy(x + 2.4, y0 + 14.6)
            self.set_font(self.font_mono, "", 5.8)
            self.set_text_color(*((195, 205, 215) if dark else _C_TEXT_MUTED))
            sub_txt = self.t(sub)
            if self.get_string_width(sub_txt) > (w - 4.8):
                sub_txt = sub_txt[:26] + "..."
            self.cell(w - 4.8, 3.6, sub_txt)
        self.set_y(y0 + h + 3.2)

    def kv_grid(self, pairs: List[Tuple[str, str]], cols: int = 2):
        """Render a clean bordered key-value metadata card."""
        rows_count = (len(pairs) + cols - 1) // cols
        row_h = 8.4
        total_h = rows_count * row_h + 2.0
        self.ensure_space(total_h + 2)

        y0 = self.get_y()
        self.set_fill_color(*_C_WHITE)
        self.set_draw_color(*_C_BORDER)
        self.set_line_width(0.25)
        self.rect(14, y0, 182, total_h, style="DF")

        col_w = 182.0 / cols
        for idx, (k, v) in enumerate(pairs):
            r = idx // cols
            c = idx % cols
            x = 14 + c * col_w
            y = y0 + 1.0 + r * row_h
            if r > 0 and c == 0:
                self.set_draw_color(238, 238, 238)
                self.line(14, y, 196, y)
            if c > 0:
                self.set_draw_color(238, 238, 238)
                self.line(x, y0, x, y0 + total_h)

            self.set_xy(x + 2.6, y + 0.7)
            self.set_font(self.font_mono, "B", 5.8)
            self.set_text_color(*_C_TEXT_MUTED)
            self.cell(col_w - 5.2, 3.0, self.t(k.upper()))

            val_txt = self.t(v)
            self.set_xy(x + 2.6, y + 3.9)
            self.set_font(self.font_sans, "B", 7.8)
            self.set_text_color(*_C_INK)
            if self.get_string_width(val_txt) > col_w - 5.2:
                while self.get_string_width(val_txt + "...") > col_w - 5.2 and len(val_txt) > 8:
                    val_txt = val_txt[:-1]
                val_txt += "..."
            self.cell(col_w - 5.2, 3.8, val_txt)

        self.set_y(y0 + total_h + 3.0)

    def styled_table(
        self,
        headers: List[str],
        rows: List[List[str]],
        col_widths: List[float],
        font_size: float = 7.2,
        mono_cols: Optional[set] = None,
    ):
        mono_cols = mono_cols or set()

        def draw_header():
            y = self.get_y()
            self.set_fill_color(*_C_INK)
            self.set_text_color(*_C_WHITE)
            self.set_font(self.font_mono, "B", max(5.8, font_size - 0.8))
            x = 14
            for h_txt, w in zip(headers, col_widths):
                self.rect(x, y, w, 6.2, style="F")
                self.set_xy(x + 1.5, y + 1.2)
                self.cell(w - 3.0, 3.8, self.t(h_txt.upper()))
                x += w
            self.set_y(y + 6.2)

        self.ensure_space(16)
        draw_header()

        line_h = 3.45 if font_size >= 7.0 else 3.1
        for r_idx, row in enumerate(rows):
            max_lines = 1
            cleaned_row = [self.t(v) for v in row]
            for c_idx, (val, w) in enumerate(zip(cleaned_row, col_widths)):
                fam = self.font_mono if c_idx in mono_cols else self.font_sans
                sty = "B" if c_idx == 0 else ""
                fs = (font_size - 0.5) if c_idx in mono_cols else font_size
                self.set_font(fam, sty, fs)
                lines = self.multi_cell(w - 3.0, line_h, val or "-", dry_run=True, output="LINES")
                max_lines = max(max_lines, len(lines))
            row_h = max(5.6, max_lines * line_h + 2.0)

            if self.get_y() + row_h > 280:
                self.add_page()
                draw_header()

            y = self.get_y()
            bg = _C_WHITE if r_idx % 2 == 0 else _C_CANVAS
            self.set_fill_color(*bg)
            self.set_draw_color(*_C_BORDER)
            self.set_line_width(0.2)
            x = 14
            for c_idx, (val, w) in enumerate(zip(cleaned_row, col_widths)):
                self.rect(x, y, w, row_h, style="DF")
                self.set_xy(x + 1.5, y + 1.0)
                fam = self.font_mono if c_idx in mono_cols else self.font_sans
                sty = "B" if c_idx == 0 else ""
                fs = (font_size - 0.5) if c_idx in mono_cols else font_size
                self.set_font(fam, sty, fs)
                # Semantic color highlight for status badges in first column
                up = val.upper()
                if c_idx == 0 and up in {"VERIFIED", "OK", "STRONG", "AGREE", "APPROVED"}:
                    self.set_text_color(*(_C_CORAL_DARK if up == "STRONG" else _C_EMERALD_DARK))
                elif c_idx == 0 and up in {"UNVERIFIED", "FAILED", "BLOCKED", "DISAGREE", "REJECTED"}:
                    self.set_text_color(*_C_CORAL_DARK)
                else:
                    self.set_text_color(*(_C_INK if c_idx == 0 else _C_TEXT_SEC))
                self.multi_cell(w - 3.0, line_h, val or "-")
                x += w
            self.set_y(y + row_h)
        self.ln(2.6)

    def draw_risk_and_5w1h_panel(
        self,
        risk_score: float,
        risk_band: str,
        dyn_risk: Optional[Dict[str, Any]],
        completeness: Dict[str, Any],
        circular_count: int,
    ):
        """Render a crisp visual Risk Score meter + 5W1H completeness pill strip."""
        self.ensure_space(28)
        y0 = self.get_y()
        h = 24.5

        # Left card: Risk Gauge Bar (96mm)
        self.set_fill_color(*_C_WHITE)
        self.set_draw_color(*_C_BORDER)
        self.set_line_width(0.25)
        self.rect(14, y0, 96, h, style="DF")

        score_clamped = max(0.0, min(100.0, float(risk_score or 0.0)))
        band_up = str(risk_band or "LOW").upper()
        bar_col = _C_CORAL if score_clamped >= 65 or band_up in {"HIGH", "CRITICAL"} else (_C_AMBER if score_clamped >= 35 or band_up == "MEDIUM" else _C_EMERALD)

        self.set_xy(17, y0 + 2.4)
        self.set_font(self.font_mono, "B", 6.5)
        self.set_text_color(*_C_TEXT_MUTED)
        self.cell(60, 3.6, self.t("AML CASE RISK SCORE (0-100)"))

        self.set_xy(78, y0 + 2.0)
        self.set_font(self.font_mono, "B", 8.5)
        self.set_text_color(*bar_col)
        self.cell(29, 4.2, self.t(f"{score_clamped:.1f} · {band_up}"), align="R")

        # Track
        track_x, track_y, track_w, track_h = 17, y0 + 8.5, 90, 4.2
        self.set_fill_color(*_C_CANVAS)
        self.rect(track_x, track_y, track_w, track_h, style="F")
        fill_w = max(1.5, (score_clamped / 100.0) * track_w) if score_clamped > 0 else 0
        if fill_w > 0:
            self.set_fill_color(*bar_col)
            self.rect(track_x, track_y, fill_w, track_h, style="F")

        # Dynamic account risk + circular flows sub-row
        dyn_txt = (
            f"Dynamic Account Risk: {dyn_risk.get('risk_score')} ({dyn_risk.get('risk_category')})"
            if dyn_risk
            else "Dynamic Account Risk: N/A"
        )
        self.set_xy(17, y0 + 15.0)
        self.set_font(self.font_sans, "", 7.2)
        self.set_text_color(*_C_TEXT_SEC)
        self.cell(90, 3.6, self.t(dyn_txt))
        self.set_xy(17, y0 + 19.0)
        self.set_font(self.font_mono, "", 6.4)
        self.set_text_color(*_C_TEXT_MUTED)
        self.cell(90, 3.4, self.t(f"Circular Round-Trip Cycles Detected: {circular_count}"))

        # Right card: 5W1H Completeness Pills (83mm)
        rx = 113
        rw = 83
        self.set_fill_color(*_C_WHITE)
        self.set_draw_color(*_C_BORDER)
        self.rect(rx, y0, rw, h, style="DF")

        comp_score = int(round(float(completeness.get("score") or 0.0) * 100))
        self.set_xy(rx + 3, y0 + 2.4)
        self.set_font(self.font_mono, "B", 6.5)
        self.set_text_color(*_C_TEXT_MUTED)
        self.cell(52, 3.6, self.t("5W1H COMPLETENESS PROOF"))

        self.set_xy(rx + 56, y0 + 2.0)
        self.set_font(self.font_mono, "B", 8.5)
        self.set_text_color(*(_C_EMERALD_DARK if comp_score >= 80 else _C_AMBER_DARK))
        self.cell(24, 4.2, f"{comp_score}%", align="R")

        checks = completeness.get("checks") or {}
        ordered_keys = ["who", "what", "when", "where", "why", "how"]
        px0 = rx + 3
        py0 = y0 + 8.5
        pill_w = 24.4
        pill_h = 6.0
        for idx, k in enumerate(ordered_keys):
            ok = bool(checks.get(k))
            r = idx // 3
            c = idx % 3
            px = px0 + c * (pill_w + 1.8)
            py = py0 + r * (pill_h + 1.8)
            self.set_fill_color(*(_C_EMERALD_BG if ok else _C_CORAL_BG))
            self.set_draw_color(*(_C_EMERALD if ok else _C_CORAL_BORDER))
            self.rect(px, py, pill_w, pill_h, style="DF")
            self.set_xy(px, py + 1.1)
            self.set_font(self.font_mono, "B", 6.4)
            self.set_text_color(*(_C_EMERALD_DARK if ok else _C_CORAL_DARK))
            prefix = "OK " if ok else "X  "
            self.cell(pill_w, 3.8, self.t(f"{prefix}{k.upper()}"), align="C")

        self.set_y(y0 + h + 3.0)

    def draw_shap_drivers(self, shap_reasons: List[Dict[str, Any]]):
        """Render horizontal diverging ML/SHAP feature attribution bars."""
        if not shap_reasons:
            return
        items = shap_reasons[:5]
        row_h = 7.4
        box_h = 8.0 + len(items) * row_h + 2.0
        self.ensure_space(box_h + 3)

        y0 = self.get_y()
        self.set_fill_color(*_C_WHITE)
        self.set_draw_color(*_C_BORDER)
        self.set_line_width(0.25)
        self.rect(14, y0, 182, box_h, style="DF")

        self.set_fill_color(*_C_NAVY)
        self.rect(14, y0, 182, 6.4, style="F")
        self.set_xy(17, y0 + 1.3)
        self.set_font(self.font_mono, "B", 6.8)
        self.set_text_color(*_C_WHITE)
        self.cell(120, 3.8, self.t("SUPERVISED ML / SHAP TOP RISK DRIVERS (EXACT TREE PATH)"))
        self.set_xy(140, y0 + 1.3)
        self.set_font(self.font_mono, "", 6.2)
        self.set_text_color(175, 225, 240)
        self.cell(53, 3.8, self.t("CORAL = +RISK  |  EMERALD = -RISK"), align="R")

        max_abs = max((abs(float(r.get("shap_value") or 0.0)) for r in items), default=1.0) or 1.0
        center_x = 148.0
        half_bar = 28.0

        for idx, item in enumerate(items):
            ry = y0 + 7.4 + idx * row_h
            if idx > 0:
                self.set_draw_color(240, 240, 240)
                self.line(14, ry, 196, ry)

            val = float(item.get("shap_value") or 0.0)
            direction = str(item.get("direction") or ("increases_risk" if val > 0 else "reduces_risk"))
            feat = str(item.get("feature") or "feature")
            desc = self.t(item.get("plain_english") or feat)
            if len(desc) > 78:
                desc = desc[:75] + "..."

            self.set_xy(17, ry + 0.8)
            self.set_font(self.font_mono, "B", 6.2)
            self.set_text_color(*_C_INK)
            self.cell(96, 3.0, self.t(feat.upper()))

            self.set_xy(17, ry + 3.8)
            self.set_font(self.font_sans, "", 6.6)
            self.set_text_color(*_C_TEXT_SEC)
            self.cell(98, 3.0, desc)

            # Diverging bar track
            self.set_draw_color(205, 205, 210)
            self.line(center_x, ry + 1.2, center_x, ry + row_h - 1.2)
            mag = min(1.0, abs(val) / max_abs) * half_bar
            if val > 0 or direction == "increases_risk":
                self.set_fill_color(*_C_CORAL)
                if mag > 0.3:
                    self.rect(center_x, ry + 2.2, mag, 3.0, style="F")
                txt_col = _C_CORAL_DARK
                sign = "+"
            elif val < 0 or direction == "reduces_risk":
                self.set_fill_color(*_C_EMERALD)
                if mag > 0.3:
                    self.rect(center_x - mag, ry + 2.2, mag, 3.0, style="F")
                txt_col = _C_EMERALD_DARK
                sign = ""
            else:
                txt_col = _C_TEXT_MUTED
                sign = ""

            self.set_xy(177, ry + 1.8)
            self.set_font(self.font_mono, "B", 6.5)
            self.set_text_color(*txt_col)
            self.cell(17, 3.6, f"{sign}{val:.2f}", align="R")

        self.set_y(y0 + box_h + 3.0)

    def draw_financial_strip(self, reported: Any, traceable: Any, untraced: Any, frozen: Any, recovered: Any):
        """Render 5-column exact-Decimal INR conservation strip."""
        self.ensure_space(19)
        tiles = [
            ("REPORTED LOSS", self.money(reported), _C_CORAL),
            ("TRACEABLE FLOW", self.money(traceable), _C_CYAN),
            ("UNTRACED / HELD", self.money(untraced), _C_NAVY),
            ("FROZEN / LIEN", self.money(frozen), _C_AMBER),
            ("RECOVERED", self.money(recovered), _C_EMERALD),
        ]
        gap = 2.0
        w = (182.0 - gap * 4) / 5.0
        h = 15.5
        y0 = self.get_y()
        for i, (lbl, val, acc) in enumerate(tiles):
            x = 14 + i * (w + gap)
            self.set_fill_color(*_C_CANVAS)
            self.set_draw_color(*_C_BORDER)
            self.set_line_width(0.22)
            self.rect(x, y0, w, h, style="DF")
            self.set_fill_color(*acc)
            self.rect(x, y0, w, 1.3, style="F")

            self.set_xy(x + 1.6, y0 + 2.5)
            self.set_font(self.font_mono, "B", 5.4)
            self.set_text_color(*_C_TEXT_MUTED)
            self.cell(w - 3.2, 3.2, lbl)

            fs = 8.4
            self.set_font(self.font_mono, "B", fs)
            while self.get_string_width(val) > (w - 3.2) and fs > 5.8:
                fs -= 0.4
                self.set_font(self.font_mono, "B", fs)
            self.set_xy(x + 1.6, y0 + 7.2)
            self.set_text_color(*_C_INK)
            self.cell(w - 3.2, 5.2, val)
        self.set_y(y0 + h + 3.0)

    def draw_signoff_block(self, prepared_by: str, fiu_status: str, generated_at: str):
        """Render Principal Officer & Compliance Review signature box at end of dossier."""
        self.ensure_space(32)
        y0 = self.get_y() + 1.0
        h = 26.5
        self.set_fill_color(*_C_CANVAS)
        self.set_draw_color(*_C_INK)
        self.set_line_width(0.35)
        self.rect(14, y0, 182, h, style="DF")

        self.set_fill_color(*_C_INK)
        self.rect(14, y0, 182, 6.0, style="F")
        self.set_xy(17, y0 + 1.1)
        self.set_font(self.font_mono, "B", 6.8)
        self.set_text_color(*_C_WHITE)
        self.cell(120, 3.8, self.t("COMPLIANCE REVIEW & PRINCIPAL OFFICER SIGN-OFF RECORD"))
        self.set_xy(138, y0 + 1.1)
        self.set_text_color(175, 225, 240)
        self.cell(55, 3.8, self.t(f"FIU STATUS: {fiu_status}"), align="R")

        cols = [
            ("PREPARED BY (ANALYST)", prepared_by, generated_at[:19].replace("T", " ") + " UTC", False),
            ("SENIOR REVIEWER", "", "Signature / Date", True),
            ("PRINCIPAL OFFICER (PMLA)", "", "FIU-IND Approval / Ref #", True),
        ]
        cw = 182.0 / 3.0
        for i, (lbl, line1, line2, draw_sig_line) in enumerate(cols):
            x = 14 + i * cw
            if i > 0:
                self.set_draw_color(*_C_BORDER)
                self.line(x, y0 + 6.0, x, y0 + h)
            self.set_xy(x + 3, y0 + 8.0)
            self.set_font(self.font_mono, "B", 5.8)
            self.set_text_color(*_C_TEXT_MUTED)
            self.cell(cw - 6, 3.2, self.t(lbl))

            if draw_sig_line:
                self.set_draw_color(150, 150, 158)
                self.set_line_width(0.3)
                self.line(x + 3, y0 + 17.8, x + cw - 4, y0 + 17.8)
            else:
                self.set_xy(x + 3, y0 + 13.4)
                self.set_font(self.font_sans, "B", 8.4)
                self.set_text_color(*_C_INK)
                self.cell(cw - 6, 4.2, self.t(line1))

            self.set_xy(x + 3, y0 + 19.8)
            self.set_font(self.font_mono, "", 5.8)
            self.set_text_color(*_C_TEXT_MUTED)
            self.cell(cw - 6, 3.2, self.t(line2))

        self.set_y(y0 + h + 3.0)


def _render_pdf_dossier(dossier: Dict[str, Any]) -> bytes:
    """Build the styled Susheva Bank Unit21 Woblo executive PDF dossier."""
    sec = dossier["sections"]
    ov = sec["1_case_overview"]
    ai = dossier.get("ai_intelligence") or {}
    ver = ai.get("verification") or {}
    chain = dossier.get("audit_chain_verification") or {}

    case_id = str(ov.get("case_id") or "CASE")
    subject_name = str(ai.get("subject_name") or ov.get("title") or case_id)
    chain_valid = bool(chain.get("valid", True))

    pdf = _DossierPDF(case_id=case_id, subject_name=subject_name, chain_valid=chain_valid)
    pdf.alias_nb_pages()
    pdf.add_page()

    # =========================================================================
    # EXECUTIVE DARK HERO BANNER (PAGE 1 TOP)
    # =========================================================================
    hero_h = 44.0
    pdf.set_fill_color(*_C_INK)
    pdf.rect(0, 0, 210, hero_h, style="F")
    pdf.set_fill_color(*_C_CORAL)
    pdf.rect(0, 0, 4.5, hero_h, style="F")
    pdf.set_fill_color(*_C_CYAN)
    pdf.rect(0, hero_h, 210, 1.3, style="F")

    # SB Monogram Badge
    pdf.set_fill_color(*_C_CORAL)
    pdf.rect(14, 7.5, 11.5, 11.5, style="F")
    pdf.set_xy(14, 10.1)
    pdf.set_font(pdf.font_sans, "B", 11.0)
    pdf.set_text_color(*_C_WHITE)
    pdf.cell(11.5, 6.2, "SB", align="C")

    # Eyebrow
    pdf.set_xy(28.5, 7.8)
    pdf.set_font(pdf.font_mono, "B", 7.4)
    pdf.set_text_color(*_C_WHITE)
    pdf.cell(110, 4.2, pdf.t("SUSHEVA BANK  ·  SENTINELGRAPH AML INTELLIGENCE"))
    pdf.set_xy(28.5, 12.2)
    pdf.set_font(pdf.font_mono, "", 6.4)
    pdf.set_text_color(120, 215, 240)
    pdf.cell(110, 3.8, pdf.t("FORENSIC INVESTIGATION DOSSIER & FACT-CHECKED FIU REVIEW PACKAGE"))

    # Right-side Filing Decision Badge
    filing_dec = str(ov.get("filing_decision") or "PENDING").upper()
    filing_tier = str(ov.get("filing_tier") or "").replace("_", " ")
    is_str = filing_dec == "FILE_STR"
    badge_bg = _C_CORAL if is_str else (_C_EMERALD if filing_dec == "NO_FILE" else _C_NAVY)
    badge_w = 50.0
    pdf.set_fill_color(*badge_bg)
    pdf.rect(146, 7.5, badge_w, 12.2, style="F")
    pdf.set_xy(146, 8.6)
    pdf.set_font(pdf.font_mono, "B", 7.6)
    pdf.set_text_color(*_C_WHITE)
    pdf.cell(badge_w, 4.4, pdf.t("FILE STR · FIU-IND" if is_str else ("NO FILE · MEMO" if filing_dec == "NO_FILE" else filing_dec)), align="C")
    pdf.set_xy(146, 13.4)
    pdf.set_font(pdf.font_mono, "", 6.0)
    pdf.set_text_color(245, 245, 245)
    sub_badge = filing_tier or f"FIU: {dossier.get('fiu_workflow_status', 'DRAFT')}"
    pdf.cell(badge_w, 3.8, pdf.t(sub_badge[:24]), align="C")

    # Main Case Title
    title_str = pdf.t(f"{subject_name}  ({case_id})")
    tsize = 15.5
    pdf.set_font(pdf.font_sans, "B", tsize)
    while pdf.get_string_width(title_str) > 182 and tsize > 11.0:
        tsize -= 0.5
        pdf.set_font(pdf.font_sans, "B", tsize)
    pdf.set_xy(14, 22.8)
    pdf.set_text_color(*_C_WHITE)
    pdf.cell(182, 7.5, title_str)

    # Metadata bar inside hero
    gen_ts = str(dossier.get("generated_at") or "")[:19].replace("T", " ") + " UTC"
    ai_mode = str(ai.get("ai_mode") or "deterministic").upper()
    file_by = ai.get("file_by_date") or "N/A"
    pdf.set_xy(14, 34.5)
    pdf.set_font(pdf.font_mono, "", 6.5)
    pdf.set_text_color(175, 185, 195)
    pdf.cell(
        182,
        4.2,
        pdf.t(
            f"GENERATED: {gen_ts}   |   OFFICER: {dossier.get('generated_by', 'analyst')}   |   "
            f"AI ENGINE: {ai_mode}   |   FILE-BY SLA: {file_by}"
        ),
    )

    pdf.set_y(hero_h + 4.8)

    # Disclaimer strip
    pdf.callout(
        "INTERNAL COMPLIANCE NOTICE — HUMAN VERIFICATION REQUIRED",
        dossier.get("disclaimer")
        or "ANALYTICAL LEAD — REQUIRES HUMAN VERIFICATION. Internal compliance review dossier; not an official FIU-IND submission.",
        bg=_C_CREAM,
        border=_C_AMBER,
        title_color=_C_AMBER_DARK,
    )

    # =========================================================================
    # 4 EXECUTIVE KPI CARDS
    # =========================================================================
    ra = sec["8_risk_assessment"]
    risk_score = float(ra.get("case_risk_score") or 0.0)
    risk_band = str(ra.get("case_risk_band") or "LOW").upper()

    ai_conf = ai.get("ai_confidence")
    conf_str = f"{int(round(float(ai_conf) * 100))}% AI conf" if ai_conf is not None else "Deterministic"

    tot_claims = int(ver.get("total_claims") or len(ai.get("claims") or []))
    ver_claims = int(ver.get("verified_claims") or 0)
    blocked = str(ver.get("approval_status") or "").upper() == "BLOCKED_UNVERIFIED_CLAIMS"
    fc_val = f"{ver_claims}/{tot_claims} OK" if tot_claims > 0 else "N/A"
    fc_sub = "BLOCKED - UNVERIFIED" if blocked else ("Ready for PO sign-off" if tot_claims > 0 else "Manual dossier")

    rep_amt = sec["2_reported_fraud_amount"]["amount"]
    traced_amt = sec["10_traceable_amount"]["amount"]

    pdf.kpi_row([
        (
            "AML Risk Score",
            f"{risk_score:.1f} / 100",
            f"Band: {risk_band}",
            _C_CORAL if risk_score >= 65 or risk_band in {"HIGH", "CRITICAL"} else (_C_AMBER if risk_score >= 35 else _C_EMERALD),
            False,
        ),
        (
            "Filing Decision",
            "FILE STR" if is_str else ("NO FILE" if filing_dec == "NO_FILE" else filing_dec),
            f"{conf_str} · {filing_tier[:14] or 'Standard'}",
            _C_CORAL if is_str else _C_EMERALD,
            is_str,
        ),
        (
            "Ledger Fact Check",
            fc_val,
            fc_sub,
            _C_CORAL if blocked else _C_EMERALD,
            False,
        ),
        (
            "Reported Exposure",
            pdf.money(rep_amt),
            f"Traceable: {pdf.money(traced_amt)}",
            _C_CYAN,
            False,
        ),
    ])

    # =========================================================================
    # SECTION 01 — CASE OVERVIEW & EXECUTIVE GROUNDS
    # =========================================================================
    pdf.section_heading("01", "Case Overview & Executive Summary", _C_NAVY, right_tag=f"FIU: {dossier.get('fiu_workflow_status', 'DRAFT')}")
    accts_str = ", ".join(ai.get("subject_accounts") or []) or "N/A"
    pdf.kv_grid(
        [
            ("Case ID", case_id),
            ("Subject Name / Entity", subject_name),
            ("Subject Account(s)", accts_str),
            ("Linked Alert / Typology", f"{ov.get('alert_id') or 'Manual'}  ({ai.get('alert_type') or 'N/A'})"),
            ("Complaint Reference", ov.get("complaint_ref") or "None Linked"),
            ("Case Status & Priority", f"{ov.get('status') or 'OPEN'}  ·  {ov.get('priority') or risk_band}"),
            ("Assigned Investigator", ov.get("assigned_to") or "Unassigned"),
            ("Created Timestamp", str(ov.get("created_at") or "N/A")[:19].replace("T", " ")),
        ],
        cols=2,
    )

    grounds_sum = ai.get("grounds_summary")
    rec_action = ai.get("recommended_action")
    if grounds_sum or rec_action:
        summary_body = ""
        if grounds_sum:
            summary_body += f"Grounds Summary: {grounds_sum}"
        if rec_action:
            summary_body += ("\n" if summary_body else "") + f"Recommended Action: {rec_action}"
        if ai.get("downgraded_by_corroboration_rule") and ai.get("downgrade_reason"):
            summary_body += f"\nPolicy Guardrail Note: {ai['downgrade_reason']}"
        pdf.callout(
            "EXECUTIVE INVESTIGATIVE DETERMINATION",
            summary_body,
            bg=_C_CORAL_BG if is_str else _C_EMERALD_BG,
            border=_C_CORAL if is_str else _C_EMERALD,
            title_color=_C_CORAL_DARK if is_str else _C_EMERALD_DARK,
        )

    # =========================================================================
    # SECTION 02 — RISK ASSESSMENT, SHAP DRIVERS & 5W1H PROOF
    # =========================================================================
    pdf.section_heading("02", "Risk Assessment, ML/SHAP Drivers & 5W1H Proof", _C_CORAL, right_tag="EXPLAINABLE ML")
    pdf.draw_risk_and_5w1h_panel(
        risk_score=risk_score,
        risk_band=risk_band,
        dyn_risk=ra.get("dynamic_account_risk"),
        completeness=ver.get("completeness") or {},
        circular_count=int(sec["7_suspicious_patterns"].get("circular_flows_detected") or 0),
    )
    pdf.draw_shap_drivers(ai.get("shap_top_reasons") or [])

    # =========================================================================
    # SECTION 03 — GROUNDS OF SUSPICION & VERIFIED EVIDENCE CLAIMS
    # =========================================================================
    gos = sec["7_suspicious_patterns"].get("grounds_of_suspicion") or []
    claims = ai.get("claims") or []
    if gos or claims:
        pdf.section_heading(
            "03",
            "Grounds of Suspicion & Deterministic Fact-Check Proof",
            _C_EMERALD,
            right_tag=f"{ver_claims}/{tot_claims} CLAIMS VERIFIED" if tot_claims else "EVIDENCE LEDGER",
        )
        if gos:
            gos_rows = [
                [
                    str(g.get("strength") or "FLAG").upper(),
                    str(g.get("code") or "INDICATOR"),
                    str(g.get("description") or ""),
                    str(g.get("claim_id") or "-"),
                ]
                for g in gos[:10]
            ]
            pdf.styled_table(
                ["Strength", "Indicator Code", "Corroborated Finding Description", "Claim Ref"],
                gos_rows,
                [20, 38, 100, 24],
                font_size=7.1,
                mono_cols={0, 1, 3},
            )
        if claims:
            claim_rows = [
                [
                    str(c.get("status") or "VERIFIED").upper(),
                    str(c.get("claim_id") or "-"),
                    str(c.get("category") or "-").upper(),
                    str(c.get("text") or ""),
                    ", ".join(str(e) for e in (c.get("evidence_ids") or [])[:4])
                    + (f" (+{len(c.get('evidence_ids') or []) - 4})" if len(c.get("evidence_ids") or []) > 4 else ""),
                ]
                for c in claims[:18]
            ]
            pdf.styled_table(
                ["Status", "Claim ID", "5W1H", "Verified Statement (Recomputed from Ledger)", "Evidence IDs"],
                claim_rows,
                [18, 29, 13, 84, 38],
                font_size=6.9,
                mono_cols={0, 1, 2, 4},
            )

    # =========================================================================
    # SECTION 04 — FINANCIAL CONSERVATION & RECONSTRUCTED FUND FLOW
    # =========================================================================
    pdf.section_heading("04", "Financial Summary & Multi-Hop Fund Flow", _C_CYAN, right_tag="EXACT DECIMAL INR")
    rec_t = sec["12_recovery_status"]["totals"]
    pdf.draw_financial_strip(
        reported=sec["2_reported_fraud_amount"]["amount"],
        traceable=sec["10_traceable_amount"]["amount"],
        untraced=sec["11_untraced_amount"]["amount"],
        frozen=rec_t.get("frozen_amount", "0.00"),
        recovered=rec_t.get("recovered_amount", "0.00"),
    )

    orig = sec.get("3_originating_transaction")
    intermediaries = sec.get("5_intermediary_accounts") or []
    orig_txt = (
        f"{orig['txn_id']}  |  {orig['sender_account_id']} -> {orig['receiver_account_id']}  |  "
        f"{pdf.money(orig['amount'])} at {str(orig['timestamp'])[:19]}"
        if orig
        else "No specific originating transaction recorded."
    )
    inter_txt = ", ".join(intermediaries[:12]) + (f" (+{len(intermediaries) - 12} more)" if len(intermediaries) > 12 else "")
    pdf.kv_grid(
        [
            ("Originating Transaction", orig_txt),
            (f"Intermediary Accounts ({len(intermediaries)})", inter_txt or "None observed"),
        ],
        cols=1,
    )

    flow_events = sec.get("6_transaction_flow") or []
    if flow_events:
        def _short_method(m: Any) -> str:
            s = str(m or "-").upper()
            return "ORIGIN_TXN" if s == "ORIGINATING_TRANSACTION" else s

        flow_rows = [
            [
                f"H{ev.get('hop', '?')}",
                str(ev.get("txn_id") or "-"),
                f"{ev.get('sender_account_id', '?')} -> {ev.get('receiver_account_id', '?')}",
                pdf.money(ev.get("txn_amount", 0)),
                pdf.money(ev.get("attributed_amount", 0)),
                _short_method(ev.get("attribution_method")),
                "UNCERTAIN" if ev.get("is_uncertain") else "DIRECT",
            ]
            for ev in flow_events[:20]
        ]
        pdf.styled_table(
            ["Hop", "Txn ID", "Directed Flow (Sender -> Receiver)", "Txn Amt", "Attributed", "Method", "Flag"],
            flow_rows,
            [11, 28, 60, 22, 22, 23, 16],
            font_size=6.8,
            mono_cols={0, 1, 3, 4, 5, 6},
        )
    else:
        pdf.callout(
            "FUND-FLOW RECONSTRUCTION STATUS",
            sec.get("4_reconstruction_methodology") or "No multi-hop flow reconstruction available for this case.",
            bg=_C_CANVAS,
            border=_C_BORDER,
            title_color=_C_TEXT_MUTED,
        )

    # =========================================================================
    # SECTION 05 — CROSS-CASE LINKS, OBSERVATIONS, TASKS & FEEDBACK
    # =========================================================================
    cc = sec["9_cross_case_relationships"]
    obs_list = sec.get("15_investigator_observations") or []
    tasks_list = sec.get("follow_up_tasks") or []
    fb_list = ai.get("analyst_feedback") or []
    supporting_txns = sec.get("13_supporting_transaction_references") or []

    pdf.section_heading("05", "Cross-Case Intelligence, Evidence Refs & Investigator Notes", _C_NAVY, right_tag="CASE COLLABORATION")
    rec_accts = cc.get("recurring_accounts") or []
    cc_summary = (
        f"Authorized Cases Scanned: {cc.get('authorized_cases_scanned', 0)}   |   "
        f"Restricted Cases Excluded (RBAC): {cc.get('restricted_cases_excluded', 0)}   |   "
        f"Recurring Cross-Case Accounts: {len(rec_accts)}"
    )
    pdf.kv_grid(
        [
            ("Cross-Case Access Scope", cc_summary),
        ],
        cols=1,
    )
    if supporting_txns:
        txn_list_str = ", ".join(supporting_txns[:24]) + (
            f" (+{len(supporting_txns) - 24} additional records)" if len(supporting_txns) > 24 else ""
        )
        pdf.callout(
            f"SUPPORTING TRANSACTION REFERENCES ({len(supporting_txns)} LEDGER RECORDS)",
            txn_list_str,
            bg=_C_CANVAS,
            border=_C_CYAN,
            title_color=_C_CYAN_DARK,
        )

    if obs_list or fb_list:
        note_rows: List[List[str]] = []
        for fb in fb_list[:6]:
            note_rows.append([
                str(fb.get("decision") or "REVIEW").upper(),
                str(fb.get("investigator") or "Analyst"),
                str(fb.get("notes") or "Formal analyst sign-off recorded."),
                str(fb.get("timestamp") or "")[:16].replace("T", " "),
            ])
        for obs in obs_list[:10]:
            note_rows.append([
                str(obs.get("type") or "NOTE").upper(),
                f"{obs.get('author', 'Analyst')} ({obs.get('role', '')})",
                str(obs.get("body") or ""),
                str(obs.get("timestamp") or "")[:16].replace("T", " "),
            ])
        pdf.styled_table(
            ["Type", "Investigator / Role", "Observation / Sign-Off Note", "Timestamp"],
            note_rows,
            [24, 38, 94, 26],
            font_size=7.0,
            mono_cols={0, 3},
        )

    if tasks_list:
        task_rows = [
            [
                str(t.get("status") or "OPEN").upper(),
                str(t.get("priority") or "MEDIUM").upper(),
                str(t.get("title") or ""),
                str(t.get("assigned_to") or "Unassigned"),
            ]
            for t in tasks_list[:8]
        ]
        pdf.styled_table(
            ["Status", "Priority", "Follow-Up Investigation Task", "Assignee"],
            task_rows,
            [24, 20, 102, 36],
            font_size=7.0,
            mono_cols={0, 1},
        )

    # =========================================================================
    # SECTION 06 — AUDIT INTEGRITY SEAL, LIMITATIONS & PRINCIPAL OFFICER SIGN-OFF
    # =========================================================================
    pdf.section_heading(
        "06",
        "Cryptographic Audit Seal, Limitations & Governance Sign-Off",
        _C_EMERALD if chain_valid else _C_CORAL,
        right_tag="SHA-256 TAMPER-EVIDENT",
    )

    head_hash = str(chain.get("head_hash") or "NO_AUDIT_ENTRIES")
    chain_entries = int(chain.get("entries") or 0)
    pdf.callout(
        "SHA-256 HASH-CHAINED AUDIT TRAIL INTEGRITY SEAL",
        f"Chain Verification Status: {'VALID — ZERO TAMPERING DETECTED' if chain_valid else 'VERIFICATION FAILED — AUDIT REVIEW REQUIRED'}\n"
        f"Total Chained Audit Entries: {chain_entries}   |   Ledger Methodology: {sec.get('4_reconstruction_methodology', 'Standard SQL Ledger')}\n"
        f"SHA-256 Head Hash: {head_hash}",
        bg=_C_EMERALD_BG if chain_valid else _C_CORAL_BG,
        border=_C_EMERALD if chain_valid else _C_CORAL,
        title_color=_C_EMERALD_DARK if chain_valid else _C_CORAL_DARK,
    )

    # Limitations & uncertainty notes
    all_lims = list(sec.get("14_limitations_and_uncertainty") or [])
    for u in (ai.get("uncertainty_notes") or [])[:3]:
        all_lims.append(f"Case Uncertainty: {u}")
    lim_body = "\n".join(f"• {l}" for l in all_lims)
    pdf.callout(
        "ANALYTICAL LIMITATIONS, ATTRIBUTION BOUNDARIES & EPISTEMIC DISCLAIMERS",
        lim_body,
        bg=_C_CANVAS,
        border=_C_BORDER,
        title_color=_C_INK,
    )

    pdf.draw_signoff_block(
        prepared_by=str(dossier.get("generated_by") or "Compliance Analyst"),
        fiu_status=str(dossier.get("fiu_workflow_status") or "DRAFT"),
        generated_at=str(dossier.get("generated_at") or ""),
    )

    return bytes(pdf.output())


def export_dossier(dossier: Dict[str, Any], fmt: str) -> Tuple[bytes, str, str]:
    """Serialize a 15-section dossier into PDF, CSV, XLSX, or JSON."""
    fmt_lower = fmt.lower().strip()
    case_id = dossier["sections"]["1_case_overview"]["case_id"]

    if fmt_lower == "json":
        data = json.dumps(dossier, indent=2, default=str).encode("utf-8")
        return data, "application/json", f"SUSHEVA_DOSSIER_{case_id}.json"

    if fmt_lower == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["Section", "Field", "Value"])
        ov = dossier["sections"]["1_case_overview"]
        for k, v in ov.items():
            writer.writerow(["1_Case_Overview", k, v])
        writer.writerow(["2_Reported_Loss", "amount_inr", dossier["sections"]["2_reported_fraud_amount"]["amount"]])
        writer.writerow(["10_Traceable", "amount_inr", dossier["sections"]["10_traceable_amount"]["amount"]])
        writer.writerow(["11_Untraced", "amount_inr", dossier["sections"]["11_untraced_amount"]["amount"]])
        for k, v in dossier["sections"]["12_recovery_status"]["totals"].items():
            writer.writerow(["12_Recovery_Status", k, v])
        writer.writerow([])
        writer.writerow(["Transaction_ID", "Hop", "Sender", "Receiver", "Txn_Amount_INR", "Attributed_INR", "Method", "Uncertain", "Timestamp"])
        for ev in dossier["sections"]["6_transaction_flow"]:
            writer.writerow([
                ev["txn_id"], ev["hop"], ev["sender_account_id"], ev["receiver_account_id"],
                ev["txn_amount"], ev["attributed_amount"], ev["attribution_method"],
                ev["is_uncertain"], ev["timestamp"],
            ])
        return buf.getvalue().encode("utf-8"), "text/csv", f"SUSHEVA_DOSSIER_{case_id}.csv"

    if fmt_lower == "xlsx":
        wb = Workbook()
        ws_ov = wb.active
        ws_ov.title = "Case Overview"
        ws_ov.append(["Susheva Bank — SentinelGraph AI Investigation Dossier"])
        ws_ov.append(["Disclaimer", dossier["disclaimer"]])
        ws_ov.append(["Generated At", dossier["generated_at"]])
        ws_ov.append(["Generated By", dossier["generated_by"]])
        ws_ov.append(["Audit Chain Valid", str(dossier["audit_chain_verification"].get("valid"))])
        ws_ov.append([])
        for k, v in dossier["sections"]["1_case_overview"].items():
            ws_ov.append([k, str(v or "")])
        ws_ov.append(["Reported Fraud Amount (INR)", dossier["sections"]["2_reported_fraud_amount"]["amount"]])
        ws_ov.append(["Traceable Amount (INR)", dossier["sections"]["10_traceable_amount"]["amount"]])
        ws_ov.append(["Untraced Amount (INR)", dossier["sections"]["11_untraced_amount"]["amount"]])

        ws_flow = wb.create_sheet("Fund Flow")
        ws_flow.append(["Txn ID", "Hop", "Sender", "Receiver", "Txn Amount (INR)", "Attributed (INR)", "Method", "Confidence", "Uncertain", "Timestamp"])
        for ev in dossier["sections"]["6_transaction_flow"]:
            ws_flow.append([
                ev["txn_id"], ev["hop"], ev["sender_account_id"], ev["receiver_account_id"],
                ev["txn_amount"], ev["attributed_amount"], ev["attribution_method"],
                ev["confidence_level"], str(ev["is_uncertain"]), ev["timestamp"],
            ])

        ws_rec = wb.create_sheet("Recovery & Observations")
        ws_rec.append(["Recovery Metric", "Amount (INR)"])
        for k, v in dossier["sections"]["12_recovery_status"]["totals"].items():
            ws_rec.append([k, v])
        ws_rec.append([])
        ws_rec.append(["Author", "Type", "Observation", "Timestamp"])
        for obs in dossier["sections"]["15_investigator_observations"]:
            ws_rec.append([obs["author"], obs["type"], obs["body"], obs["timestamp"]])

        out = io.BytesIO()
        wb.save(out)
        return (
            out.getvalue(),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            f"SUSHEVA_DOSSIER_{case_id}.xlsx",
        )

    if fmt_lower == "pdf":
        pdf_bytes = _render_pdf_dossier(dossier)
        return pdf_bytes, "application/pdf", f"SUSHEVA_DOSSIER_{case_id}.pdf"

    raise ValueError(f"Unsupported export format '{fmt}'. Choose pdf, csv, xlsx, or json.")
