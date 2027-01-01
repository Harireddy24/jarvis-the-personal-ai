"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Centralized settings validated via Pydantic."""

    APP_NAME: str = "ZETESIS AI"
    ENVIRONMENT: str = "development"

    JWT_SECRET_KEY: str = "dev-only-insecure-change-before-production-32chars"
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 1440
    JWT_REMEMBER_EXPIRE_MINUTES: int = 43200  # 30 days
    GOOGLE_CLIENT_ID: str = ""

    DATABASE_URL: str = "mysql+pymysql://root:password@localhost:3306/jarvis_db"

    OPENAI_API_KEY: str = ""
    OPENAI_MODEL: str = "gpt-4o-mini"
    AI_PROVIDER: str = "openai"  # "openai" | "gemini"
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"
    TAVILY_API_KEY: str = ""

    ALLOWED_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"
    FRONTEND_URL: str = "http://localhost:5173"
    MAX_PDF_SIZE_MB: int = 10
    MAX_DOCUMENT_SIZE_MB: int = 20
    UPLOAD_DIR: str = "uploads"
    VECTOR_INDEX_DIR: str = "vector_indexes"
    EMBEDDING_PROVIDER: str = "auto"  # "auto" | "openai" | "gemini" | "local"
    RATE_LIMIT_PER_MINUTE: int = 180

    # Optional SMTP settings for password reset emails
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = ""

    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def allowed_origins_list(self) -> List[str]:
        return [origin.strip() for origin in self.ALLOWED_ORIGINS.split(",") if origin.strip()]

    @property
    def max_pdf_size_bytes(self) -> int:
        return self.MAX_PDF_SIZE_MB * 1024 * 1024

    @property
    def max_document_size_bytes(self) -> int:
        return self.MAX_DOCUMENT_SIZE_MB * 1024 * 1024

    @property
    def upload_path(self) -> Path:
        path = Path(self.UPLOAD_DIR)
        if not path.is_absolute():
            path = BASE_DIR / path
        path.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def vector_index_path(self) -> Path:
        path = Path(self.VECTOR_INDEX_DIR)
        if not path.is_absolute():
            path = BASE_DIR / path
        path.mkdir(parents=True, exist_ok=True)
        return path


@lru_cache
def get_settings() -> Settings:
    return Settings()
