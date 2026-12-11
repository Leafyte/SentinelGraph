import datetime
from fastapi import APIRouter
from app.config import settings
from app.services.seed import seed_state

router = APIRouter(tags=["Health"])


@router.get("/health")
def get_health():
    prov = settings.effective_llm_provider
    return {
        "status": "healthy",
        "service": settings.PROJECT_NAME,
        "version": settings.VERSION,
        "environment": settings.ENVIRONMENT,
        "llm_mode": "mock_offline" if settings.is_mock_llm else f"live_{prov}",
        "llm_provider": prov,
        "llm_model": settings.effective_llm_model,
        "llm_mask_pii": settings.should_mask_pii,
        "groq_model": settings.GROQ_MODEL,
        "data_ready": seed_state["ready"],
        "data_stage": seed_state["stage"],
        "timestamp": datetime.datetime.utcnow().isoformat()
    }
