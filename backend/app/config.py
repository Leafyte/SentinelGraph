import ipaddress
import os
from urllib.parse import urlparse
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import Any, Optional


def is_private_or_local_url(url: Optional[str]) -> bool:
    """True when `url` targets localhost or a private/loopback RFC1918 network."""
    if not url or not url.strip():
        return False
    try:
        parsed = urlparse(url.strip())
        host = (parsed.hostname or "").strip().lower()
    except ValueError:
        return False
    if not host:
        return False
    if host in {"localhost", "127.0.0.1", "::1"} or host.endswith(".local") or host.endswith(".internal"):
        return True
    try:
        ip = ipaddress.ip_address(host)
        return ip.is_loopback or ip.is_private or ip.is_link_local
    except ValueError:
        return False


_CONFIG_DIR = os.path.dirname(os.path.abspath(__file__))
_BACKEND_DIR = os.path.dirname(_CONFIG_DIR)
_REPO_ROOT = os.path.dirname(_BACKEND_DIR)


class Settings(BaseSettings):
    PROJECT_NAME: str = "SentinelGraph"
    VERSION: str = "1.0.0"
    API_PREFIX: str = "/api"
    
    # Environment
    ENVIRONMENT: str = "development"
    DEBUG: bool = True
    
    # Provider-Agnostic LLM Configuration
    # Supported providers: groq | openai_compatible | anthropic | mock
    LLM_PROVIDER: Optional[str] = None
    LLM_API_KEY: Optional[str] = None
    LLM_MODEL: Optional[str] = None
    LLM_BASE_URL: Optional[str] = None  # e.g. http://localhost:11434/v1 for Ollama / vLLM / LM Studio
    LLM_TIMEOUT_S: float = 30.0
    LLM_MAX_RETRIES: int = 2
    LLM_MAX_TOKENS: int = 2048
    LLM_TEMPERATURE: float = 0.1
    # None = auto (mask PII for external providers; skip only for openai_compatible on localhost/private network)
    LLM_MASK_PII: Optional[bool] = None
    LLM_CACHE_ENABLED: bool = True

    @field_validator("LLM_MASK_PII", mode="before")
    @classmethod
    def _empty_str_to_none(cls, v: Any) -> Any:
        if isinstance(v, str) and not v.strip():
            return None
        return v

    # Legacy Groq settings (preserved for backward compatibility)
    GROQ_API_KEY: Optional[str] = None
    GROQ_MODEL: str = "llama-3.3-70b-versatile"
    USE_MOCK_LLM: bool = False  # Automatically defaults to mock if no provider/key is configured
    
    # Database Configuration
    # Supports Postgres in Docker/Production and SQLite fallback for instant zero-dependency local runs
    DATABASE_URL: str = "sqlite:///./sentinelgraph.db"
    
    # Deterministic Risk Score Thresholds
    RISK_BAND_LOW_MAX: int = 30
    RISK_BAND_MEDIUM_MAX: int = 60
    RISK_BAND_HIGH_MAX: int = 80
    RISK_BAND_CRITICAL_MAX: int = 100
    
    # Decision Policy Thresholds (calibrated against synthetic dataset risk distribution)
    DECISION_ALLOW_MAX: int = 30
    DECISION_REVIEW_MAX: int = 70
    DECISION_BLOCK_MIN: int = 71
    
    # Seed demo data in a background thread on startup (the port opens immediately).
    SEED_IN_BACKGROUND: bool = True

    # Security
    # When set, destructive or expensive endpoints (replace the dataset, run an evaluation)
    # require the header `X-Admin-Token: <value>`. Leave unset only for local development.
    ADMIN_TOKEN: Optional[str] = None
    # Comma-separated list of browser origins allowed to call the API ("*" = any, no credentials).
    ALLOWED_ORIGINS: str = "*"

    # Investigation parameters
    MAX_INVESTIGATION_LOOPS: int = 2
    EVIDENCE_CONFIDENCE_THRESHOLD: float = 0.65

    # Platform Governance & Evidence Vault
    EVIDENCE_STORAGE_DIR: str = "./evidence_vault"
    MAX_UPLOAD_MB: int = 15
    RATE_LIMIT_PER_MINUTE: int = 600
    ENABLE_RATE_LIMIT: bool = True
    
    model_config = SettingsConfigDict(
        env_file=(
            os.path.join(_REPO_ROOT, ".env"),
            os.path.join(_BACKEND_DIR, ".env"),
            ".env",
        ),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def effective_llm_provider(self) -> str:
        if self.USE_MOCK_LLM:
            return "mock"
        if self.LLM_PROVIDER and self.LLM_PROVIDER.strip():
            prov = self.LLM_PROVIDER.strip().lower()
            if prov in {"groq", "openai_compatible", "anthropic", "mock"}:
                return prov
            return "mock"
        # Backward compatibility: if legacy GROQ_API_KEY or LLM_API_KEY is supplied, default to groq
        key = (self.LLM_API_KEY or self.GROQ_API_KEY or "").strip()
        if key and not key.startswith("gsk_placeholder"):
            return "groq"
        return "mock"

    @property
    def effective_llm_api_key(self) -> Optional[str]:
        raw = (self.LLM_API_KEY or self.GROQ_API_KEY or "").strip()
        if not raw or raw.startswith("gsk_placeholder"):
            return None
        return raw

    @property
    def effective_llm_model(self) -> str:
        if self.LLM_MODEL and self.LLM_MODEL.strip():
            return self.LLM_MODEL.strip()
        prov = self.effective_llm_provider
        if prov == "groq":
            return self.GROQ_MODEL
        if prov == "anthropic":
            return "claude-3-5-sonnet-latest"
        if prov == "openai_compatible":
            return "llama3.1"
        return "mock-deterministic"

    @property
    def should_mask_pii(self) -> bool:
        if self.LLM_MASK_PII is not None:
            return bool(self.LLM_MASK_PII)
        if self.effective_llm_provider == "openai_compatible" and is_private_or_local_url(self.LLM_BASE_URL):
            return False
        return True

    @property
    def is_mock_llm(self) -> bool:
        prov = self.effective_llm_provider
        if prov == "mock":
            return True
        if prov == "openai_compatible":
            # Local/private servers (e.g. Ollama) often do not require an API key, only a base URL.
            return not (self.LLM_BASE_URL and self.LLM_BASE_URL.strip())
        return not self.effective_llm_api_key


settings = Settings()
