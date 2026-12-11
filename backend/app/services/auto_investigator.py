"""Background Auto-Investigation Queue.

Automatically investigates new PENDING / TRIAGED alerts in the background with a strict
concurrency limit so LLM rate limits are respected and the Cases inbox only displays
AI-completed cases ready for human Approve / Disagree sign-off.
"""

from __future__ import annotations

import datetime
import logging
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.db.models import Alert, InvestigationCase
from app.db.session import get_db_context

logger = logging.getLogger("SentinelGraph.AutoInvestigator")


class AutoInvestigatorQueue:
    """Thread-pool backed background job queue with a concurrency cap."""

    def __init__(self, max_workers: int = 2):
        self.max_workers = max(1, int(max_workers))
        self._executor = ThreadPoolExecutor(
            max_workers=self.max_workers,
            thread_name_prefix="auto-investigate",
        )
        self._lock = threading.Lock()
        self._active_alerts: set[str] = set()
        self._jobs: Dict[str, Dict[str, Any]] = {}

    def _run_job(self, job_id: str, alert_id: str, planner_mode: str = "adaptive") -> Dict[str, Any]:
        from app.agents.workflow import execute_investigation_case

        started_at = datetime.datetime.utcnow().isoformat()
        with self._lock:
            if job_id in self._jobs:
                self._jobs[job_id]["status"] = "RUNNING"
                self._jobs[job_id]["started_at"] = started_at

        case_id = f"CASE_{uuid.uuid4().hex[:8].upper()}"
        try:
            execute_investigation_case(
                case_id=case_id,
                alert_id=alert_id,
                planner_mode=planner_mode,
            )
            with self._lock:
                self._jobs[job_id]["status"] = "COMPLETED"
                self._jobs[job_id]["case_id"] = case_id
                self._jobs[job_id]["completed_at"] = datetime.datetime.utcnow().isoformat()
            return {"job_id": job_id, "alert_id": alert_id, "case_id": case_id, "status": "COMPLETED"}
        except Exception as exc:
            logger.warning("Auto-investigation failed for alert %s: %s", alert_id, exc)
            with self._lock:
                self._jobs[job_id]["status"] = "FAILED"
                self._jobs[job_id]["error"] = str(exc)
                self._jobs[job_id]["completed_at"] = datetime.datetime.utcnow().isoformat()
            return {"job_id": job_id, "alert_id": alert_id, "status": "FAILED", "error": str(exc)}
        finally:
            with self._lock:
                self._active_alerts.discard(alert_id)

    def enqueue_alert(
        self,
        alert_id: str,
        planner_mode: str = "adaptive",
        db: Optional[Session] = None,
    ) -> Optional[Dict[str, Any]]:
        """Enqueue a single alert if it is not already active or already investigated."""
        if db is not None:
            existing = (
                db.query(InvestigationCase)
                .filter(
                    InvestigationCase.alert_id == alert_id,
                    InvestigationCase.status == "COMPLETED",
                )
                .first()
            )
            if existing:
                return None

        with self._lock:
            if alert_id in self._active_alerts:
                return None
            self._active_alerts.add(alert_id)
            job_id = f"JOB_{uuid.uuid4().hex[:8].upper()}"
            job = {
                "job_id": job_id,
                "alert_id": alert_id,
                "planner_mode": planner_mode,
                "status": "QUEUED",
                "case_id": None,
                "error": None,
                "enqueued_at": datetime.datetime.utcnow().isoformat(),
                "started_at": None,
                "completed_at": None,
            }
            self._jobs[job_id] = job
            future = self._executor.submit(self._run_job, job_id, alert_id, planner_mode)
            job["_future"] = future
            return {k: v for k, v in job.items() if k != "_future"}

    def enqueue_uninvestigated_alerts(
        self,
        db: Session,
        limit: int = 5,
        planner_mode: str = "adaptive",
    ) -> List[Dict[str, Any]]:
        """Find highest-priority PENDING/TRIAGED alerts without a completed case and enqueue them."""
        investigated_ids = {
            row[0]
            for row in db.query(InvestigationCase.alert_id)
            .filter(InvestigationCase.alert_id.isnot(None))
            .all()
        }
        candidates = (
            db.query(Alert)
            .filter(Alert.status.in_(["PENDING", "TRIAGED"]))
            .order_by(Alert.priority_rank.asc(), Alert.created_at.desc())
            .limit(max(1, min(limit * 3, 50)))
            .all()
        )
        enqueued: List[Dict[str, Any]] = []
        for alt in candidates:
            if len(enqueued) >= limit:
                break
            if alt.alert_id in investigated_ids:
                continue
            job = self.enqueue_alert(alt.alert_id, planner_mode=planner_mode)
            if job:
                enqueued.append(job)
        return enqueued

    def wait_for_all(self, timeout: float = 60.0) -> None:
        """Wait for all currently submitted jobs (primarily for tests)."""
        with self._lock:
            futures = [j.get("_future") for j in self._jobs.values() if j.get("_future") is not None]
        for fut in futures:
            fut.result(timeout=timeout)

    def get_status(self) -> Dict[str, Any]:
        with self._lock:
            jobs_clean = [
                {k: v for k, v in j.items() if k != "_future"}
                for j in self._jobs.values()
            ]
        counts = {"QUEUED": 0, "RUNNING": 0, "COMPLETED": 0, "FAILED": 0}
        for j in jobs_clean:
            st = j.get("status", "QUEUED")
            counts[st] = counts.get(st, 0) + 1
        recent = sorted(jobs_clean, key=lambda x: x.get("enqueued_at") or "", reverse=True)[:20]
        return {
            "concurrency_limit": self.max_workers,
            "queued": counts["QUEUED"],
            "running": counts["RUNNING"],
            "completed": counts["COMPLETED"],
            "failed": counts["FAILED"],
            "active_total": counts["QUEUED"] + counts["RUNNING"],
            "recent_jobs": recent,
        }


auto_investigator = AutoInvestigatorQueue(max_workers=2)
