import os
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_ignore_empty=True, extra="ignore")

    app_env: Literal["development", "production", "test"] = "development"
    database_url: str | None = None
    demo_api_token: SecretStr | None = None
    internal_api_token: SecretStr | None = None
    blob_read_write_token: SecretStr | None = None
    sync_background_tasks: bool = False
    local_upload_dir: Path = Path("uploads")
    max_upload_mb: int = Field(default=10, gt=0, le=25)
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    n8n_webhook_url: str | None = None
    n8n_webhook_token: SecretStr | None = None
    ai_api_key: SecretStr | None = None
    gemini_api_key: SecretStr | None = None
    gemini_fallback_models: str = "gemini-3.5-flash-lite,gemini-2.5-flash,gemini-2.5-flash-lite"
    xai_api_key: SecretStr | None = None
    xai_text_model: str = "grok-3-mini"
    groq_api_key: SecretStr | None = None
    groq_text_model: str = "llama-3.3-70b-versatile"
    openrouter_api_key: SecretStr | None = None
    openrouter_text_model: str = "openai/gpt-4o-mini"
    ai_text_chain: str = "gemini,xai,groq,openrouter,openai"
    ai_vision_model: str = "gpt-4o-mini"
    ai_text_model: str = "gpt-4o-mini"
    gemini_text_model: str = "gemini-3.6-flash"
    ocr_confidence_threshold: float = Field(default=0.75, ge=0, le=1)
    demo_mock_ai: bool = True

    @property
    def has_text_ai(self) -> bool:
        return bool(
            self.gemini_api_key
            or self.xai_api_key
            or self.groq_api_key
            or self.openrouter_api_key
            or self.ai_api_key
        )

    @property
    def use_blob_storage(self) -> bool:
        return bool(self.blob_read_write_token)

    @property
    def use_sync_tasks(self) -> bool:
        return self.sync_background_tasks or bool(os.getenv("VERCEL"))

    @model_validator(mode="after")
    def check_connections(self):
        if self.app_env == "production" and not self.demo_api_token:
            raise ValueError("Configura DEMO_API_TOKEN para publicar la demo.")
        if self.n8n_webhook_url and not (self.internal_api_token and self.n8n_webhook_token):
            raise ValueError("Configura INTERNAL_API_TOKEN y N8N_WEBHOOK_TOKEN para activar n8n.")
        if not self.demo_mock_ai and not self.ai_api_key:
            raise ValueError("Configura AI_API_KEY para activar visión externa, o deja DEMO_MOCK_AI=true.")
        for secret in (self.demo_api_token, self.internal_api_token, self.n8n_webhook_token):
            if secret is not None and len(secret.get_secret_value()) < 24:
                raise ValueError("Los tokens de acceso deben tener al menos 24 caracteres.")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
