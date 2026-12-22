from fastapi import APIRouter

from app.config import get_settings
from app.services.database import connect_database

router = APIRouter(tags=["运行状态"])


@router.get("/health")
def health_check() -> dict[str, str]:
    with connect_database() as connection:
        connection.execute("SELECT 1")
    settings = get_settings()
    model_ready = bool(
        settings.model_name
        and (settings.proxy_url or (settings.model_base_url and settings.model_api_key))
    )
    return {"status": "ok", "model_status": "ok" if model_ready else "offline"}
