import argparse
import logging
from datetime import UTC, datetime

from sqlalchemy.orm import Session

from backend.app.config import get_settings
from backend.app.database import SessionLocal
from backend.app.models import SyncRun
from backend.app.sync.camptocamp import sync_camptocamp_to_db
from backend.app.sync.swisstopo import sync_swisstopo_to_db

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("randoatlas.cli")


def run_sync(
    db: Session,
    lat: float,
    lon: float,
    radius_km: float,
    sources: list[str],
    max_routes: int = 80,
) -> dict[str, int]:
    """Run server-side route synchronization across configured open sources."""
    total_routes = 0
    total_outings = 0

    for src in sources:
        run = SyncRun(source=src, status="running", started_at=datetime.now(UTC))
        db.add(run)
        db.commit()
        db.refresh(run)

        try:
            routes_cnt = 0
            outings_cnt = 0
            if src == "camptocamp":
                routes_cnt, outings_cnt = sync_camptocamp_to_db(
                    db=db,
                    lat=lat,
                    lon=lon,
                    radius_km=radius_km,
                    max_routes=max_routes,
                )
            elif src == "swisstopo":
                routes_cnt = sync_swisstopo_to_db(
                    db=db,
                    lat=lat,
                    lon=lon,
                    radius_km=radius_km,
                )
            else:
                raise ValueError(f"Unsupported sync source: {src}")

            run.status = "success"
            run.routes_upserted = routes_cnt
            run.outings_upserted = outings_cnt
            run.finished_at = datetime.now(UTC)
            db.commit()

            total_routes += routes_cnt
            total_outings += outings_cnt
            logger.info("Synced %s: %d routes, %d outings", src, routes_cnt, outings_cnt)
        except Exception as exc:
            db.rollback()
            run.status = "failed"
            run.error_message = str(exc)
            run.finished_at = datetime.now(UTC)
            db.add(run)
            db.commit()
            logger.exception("Sync failed for source=%s", src)
            raise

    return {"routes_upserted": total_routes, "outings_upserted": total_outings}


def main() -> None:
    settings = get_settings()
    parser = argparse.ArgumentParser(description="RandoAtlas management CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    sync_p = sub.add_parser("sync", help="Sync ski touring routes into Neon PostGIS")
    sync_p.add_argument("--lat", type=float, default=settings.default_start_lat)
    sync_p.add_argument("--lon", type=float, default=settings.default_start_lon)
    sync_p.add_argument("--radius-km", type=float, default=45.0)
    sync_p.add_argument("--sources", type=str, default="camptocamp,swisstopo")
    sync_p.add_argument("--max-routes", type=int, default=80)

    args = parser.parse_args()
    if args.command == "sync":
        sources = [s.strip().lower() for s in args.sources.split(",") if s.strip()]
        with SessionLocal() as db:
            summary = run_sync(
                db=db,
                lat=args.lat,
                lon=args.lon,
                radius_km=args.radius_km,
                sources=sources,
                max_routes=args.max_routes,
            )
        logger.info("Sync completed: %s", summary)


if __name__ == "__main__":
    main()
