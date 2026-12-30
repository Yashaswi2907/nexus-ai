"""Runtime configuration. Every value can be overridden by an environment variable."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

INSECURE_SECRET = "change-me-in-production-this-is-not-a-secret"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(".env", "../.env"), extra="ignore")

    environment: Literal["development", "test", "production"] = "development"
    log_level: str = "INFO"

    # --- data stores ---
    database_url: str = "postgresql+asyncpg://nexus:nexus@localhost:5432/nexus"
    db_pool_size: int = 10
    db_max_overflow: int = 10
    qdrant_url: str = "http://localhost:6333"  # ":memory:" or "path:/dir" run Qdrant embedded
    qdrant_api_key: str | None = None
    redis_url: str | None = None
    storage_dir: Path = Path("./storage")

    # --- security ---
    jwt_secret: str = INSECURE_SECRET
    access_token_minutes: int = 15
    refresh_token_days: int = 14
    cookie_secure: bool = False
    cors_origins: str = "http://localhost:3000"
    max_upload_mb: int = 25
    max_files_per_upload: int = 10
    rate_limit_enabled: bool = True
    rate_limit_auth_per_minute: int = 60  # sign-in and registration, per address
    rate_limit_account_per_minute: int = 8  # sign-in attempts for one email, from any address
    rate_limit_chat_per_minute: int = 30
    rate_limit_default_per_minute: int = 300

    # --- local models ---
    embedding_provider: Literal["sentence-transformers", "hashing"] = "sentence-transformers"
    embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"
    embedding_batch_size: int = 32
    reranker_provider: Literal["cross-encoder", "lexical"] = "cross-encoder"
    reranker_model: str = "cross-encoder/ms-marco-MiniLM-L-6-v2"
    model_device: str = "cpu"
    ollama_url: str = "http://localhost:11434"
    llm_model: str = "llama3.2:3b"
    llm_context_tokens: int = 8192
    llm_max_output_tokens: int = 700
    llm_timeout_seconds: float = 240
    # What to do when Ollama is unreachable: answer by quoting evidence, or fail.
    llm_fallback: Literal["extractive", "error"] = "extractive"

    # --- retrieval and agents ---
    retrieval_candidates: int = 24
    retrieval_top_k: int = 6
    rrf_k: int = 60
    min_relevance: float = 0.08
    max_retrieval_retries: int = 1
    max_generation_retries: int = 1
    context_char_budget: int = 9000
    history_turns: int = 6

    # --- ingestion ---
    run_worker_in_api: bool = True
    chunk_target_chars: int = 900
    chunk_max_chars: int = 1300
    max_pages: int = 2000

    # --- observability ---
    otel_exporter_otlp_endpoint: str | None = None
    # Used only for the *estimated* cost of local inference shown in Evaluations.
    inference_watts: float = Field(45, description="Assumed power draw while generating")
    electricity_price_per_kwh: float = 0.15

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @model_validator(mode="after")
    def refuse_insecure_production(self):
        if self.environment == "production":
            if self.jwt_secret == INSECURE_SECRET or len(self.jwt_secret) < 32:
                raise ValueError("JWT_SECRET must be a unique value of at least 32 characters in production")
            if "*" in self.cors_origins:
                raise ValueError("CORS_ORIGINS may not contain a wildcard in production")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
