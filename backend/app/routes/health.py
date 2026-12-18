from fastapi import APIRouter

from app.services.database import connect_database

router = APIRouter(tags=["运行状态"])


@router.get("/health")
def health_check() -> dict[str, str]:
    with connect_database() as connection:
        connection.execute("SELECT 1")
    return {"status": "ok"}
