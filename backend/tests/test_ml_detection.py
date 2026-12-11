"""Phase 4 tests: Per-account graph features, supervised ML detection model,
fixed-seed reproducibility, held-out evaluation metrics, and top-5 SHAP explanations.
"""
from app.db.models import Account
from app.db.session import SessionLocal, init_db
from app.services.data_generator import SyntheticAMLDataGenerator
from app.services.graph_store import graph_store
from app.services.ml_models import AMLModelRegistry, FEATURE_NAMES


def test_graph_features_and_reproducible_supervised_model_with_shap():
    init_db()
    db = SessionLocal()
    try:
        # Ensure dataset has both positive & negative accounts for training
        pos_cnt = db.query(Account).filter(Account.fraud_role.isnot(None)).count()
        if pos_cnt < 5:
            SyntheticAMLDataGenerator(seed=42).generate_and_seed_database(db, num_customers=120, num_transactions=1200)

        gfeats = graph_store.compute_account_graph_features(db)
        assert len(gfeats) > 0
        sample_gf = next(iter(gfeats.values()))
        for key in ("in_degree", "out_degree", "first_time_payer_share", "pass_through_ratio", "two_hop_reach", "pagerank", "community_size"):
            assert key in sample_gf

        # Train twice with identical fixed seed -> identical held-out metrics & predictions
        reg1 = AMLModelRegistry()
        meta1 = reg1.train_detection_model(db, seed=42, include_analyst_feedback=False, save=True)
        reg2 = AMLModelRegistry()
        meta2 = reg2.train_detection_model(db, seed=42, include_analyst_feedback=False, save=False)

        assert meta1["status"] == "TRAINED"
        assert meta1["feature_names"] == FEATURE_NAMES
        assert meta1["held_out_metrics"] == meta2["held_out_metrics"]
        assert meta1["train_samples"] > 0 and meta1["test_samples"] > 0

        acc_id = db.query(Account).filter(~Account.account_id.like("ACC_DV_%")).first().account_id
        pred1 = reg1.predict_account(db, acc_id, seed=42)
        pred2 = reg2.predict_account(db, acc_id, seed=42)
        assert pred1["available"] is True
        assert pred1["probability"] == pred2["probability"]
        assert len(pred1["top_reasons"]) == 5
        assert all("plain_english" in r and "shap_value" in r for r in pred1["top_reasons"])
    finally:
        db.close()
