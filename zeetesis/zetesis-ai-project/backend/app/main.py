"""FastAPI application entrypoint for ZETESIS AI."""

from contextlib import asynccontextmanager
import socket

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.config import get_settings
from app.database import SessionLocal, init_db
from app.routers import (
    agents_router,
    assistant_router,
    auth_router,
    career_router,
    document_router,
    emergency_router,
    location_router,
    memory_router,
    research_router,
    task_router,
    translation_router,
    voice_router,
)
from app.utils.logger import get_logger

logger = get_logger(__name__)
settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Initialize database schema on startup."""
    logger.info("Starting %s in %s mode", settings.APP_NAME, settings.ENVIRONMENT)
    try:
        init_db()
        logger.info("Database tables verified.")
    except Exception as exc:
        logger.error("Database initialization failed: %s", exc)
    yield
    logger.info("Shutting down %s", settings.APP_NAME)


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description="Production-ready API for ZETESIS AI.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.exception_handler(SQLAlchemyError)
async def sqlalchemy_exception_handler(_: Request, exc: SQLAlchemyError):
    """Return a clear JSON 503 error when database operations fail."""
    logger.error("Database error: %s", exc)
    return JSONResponse(
        status_code=503,
        content={
            "detail": (
                "Database connection failed. Verify DATABASE_URL in backend/.env "
                "and ensure your MySQL/SQLite database is running and initialized."
            )
        },
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(_: Request, exc: Exception):
    """Ensure unexpected server errors return structured JSON with CORS headers."""
    logger.exception("Unhandled server error: %s", exc)
    return JSONResponse(
        status_code=500,
        content={"detail": f"Internal server error: {str(exc)}"},
    )

app.include_router(auth_router.router)
app.include_router(assistant_router.router)
app.include_router(research_router.router)
app.include_router(translation_router.router)
app.include_router(voice_router.router)
app.include_router(memory_router.router)
app.include_router(task_router.router)
app.include_router(document_router.router)
app.include_router(career_router.router)
app.include_router(location_router.router)
app.include_router(emergency_router.router)
app.include_router(agents_router.router)


@app.get("/api/health", tags=["System"])
def health_check():
    """Return service status and non-sensitive integration availability flags."""
    db_ok = False
    try:
        db = SessionLocal()
        db.execute(text("SELECT 1"))
        db_ok = True
        db.close()
    except Exception:
        db_ok = False

    openai_ok = bool(
        settings.OPENAI_API_KEY and not settings.OPENAI_API_KEY.startswith("sk-your-")
    )
    gemini_ok = bool(
        settings.GEMINI_API_KEY and not settings.GEMINI_API_KEY.startswith("AIza-your-")
    )
    tavily_ok = bool(
        settings.TAVILY_API_KEY and not settings.TAVILY_API_KEY.startswith("tvly-your-")
    )
    smtp_ok = bool(
        settings.SMTP_HOST.strip()
        and settings.SMTP_USER.strip()
        and settings.SMTP_PASSWORD.replace(" ", "").strip()
    )

    return {
        "status": "ok" if db_ok else "degraded",
        "app": settings.APP_NAME,
        "database_connected": db_ok,
        "ai_provider": settings.AI_PROVIDER,
        "openai_configured": openai_ok,
        "gemini_configured": gemini_ok,
        "tavily_configured": tavily_ok,
        "smtp_configured": smtp_ok,
        "max_pdf_size_mb": settings.MAX_PDF_SIZE_MB,
    }


def _detect_lan_ipv4_addresses():
    ips = []
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.connect(("8.8.8.8", 80))
        primary_ip = sock.getsockname()[0]
        sock.close()
        if primary_ip and not primary_ip.startswith("127."):
            ips.append(primary_ip)
    except OSError:
        pass
    try:
        host_ips = socket.gethostbyname_ex(socket.gethostname())[2]
        for ip in host_ips:
            if ip and not ip.startswith("127.") and ip not in ips:
                ips.append(ip)
    except OSError:
        pass
    return ips


@app.get("/api/system/mobile-access", tags=["System"])
def get_mobile_access_info():
    """Return local Wi-Fi URLs for opening ZETESIS AI from a mobile browser on the same network."""
    lan_ips = _detect_lan_ipv4_addresses()
    mobile_urls = [f"http://{ip}:5173" for ip in lan_ips]
    return {
        "mobile_urls": mobile_urls,
        "primary_mobile_url": mobile_urls[0] if mobile_urls else "http://localhost:5173",
        "lan_ips": lan_ips,
    }
