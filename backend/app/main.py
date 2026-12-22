from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.routes.media import router as media_router
from app.routes.health import router as health_router
from app.routes.profile import router as profile_router
from app.routes.agents import router as agents_router
from app.routes.plans import router as plans_router
from app.routes.sessions import router as sessions_router
from app.routes.mistakes import router as mistakes_router
from app.routes.documents import router as documents_router
from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from sqlite3 import IntegrityError
from app.services.database import initialize_database
from app.services.files import cleanup_expired_images


@asynccontextmanager
async def lifespan(_: FastAPI):
    initialize_database()
    cleanup_expired_images()
    yield


app = FastAPI(
    title="AI 智能学习助手 API",
    version="0.1.0",
    lifespan=lifespan,
)
app.include_router(media_router, prefix="/api")
app.include_router(health_router, prefix="/api")
app.include_router(profile_router, prefix="/api")
app.include_router(agents_router, prefix="/api")
app.include_router(plans_router, prefix="/api")
app.include_router(sessions_router, prefix="/api")
app.include_router(mistakes_router, prefix="/api")
app.include_router(documents_router, prefix="/api")


@app.exception_handler(HTTPException)
async def http_error(request: Request, error: HTTPException):
    detail = (
        error.detail
        if isinstance(error.detail, dict)
        else {"code": "E_REQUEST", "message": str(error.detail)}
    )
    return JSONResponse(detail, status_code=error.status_code)


@app.exception_handler(IntegrityError)
async def integrity_error(request: Request, error: IntegrityError):
    return JSONResponse(
        {"code": "E_CONFLICT", "message": "数据重复或不符合约束"}, status_code=400
    )


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, error: RequestValidationError):
    return JSONResponse(
        {
            "code": "E_VALIDATION",
            "message": "请求字段不符合接口约定",
            "details": [
                {"field": list(e["loc"]), "message": e["msg"]} for e in error.errors()
            ],
        },
        status_code=422,
    )


@app.exception_handler(Exception)
async def unexpected_error(request: Request, error: Exception):
    return JSONResponse(
        {"code": "E_INTERNAL", "message": "操作失败，请稍后重试"}, status_code=500
    )
