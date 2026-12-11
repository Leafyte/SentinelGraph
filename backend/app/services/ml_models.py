"""
Phase 4 & 5: Supervised AML Detection, Filing & Triage ML Models + SHAP Attributions.

Trains a reproducible Gradient Boosted Decision Tree model (uses LightGBM when installed,
otherwise scikit-learn GradientBoostingClassifier with fixed seed) on per-account features:
  * India AML rule signals (PAN structuring, UPI mule chain, velocity, pass-through, fan-in/out)
  * NetworkX graph features (in/out degree, first-time-payer share, pass-through ratio,
    2-hop reach, PageRank, community size)
  * Unsupervised anomaly scores (Isolation Forest + LOF)
  * Account context (transaction count, log volume, business account flag, account age)

Strict train/test split separation:
  * Accounts are deterministically partitioned by hash into TRAIN (70%) and TEST (30%).
  * Model trains ONLY on TRAIN accounts (using `Account.fraud_role` as label during training).
  * Metrics (`precision`, `recall`, `f1`, `roc_auc`) are measured on held-out TEST accounts.
  * Artifacts are saved with model version and training metrics.
  * `explain_top_reasons()` produces exact additive per-feature SHAP contributions (via `shap`
    if installed, or exact Saabas tree-path decomposition across every GBDT tree) rendered in
    plain English.
"""
from __future__ import annotations

import datetime
import json
import math
import os
import pickle
import zlib
from collections import defaultdict
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from sklearn.ensemble import GradientBoostingClassifier, IsolationForest
from sklearn.metrics import f1_score, precision_score, recall_score, roc_auc_score
from sklearn.neighbors import LocalOutlierFactor
from sqlalchemy.orm import Session

from app.db.models import Account, InvestigatorFeedback, Transaction
from app.services.graph_store import graph_store

MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "model_artifacts")
DETECTION_MODEL_VERSION = "aml_gbdt_v1"

FEATURE_NAMES: List[str] = [
    "pan_structuring_count",
    "upi_mule_signal",
    "velocity_15m_peak",
    "pass_through_fast_count",
    "fan_in_24h_max",
    "fan_out_24h_max",
    "in_degree",
    "out_degree",
    "first_time_payer_share",
    "pass_through_ratio",
    "two_hop_reach",
    "pagerank",
    "community_size",
    "isolation_forest_score",
    "lof_score",
    "txn_count",
    "log_total_volume",
    "is_business_account",
    "account_age_days",
]

FEATURE_PLAIN_ENGLISH: Dict[str, str] = {
    "pan_structuring_count": "Cash deposits clustered just below the ₹50,000 PAN threshold",
    "upi_mule_signal": "Multiple UPI payers followed by rapid outbound drain",
    "velocity_15m_peak": "Short-window 15-minute transaction burst",
    "pass_through_fast_count": "Rapid inbound-to-outbound pass-through sequences",
    "fan_in_24h_max": "24-hour fan-in aggregation from many distinct senders",
    "fan_out_24h_max": "24-hour fan-out dispersion to many beneficiaries",
    "in_degree": "Number of distinct incoming counterparty accounts",
    "out_degree": "Number of distinct outgoing counterparty accounts",
    "first_time_payer_share": "Share of incoming credits from first-time / one-off payers",
    "pass_through_ratio": "Ratio of outbound volume to inbound volume",
    "two_hop_reach": "Size of 2-hop counterparty neighborhood",
    "pagerank": "Network centrality (PageRank) in the money-flow graph",
    "community_size": "Size of connected transaction cluster",
    "isolation_forest_score": "Isolation Forest statistical anomaly score",
    "lof_score": "Local Outlier Factor density anomaly score",
    "txn_count": "Total observed transaction activity",
    "log_total_volume": "Log-scaled transaction volume",
    "is_business_account": "Business vs personal account type",
    "account_age_days": "Account age (recently opened vs established)",
}


def account_split(account_id: str, train_ratio: float = 0.7) -> str:
    """Deterministic account-level split so TRAIN and TEST never leak across accounts."""
    h = zlib.crc32(account_id.encode("utf-8")) % 100
    return "TRAIN" if h < int(train_ratio * 100) else "TEST"


def extract_account_feature_table(db: Session, seed: int = 42) -> Tuple[List[str], np.ndarray, np.ndarray, Dict[str, Dict[str, float]]]:
    """Compute per-account feature vectors combining India rules, graph features, IF, and LOF.
    Returns `(account_ids, X, y_labels, feature_dicts)`.
    Note: `y_labels` (`fraud_role is not None`) is returned ONLY for supervised training & evaluation;
    inference never reads `y_labels` or `fraud_role`.
    """
    accounts = db.query(Account).filter(~Account.account_id.like("ACC_DV_%")).order_by(Account.account_id.asc()).all()
    if not accounts:
        return [], np.zeros((0, len(FEATURE_NAMES))), np.zeros((0,), dtype=int), {}

    txns = (
        db.query(Transaction)
        .filter((Transaction.source_dataset.is_(None)) | (Transaction.source_dataset != "DETECT_VALIDATION_V1"))
        .order_by(Transaction.timestamp.asc())
        .all()
    )
    graph_feats = graph_store.compute_account_graph_features(db)

    in_by_acc: Dict[str, List[Transaction]] = defaultdict(list)
    out_by_acc: Dict[str, List[Transaction]] = defaultdict(list)
    for t in txns:
        if t.sender_account_id == t.receiver_account_id:
            continue
        in_by_acc[t.receiver_account_id].append(t)
        out_by_acc[t.sender_account_id].append(t)

    now = txns[-1].timestamp if txns else datetime.datetime.utcnow()
    raw_rows: List[Dict[str, float]] = []
    acc_ids: List[str] = []
    labels: List[int] = []

    for acc in accounts:
        aid = acc.account_id
        ins = in_by_acc.get(aid, [])
        outs = out_by_acc.get(aid, [])
        all_t = ins + outs

        # India Rule 1: PAN structuring count (₹45k–₹50k cash deposits)
        pan_cnt = sum(1 for t in ins if t.txn_type == "CASH_DEPOSIT" and 45000.0 <= t.amount < 50000.0)

        # India Rule 2: 15-min velocity peak
        vel_peak = 0
        if outs:
            left = 0
            for right, ot in enumerate(outs):
                while (ot.timestamp - outs[left].timestamp).total_seconds() > 900:
                    left += 1
                vel_peak = max(vel_peak, right - left + 1)

        # India Rule 3: Fast pass-through (< 2h, >= 80% of credit) & UPI mule signal
        fast_pt = 0
        upi_in_senders = set()
        upi_in_vol = 0.0
        for it in ins:
            if it.txn_type == "UPI" or it.channel == "UPI":
                upi_in_senders.add(it.sender_account_id)
                upi_in_vol += float(it.amount)
            for ot in outs:
                dt = (ot.timestamp - it.timestamp).total_seconds()
                if 0 < dt <= 7200 and ot.amount >= 0.80 * it.amount:
                    fast_pt += 1
                    break
        upi_out_vol = sum(float(t.amount) for t in outs if t.txn_type == "UPI" or t.channel == "UPI")
        upi_mule_sig = 1.0 if (len(upi_in_senders) >= 4 and upi_in_vol > 0 and (upi_out_vol / upi_in_vol) >= 0.70) else 0.0

        # India Rule 4: 24h fan-in / fan-out max distinct counterparties
        fan_in_max = 0
        if ins:
            left = 0
            for right, it in enumerate(ins):
                while (it.timestamp - ins[left].timestamp).total_seconds() > 86400:
                    left += 1
                fan_in_max = max(fan_in_max, len({x.sender_account_id for x in ins[left : right + 1]}))

        fan_out_max = 0
        if outs:
            left = 0
            for right, ot in enumerate(outs):
                while (ot.timestamp - outs[left].timestamp).total_seconds() > 86400:
                    left += 1
                fan_out_max = max(fan_out_max, len({x.receiver_account_id for x in outs[left : right + 1]}))

        gf = graph_feats.get(aid, {})
        tot_vol = sum(float(t.amount) for t in all_t)
        age_days = max(0.0, (now - acc.opened_at).total_seconds() / 86400.0) if acc.opened_at else 180.0

        row = {
            "pan_structuring_count": float(pan_cnt),
            "upi_mule_signal": upi_mule_sig,
            "velocity_15m_peak": float(vel_peak),
            "pass_through_fast_count": float(fast_pt),
            "fan_in_24h_max": float(fan_in_max),
            "fan_out_24h_max": float(fan_out_max),
            "in_degree": gf.get("in_degree", 0.0),
            "out_degree": gf.get("out_degree", 0.0),
            "first_time_payer_share": gf.get("first_time_payer_share", 0.0),
            "pass_through_ratio": gf.get("pass_through_ratio", 0.0),
            "two_hop_reach": gf.get("two_hop_reach", 0.0),
            "pagerank": gf.get("pagerank", 0.0),
            "community_size": gf.get("community_size", 1.0),
            "isolation_forest_score": 0.0,
            "lof_score": 0.0,
            "txn_count": float(len(all_t)),
            "log_total_volume": math.log1p(max(0.0, tot_vol)),
            "is_business_account": 1.0 if (acc.account_type or "").upper() == "BUSINESS" else 0.0,
            "account_age_days": round(age_days, 1),
        }
        acc_ids.append(aid)
        raw_rows.append(row)
        labels.append(1 if acc.fraud_role is not None else 0)

    # Compute unsupervised Isolation Forest + LOF scores as additional input features
    base_cols = [f for f in FEATURE_NAMES if f not in {"isolation_forest_score", "lof_score"}]
    X_unsup = np.array([[r[c] for c in base_cols] for r in raw_rows], dtype=float)

    if len(raw_rows) >= 12:
        iso = IsolationForest(n_estimators=80, contamination=0.08, random_state=seed)
        iso.fit(X_unsup)
        iso_scores = -iso.decision_function(X_unsup)  # higher = more anomalous

        n_nb = min(15, max(2, len(raw_rows) - 1))
        lof = LocalOutlierFactor(n_neighbors=n_nb)
        lof.fit_predict(X_unsup)
        lof_scores = -lof.negative_outlier_factor_  # higher = more anomalous
        for i, r in enumerate(raw_rows):
            r["isolation_forest_score"] = round(float(iso_scores[i]), 4)
            r["lof_score"] = round(float(lof_scores[i]), 4)

    X = np.array([[r[c] for c in FEATURE_NAMES] for r in raw_rows], dtype=float)
    y = np.array(labels, dtype=int)
    feat_map = {aid: row for aid, row in zip(acc_ids, raw_rows)}
    return acc_ids, X, y, feat_map


def _build_classifier(seed: int = 42):
    """Prefer LightGBM when available; fall back seamlessly to sklearn GradientBoostingClassifier."""
    try:
        import lightgbm as lgb  # type: ignore
        return lgb.LGBMClassifier(
            n_estimators=80,
            max_depth=4,
            learning_rate=0.08,
            random_state=seed,
            verbose=-1,
        ), "lightgbm"
    except ImportError:
        return GradientBoostingClassifier(
            n_estimators=80,
            max_depth=3,
            learning_rate=0.08,
            random_state=seed,
        ), "sklearn_gbdt"


def compute_shap_top_reasons(
    model: Any,
    x_row: np.ndarray,
    feature_names: List[str] = FEATURE_NAMES,
    top_k: int = 5,
) -> List[Dict[str, Any]]:
    """Compute per-feature SHAP / additive tree-path attributions and return top-k plain-English reasons."""
    x_2d = np.asarray(x_row, dtype=float).reshape(1, -1)
    contribs: Optional[np.ndarray] = None
    method = "tree_path_shap"

    # 1. Try native shap.TreeExplainer if installed
    try:
        import shap  # type: ignore
        explainer = shap.TreeExplainer(model)
        sv = explainer.shap_values(x_2d)
        if isinstance(sv, list):
            contribs = np.asarray(sv[-1][0], dtype=float)
        elif sv.ndim == 3:
            contribs = np.asarray(sv[0, :, -1], dtype=float)
        else:
            contribs = np.asarray(sv[0], dtype=float)
        method = "shap_tree_explainer"
    except Exception:
        contribs = None

    # 2. Exact Saabas tree-path additive decomposition for sklearn GradientBoostingClassifier
    if contribs is None and hasattr(model, "estimators_"):
        n_feat = x_2d.shape[1]
        phi = np.zeros(n_feat, dtype=float)
        lr = float(getattr(model, "learning_rate", 0.1))
        for stage in model.estimators_:
            tree = stage[0].tree_
            node = 0
            while tree.children_left[node] != -1:
                feat_idx = int(tree.feature[node])
                thresh = float(tree.threshold[node])
                parent_val = float(tree.value[node][0][0])
                nxt = int(tree.children_left[node]) if x_2d[0, feat_idx] <= thresh else int(tree.children_right[node])
                child_val = float(tree.value[nxt][0][0])
                phi[feat_idx] += lr * (child_val - parent_val)
                node = nxt
        contribs = phi
        method = "exact_gbdt_tree_path"

    if contribs is None:
        contribs = np.zeros(len(feature_names), dtype=float)
        method = "unavailable"

    ranked = sorted(
        range(len(feature_names)),
        key=lambda i: abs(float(contribs[i])),
        reverse=True,
    )[:top_k]

    reasons = []
    for idx in ranked:
        fname = feature_names[idx]
        val = float(x_2d[0, idx])
        shap_val = round(float(contribs[idx]), 4)
        direction = "increases_risk" if shap_val > 0 else ("reduces_risk" if shap_val < 0 else "neutral")
        label = FEATURE_PLAIN_ENGLISH.get(fname, fname.replace("_", " "))
        reasons.append({
            "feature": fname,
            "value": round(val, 4),
            "shap_value": shap_val,
            "direction": direction,
            "method": method,
            "plain_english": (
                f"{label} (observed={round(val, 2)}, "
                f"{'increases' if shap_val > 0 else 'reduces'} suspicion by {abs(shap_val):.3f})."
            ),
        })
    return reasons


class AMLModelRegistry:
    """Trains, persists, caches, and serves supervised AML detection / triage / filing models."""

    def __init__(self):
        self._model = None
        self._meta: Dict[str, Any] = {}
        self._feature_cache: Dict[str, Dict[str, float]] = {}

    def _artifact_paths(self) -> Tuple[str, str]:
        os.makedirs(MODEL_DIR, exist_ok=True)
        return (
            os.path.join(MODEL_DIR, f"{DETECTION_MODEL_VERSION}.pkl"),
            os.path.join(MODEL_DIR, f"{DETECTION_MODEL_VERSION}.meta.json"),
        )

    def train_detection_model(
        self,
        db: Session,
        seed: int = 42,
        include_analyst_feedback: bool = True,
        save: bool = True,
    ) -> Dict[str, Any]:
        """Train supervised detection/filing model on TRAIN split + optional analyst feedback; evaluate on held-out TEST."""
        acc_ids, X, y, feat_map = extract_account_feature_table(db, seed=seed)
        self._feature_cache = feat_map

        if len(acc_ids) < 10 or len(set(y.tolist())) < 2:
            self._model = None
            self._meta = {
                "version": DETECTION_MODEL_VERSION,
                "status": "INSUFFICIENT_LABELS",
                "trained_at": datetime.datetime.utcnow().isoformat() + "Z",
                "seed": seed,
            }
            return self._meta

        # Optional analyst Approve/Disagree feedback augmentation (weight adjustments on reviewed cases)
        feedback_used = 0
        sample_weights = np.ones(len(acc_ids), dtype=float)
        if include_analyst_feedback:
            fb_rows = db.query(InvestigatorFeedback).all()
            acc_to_idx = {aid: i for i, aid in enumerate(acc_ids)}
            for fb in fb_rows:
                case = fb.case
                if not case:
                    continue
                nar = case.sar_narrative_json or {}
                subj_accs = nar.get("subject_accounts") or []
                for sa in subj_accs:
                    if sa in acc_to_idx and account_split(sa) == "TRAIN":
                        idx = acc_to_idx[sa]
                        if fb.feedback_type in {"DISAGREE", "FALSE_POSITIVE"}:
                            y[idx] = 0 if fb.adjusted_decision == "ALLOW" else y[idx]
                            sample_weights[idx] = 2.0
                            feedback_used += 1
                        elif fb.feedback_type == "AGREE" and case.filing_decision == "FILE_STR":
                            sample_weights[idx] = 1.5
                            feedback_used += 1

        train_mask = np.array([account_split(aid) == "TRAIN" for aid in acc_ids])
        test_mask = ~train_mask
        # Fallback if all positives happened to land in one split on tiny test datasets
        if train_mask.sum() < 4 or test_mask.sum() < 2 or len(set(y[train_mask].tolist())) < 2:
            split_at = max(2, int(len(acc_ids) * 0.7))
            train_mask = np.zeros(len(acc_ids), dtype=bool)
            train_mask[:split_at] = True
            test_mask = ~train_mask

        clf, backend_name = _build_classifier(seed=seed)
        clf.fit(X[train_mask], y[train_mask], sample_weight=sample_weights[train_mask])

        # Held-out evaluation
        y_test = y[test_mask]
        probs_test = clf.predict_proba(X[test_mask])[:, 1]
        preds_test = (probs_test >= 0.5).astype(int)

        prec = float(precision_score(y_test, preds_test, zero_division=0))
        rec = float(recall_score(y_test, preds_test, zero_division=0))
        f1 = float(f1_score(y_test, preds_test, zero_division=0))
        try:
            auc = float(roc_auc_score(y_test, probs_test)) if len(set(y_test.tolist())) > 1 else 0.0
        except ValueError:
            auc = 0.0

        meta = {
            "version": DETECTION_MODEL_VERSION,
            "backend": backend_name,
            "status": "TRAINED",
            "seed": seed,
            "trained_at": datetime.datetime.utcnow().isoformat() + "Z",
            "feature_names": FEATURE_NAMES,
            "train_samples": int(train_mask.sum()),
            "test_samples": int(test_mask.sum()),
            "train_positives": int(y[train_mask].sum()),
            "test_positives": int(y_test.sum()),
            "feedback_records_used": feedback_used,
            "held_out_metrics": {
                "precision": round(prec, 4),
                "recall": round(rec, 4),
                "f1": round(f1, 4),
                "roc_auc": round(auc, 4),
            },
        }
        self._model = clf
        self._meta = meta

        if save:
            pkl_path, meta_path = self._artifact_paths()
            with open(pkl_path, "wb") as fh:
                pickle.dump(clf, fh)
            with open(meta_path, "w", encoding="utf-8") as fh:
                json.dump(meta, fh, indent=2)

        return meta

    def ensure_trained(self, db: Session, seed: int = 42) -> bool:
        if self._model is not None:
            return True
        pkl_path, meta_path = self._artifact_paths()
        if os.path.exists(pkl_path) and os.path.exists(meta_path):
            try:
                with open(pkl_path, "rb") as fh:
                    self._model = pickle.load(fh)
                with open(meta_path, "r", encoding="utf-8") as fh:
                    self._meta = json.load(fh)
                return True
            except Exception:
                self._model = None
        res = self.train_detection_model(db, seed=seed, save=True)
        return res.get("status") == "TRAINED"

    def predict_account(self, db: Session, account_id: str, seed: int = 42) -> Dict[str, Any]:
        """Return ML suspicion probability (0..1) + top-5 SHAP explanations for one account."""
        ready = self.ensure_trained(db, seed=seed)
        if account_id not in self._feature_cache:
            _, _, _, feat_map = extract_account_feature_table(db, seed=seed)
            self._feature_cache = feat_map

        row = self._feature_cache.get(account_id)
        if not ready or self._model is None or row is None:
            return {
                "available": False,
                "mode": "fallback",
                "probability": 0.0,
                "score_0_100": 0.0,
                "model_version": DETECTION_MODEL_VERSION,
                "top_reasons": [],
            }

        x_vec = np.array([row[c] for c in FEATURE_NAMES], dtype=float)
        prob = float(self._model.predict_proba(x_vec.reshape(1, -1))[0, 1])
        top_reasons = compute_shap_top_reasons(self._model, x_vec, FEATURE_NAMES, top_k=5)
        return {
            "available": True,
            "mode": f"ml:{self._meta.get('backend', 'gbdt')}",
            "probability": round(prob, 4),
            "score_0_100": round(prob * 100.0, 1),
            "model_version": self._meta.get("version", DETECTION_MODEL_VERSION),
            "held_out_metrics": self._meta.get("held_out_metrics", {}),
            "top_reasons": top_reasons,
            "features": row,
        }

    def predict_all_accounts(self, db: Session, seed: int = 42) -> Dict[str, Dict[str, Any]]:
        ready = self.ensure_trained(db, seed=seed)
        acc_ids, X, _, feat_map = extract_account_feature_table(db, seed=seed)
        self._feature_cache = feat_map
        if not ready or self._model is None or len(acc_ids) == 0:
            return {}
        probs = self._model.predict_proba(X)[:, 1]
        out = {}
        for aid, p in zip(acc_ids, probs):
            out[aid] = {
                "probability": round(float(p), 4),
                "score_0_100": round(float(p) * 100.0, 1),
                "model_version": self._meta.get("version", DETECTION_MODEL_VERSION),
            }
        return out

    @property
    def metadata(self) -> Dict[str, Any]:
        return dict(self._meta)


aml_model_registry = AMLModelRegistry()
