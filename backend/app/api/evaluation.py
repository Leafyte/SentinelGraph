from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from app.db.session import get_db
from app.security import require_admin
from app.db.models import EvaluationMetricRecord
from app.schemas.eval import EvaluationMetricsResponse, EvaluationTriggerRequest
from app.utils.evaluation_runner import evaluation_runner

router = APIRouter(prefix="/evaluation", tags=["Evaluation"])


@router.get("/latest", response_model=EvaluationMetricsResponse)
def get_latest_evaluation(db: Session = Depends(get_db)):
    record = db.query(EvaluationMetricRecord).order_by(EvaluationMetricRecord.timestamp.desc()).first()
    if not record:
        # Run a benchmark if none exists
        res = evaluation_runner.run_benchmark_evaluation(db, split_type="TEST", seed=42, max_cases=64)
        record = db.query(EvaluationMetricRecord).filter(EvaluationMetricRecord.run_id == res["run_id"]).first()

    return record


@router.get("/history", response_model=List[EvaluationMetricsResponse])
def get_evaluation_history(
    limit: int = Query(default=10, ge=1, le=50),
    db: Session = Depends(get_db)
):
    return db.query(EvaluationMetricRecord).order_by(EvaluationMetricRecord.timestamp.desc()).limit(limit).all()


@router.post("/run", response_model=EvaluationMetricsResponse, dependencies=[Depends(require_admin)])
def trigger_evaluation(
    req: EvaluationTriggerRequest,
    db: Session = Depends(get_db)
):
    """
    Runs the staged evaluation on held-out alerts: detection precision, filing decision quality
    (precision / recall / F1 / ROC-AUC / alert reduction / hard negatives) and fact-check robustness.
    """
    res = evaluation_runner.run_benchmark_evaluation(db, split_type=req.split_type, seed=req.seed,
                                                     max_cases=req.max_cases)
    record = db.query(EvaluationMetricRecord).filter(EvaluationMetricRecord.run_id == res["run_id"]).first()
    return record


@router.post("/ablation", dependencies=[Depends(require_admin)])
def trigger_ablation_evaluation(
    split_type: str = Query(default="TEST"),
    seed: int = Query(default=42),
    max_cases: int = Query(default=60, ge=5, le=200),
    db: Session = Depends(get_db),
):
    """
    Phase 9: Runs the 4-stage ablation on the exact same held-out alerts:
      1. Rules only
      2. ML detection + ML filing, no LLM
      3. Full AI (ML + LLM)
      4. Full AI + deterministic fact-checker gate
    """
    return evaluation_runner.run_ablation_evaluation(
        db,
        split_type=split_type,
        seed=seed,
        max_cases=max_cases,
    )
