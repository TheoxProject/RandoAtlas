from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.app.config import get_settings
from backend.app.database import get_db
from backend.app.models import Route
from backend.app.routers import geocode, routes, sync, tiles
from backend.app.schemas import HealthResponse

PROJECT_ROOT = Path(__file__).resolve().parents[2]
FRONTEND_DIST = PROJECT_ROOT / "frontend" / "dist"


def create_app() -> FastAPI:
    """Create and configure the RandoAtlas FastAPI application."""
    settings = get_settings()
    app = FastAPI(
        title="RandoAtlas API",
        version="0.1.0",
        description="3D ski touring discovery API backed by Neon PostGIS.",
    )

    app.add_middleware(GZipMiddleware, minimum_size=1000)
    if settings.cors_origin_list:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origin_list,
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
        )

    @app.get("/api/health", response_model=HealthResponse, tags=["health"])
    def health_check(db: Session = Depends(get_db)) -> HealthResponse:
        routes_count = db.execute(select(func.count()).select_from(Route)).scalar_one()
        return HealthResponse(status="ok", database="connected", routes_count=int(routes_count))

    app.include_router(routes.router, prefix="/api")
    app.include_router(geocode.router, prefix="/api")
    app.include_router(sync.router, prefix="/api")
    app.include_router(tiles.router, prefix="/api")

    if FRONTEND_DIST.exists() and (FRONTEND_DIST / "index.html").exists():
        assets_dir = FRONTEND_DIST / "assets"
        if assets_dir.exists():
            app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        def serve_spa(full_path: str) -> FileResponse:
            if full_path.startswith("api/") or full_path == "api":
                raise HTTPException(status_code=404, detail="Not found")
            candidate = FRONTEND_DIST / full_path
            if full_path and candidate.is_file():
                return FileResponse(candidate)
            return FileResponse(FRONTEND_DIST / "index.html")

    return app


app = create_app()
