from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="AI_STUDY_", env_file=".env", extra="ignore"
    )

    data_dir: Path = Path("data")
    student_id: str | None = None
    student_name: str = "学生"
    model_base_url: str = ""
    model_name: str = ""
    model_api_key: str = ""
    # Local OpenAI-compatible proxy address. The proxy can hold upstream credentials.
    proxy_url: str = ""
    proxy_api_key: str = ""
    embed_base_url: str = ""
    embed_model: str = ""
    embed_api_key: str = ""
    asr_base_url: str = ""
    asr_model: str = ""
    asr_api_key: str = ""
    ocr_base_url: str = ""
    ocr_model: str = ""
    ocr_api_key: str = ""
    request_timeout: float = 60
    # 识图原图保留天数（NFR-E-04），启动及上传新图时清理过期原图；0 表示不清理
    image_retention_days: int = 30

    @property
    def database_path(self) -> Path:
        return self.data_dir / "ai_study.db"


@lru_cache
def get_settings() -> Settings:
    return Settings()
