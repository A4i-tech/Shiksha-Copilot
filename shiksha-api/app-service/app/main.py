import asyncio
import logging
import signal
from contextlib import asynccontextmanager

from app.config import settings, parse_origins
from app.observability import UserIdHeaderMiddleware, configure_telemetry, flush_telemetry

# Telemetry must be configured before `FastAPI` is imported (the FastAPI instrumentation patches the
# class) and before Langfuse starts (it attaches to the global tracer provider if one exists).
configure_telemetry(settings)

from fastapi import FastAPI  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.responses import JSONResponse  # noqa: E402

from fastmcp import FastMCP  # noqa: E402
from fastmcp.server.http import StarletteWithLifespan  # noqa: E402
from app.routers import chat_router, chat_router_mcp, presentation_router, question_paper_router, lesson_plan_router
from langfuse import get_client  # noqa: E402

logger = logging.getLogger(__name__)

mcp = FastMCP(
    name=settings.app_name,
    instructions="AI-powered educational chat API for Shiksha platform",
)

mcp_app = mcp.http_app(path="/mcp", stateless_http=True)

@asynccontextmanager
async def lifespan(app: FastAPI):
    """Lifespan context manager for proper startup and shutdown"""

    app.state.sigint = asyncio.Future()
    def sigint_handler(sig, frame):
        app.state.sigint.set_result(True)
        if callable(prev): prev(sig, frame)
    prev = signal.signal(signal.SIGINT, sigint_handler)

    assert isinstance(app.state.MCP_APP, StarletteWithLifespan)
    try:
        async with app.state.MCP_APP.lifespan(app):
            yield
    finally:
        try:
            get_client().flush()
        finally:
            flush_telemetry()

app = FastAPI(
    title=settings.app_name,
    version=settings.version,
    description="AI-powered educational chat API for Shiksha platform",
    debug=settings.debug,
    lifespan=lifespan,
    redirect_slashes=False,
    routes=[*mcp_app.routes] 
)


app.state.MCP_APP = mcp_app


_allowed_origins = parse_origins(settings.allowed_origins)

app.add_middleware(UserIdHeaderMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(chat_router)
app.include_router(presentation_router)
app.include_router(question_paper_router)
app.include_router(lesson_plan_router)
chat_router_mcp(mcp)

@mcp.tool("version")
async def mcp_version() -> str:
    """Get the version"""
    return settings.version

@mcp.tool("app_name")
async def mcp_app_name() -> str:
    """Get the app name"""
    return settings.app_name

@mcp.tool("health")
async def mcp_health() -> str:
    """Get the health status"""
    return "healthy"


@app.get("/")
@app.get("/health")
async def health_check():
    """Health check endpoint"""
    return {
        "status": "healthy",
        "service": settings.app_name,
        "build": settings.build,
        "version": settings.version
    }


@app.exception_handler(Exception)
async def global_exception_handler(request, exc):
    # ServerErrorMiddleware re-raises after this handler, so the request span records the exception.
    # `telemetry_handled` keeps the App Insights log handler from reporting it a second time.
    logger.error(
        "Unhandled exception on %s %s: %s", request.method, request.url.path, exc,
        exc_info=exc, extra={"telemetry_handled": True},
    )
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "app.main:app", host=settings.host, port=settings.port, reload=settings.debug
    )
