import datetime
from typing import List, Dict, Any
from sqlalchemy.orm import Session
from app.db.models import Alert, Customer, Account, Transaction
from app.services.ml_models import aml_model_registry


class AlertTriageService:
    """
    Phase 5: ML-Ranked Alert Prioritization & Triage Service.
    - Ranks alerts by predicted ML probability of "should file" (with rule fallback)
    - Retrains from analyst Approve / Disagree feedback (`InvestigatorFeedback`)
    """

    def retrain_from_feedback(self, db: Session, seed: int = 42) -> Dict[str, Any]:
        """Retrain the supervised triage/filing model incorporating analyst Approve/Disagree feedback."""
        return aml_model_registry.train_detection_model(
            db, seed=seed, include_analyst_feedback=True, save=True
        )

    def prioritize_alerts(self, db: Session, limit: int = 100) -> List[Alert]:
        alerts = db.query(Alert).filter(Alert.status == "PENDING").all()
        if not alerts:
            return []

        cust_tier_map = {c.customer_id: c.risk_tier for c in db.query(Customer).all()}
        acc_cust_map = {a.account_id: a.customer_id for a in db.query(Account).all()}

        # Predict ML "should file" probability per account (falls back cleanly if model unavailable)
        try:
            ml_preds = aml_model_registry.predict_all_accounts(db)
        except Exception:
            ml_preds = {}

        txn_sender_cache: Dict[str, str] = {}

        def _subject_account(alt: Alert) -> str:
            if alt.entity_type == "TRANSACTION":
                if alt.entity_id not in txn_sender_cache:
                    t = db.query(Transaction.sender_account_id).filter(Transaction.txn_id == alt.entity_id).first()
                    txn_sender_cache[alt.entity_id] = t[0] if t else alt.entity_id
                return txn_sender_cache[alt.entity_id]
            return alt.entity_id

        scored_alerts = []
        for alt in alerts:
            cust_id = alt.features_json.get("customer_id") if alt.features_json else None
            subj = _subject_account(alt)
            if not cust_id and alt.entity_type == "ACCOUNT":
                cust_id = acc_cust_map.get(alt.entity_id)

            cust_tier = cust_tier_map.get(cust_id, "MEDIUM")
            tier_multiplier = 1.3 if cust_tier == "HIGH" else (1.0 if cust_tier == "MEDIUM" else 0.8)
            severity_weight = {"CRITICAL": 1.4, "HIGH": 1.2, "MEDIUM": 1.0, "LOW": 0.7}.get(alt.severity, 1.0)
            rule_score = alt.raw_score * tier_multiplier * severity_weight

            ml_info = ml_preds.get(subj)
            feats = dict(alt.features_json or {})
            if ml_info:
                ml_prob = float(ml_info["probability"])
                # Primary sort key: ML probability of "should file", with rule score as tie-breaker
                priority_score = ml_prob * 100.0 + (rule_score * 0.05)
                feats["ml_triage_prob"] = round(ml_prob, 4)
                feats["triage_mode"] = "ml"
            else:
                priority_score = rule_score
                feats["triage_mode"] = "fallback"
            alt.features_json = feats
            scored_alerts.append((priority_score, alt))

        scored_alerts.sort(key=lambda x: x[0], reverse=True)

        for rank, (_score, alt) in enumerate(scored_alerts, 1):
            alt.priority_rank = rank
            alt.status = "TRIAGED"
            alt.triaged_at = datetime.datetime.utcnow()

        db.commit()
        return [alt for _, alt in scored_alerts[:limit]]


alert_triage_service = AlertTriageService()
