import hmac

from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy.orm import Session

from backend.app.cache import routes_cache
from backend.app.cli import run_sync
from backend.app.config import get_settings
from backend.app.database import get_db
from backend.app.schemas import SyncRequest, SyncResponse

router = APIRouter(prefix="/sync", tags=["sync"])


@router.post("", response_model=SyncResponse)
def trigger_sync(
    payload: SyncRequest,
    x_sync_secret: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> SyncResponse:
    """Trigger server-side Camptocamp/Swisstopo synchronization (protected by X-Sync-Secret)."""
    settings = get_settings()
    if not x_sync_secret or not hmac.compare_digest(x_sync_secret, settings.sync_api_secret):
        raise HTTPException(status_code=401, detail="Invalid or missing X-Sync-Secret")

    summary = run_sync(
        db=db,
        lat=payload.lat,
        lon=payload.lon,
        radius_km=payload.radius_km,
        sources=payload.sources,
        max_routes=payload.max_routes,
    )
    routes_cache.clear()
    return SyncResponse(
        status="ok",
        routes_upserted=summary["routes_upserted"],
        outings_upserted=summary["outings_upserted"],
    )
