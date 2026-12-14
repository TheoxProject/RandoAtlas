import json
import re
import uuid
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from geoalchemy2 import Geometry
from sqlalchemy import cast, func, or_, select
from sqlalchemy.orm import Session, selectinload

from backend.app.cache import routes_cache
from backend.app.config import get_settings
from backend.app.database import get_db
from backend.app.models import Route, RouteOuting
from backend.app.schemas import OutingSummary, RouteDetail, RouteListResponse, RouteSummary
from backend.app.services.geo import (
    build_gpx_xml,
    extract_multilinestring,
    lines_to_wkt,
    normalize_ski_rating,
    parse_gpx_bytes,
    point_to_wkt,
)

router = APIRouter(prefix="/routes", tags=["routes"])

BERA_URL = "https://meteofrance.com/meteo-montagne/alpes-du-nord/risques-avalanche"
SLF_URL = "https://www.slf.ch/en/avalanche-bulletin-and-snow-situation/"
MAX_GPX_BYTES = 5 * 1024 * 1024  # 5 MB


def _strava_heatmap_url(lat: float, lon: float) -> str:
    return (
        "https://www.strava.com/maps/global-heatmap"
        "?sport=BackcountrySki&style=dark&terrain=false&labels=true&poi=true"
        f"&cPhotos=true&gColor=hot&gOpacity=100#14/{lat:.4f}/{lon:.4f}"
    )


def _parse_geojson(raw: str | None) -> dict[str, Any] | None:
    if not raw:
        return None
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        return None


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", value).strip("-").lower()
    return slug or "randoatlas-route"


@router.get("", response_model=RouteListResponse)
def list_routes(
    start_lat: float | None = Query(default=None, ge=-90.0, le=90.0),
    start_lon: float | None = Query(default=None, ge=-180.0, le=180.0),
    max_radius_km: float | None = Query(default=None, ge=1.0, le=300.0),
    min_gain: int | None = Query(default=None, ge=0),
    max_gain: int | None = Query(default=None, ge=0),
    min_alt: int | None = Query(default=None, ge=0),
    max_alt: int | None = Query(default=None, ge=0),
    min_dist: float | None = Query(default=None, ge=0.0),
    max_dist: float | None = Query(default=None, ge=0.0),
    min_grade: float | None = Query(default=None, ge=1.0, le=5.5),
    max_grade: float | None = Query(default=None, ge=1.0, le=5.5),
    exposures: str | None = Query(default=None),
    orientations: str | None = Query(default=None),
    sources: str | None = Query(default=None),
    q: str | None = Query(default=None, max_length=120),
    sort: str = Query(default="distance", pattern="^(distance|gain|grade|altitude)$"),
    limit: int = Query(default=250, ge=1, le=500),
    db: Session = Depends(get_db),
) -> RouteListResponse:
    """List ski touring routes filtered spatially and by mountain metrics."""
    settings = get_settings()
    lat = start_lat if start_lat is not None else settings.default_start_lat
    lon = start_lon if start_lon is not None else settings.default_start_lon

    cache_key = (
        f"routes:{lat:.4f}:{lon:.4f}:{max_radius_km}:{min_gain}:{max_gain}:"
        f"{min_alt}:{max_alt}:{min_dist}:{max_dist}:{min_grade}:{max_grade}:"
        f"{exposures}:{orientations}:{sources}:{q}:{sort}:{limit}"
    )
    cached = routes_cache.get(cache_key)
    if isinstance(cached, RouteListResponse):
        return cached

    origin_geog = func.ST_GeogFromText(f"SRID=4326;POINT({lon} {lat})")
    start_geom = cast(Route.start_point, Geometry(geometry_type="POINT", srid=4326))
    summit_geom = cast(Route.summit_point, Geometry(geometry_type="POINT", srid=4326))
    dist_expr = (func.ST_Distance(Route.start_point, origin_geog) / 1000.0).label(
        "distance_from_start_km"
    )
    outings_subq = (
        select(func.count(RouteOuting.id))
        .where(RouteOuting.route_id == Route.id)
        .correlate(Route)
        .scalar_subquery()
        .label("outings_count")
    )

    stmt = select(
        Route,
        func.ST_X(start_geom).label("start_lon"),
        func.ST_Y(start_geom).label("start_lat"),
        func.ST_X(summit_geom).label("summit_lon"),
        func.ST_Y(summit_geom).label("summit_lat"),
        func.ST_AsGeoJSON(
            func.ST_SimplifyPreserveTopology(Route.track_geom, 0.00015)
        ).label("track_geojson_raw"),
        dist_expr,
        outings_subq,
    )

    if max_radius_km is not None:
        stmt = stmt.where(func.ST_DWithin(Route.start_point, origin_geog, max_radius_km * 1000.0))
    if min_gain is not None:
        stmt = stmt.where(Route.elevation_gain_m >= min_gain)
    if max_gain is not None:
        stmt = stmt.where(Route.elevation_gain_m <= max_gain)
    if min_alt is not None:
        stmt = stmt.where(Route.elevation_max_m >= min_alt)
    if max_alt is not None:
        stmt = stmt.where(Route.elevation_max_m <= max_alt)
    if min_dist is not None:
        stmt = stmt.where(Route.distance_km >= min_dist)
    if max_dist is not None:
        stmt = stmt.where(Route.distance_km <= max_dist)
    if min_grade is not None:
        stmt = stmt.where(Route.ski_rating_rank >= min_grade)
    if max_grade is not None:
        stmt = stmt.where(Route.ski_rating_rank <= max_grade)

    if exposures:
        exp_list = [e.strip().upper() for e in exposures.split(",") if e.strip()]
        if exp_list:
            stmt = stmt.where(Route.exposure.in_(exp_list))

    if orientations:
        ori_list = [o.strip().upper() for o in orientations.split(",") if o.strip()]
        if ori_list:
            stmt = stmt.where(Route.orientations.overlap(ori_list))

    if sources:
        src_list = [s.strip().lower() for s in sources.split(",") if s.strip()]
        if src_list:
            stmt = stmt.where(Route.source.in_(src_list))

    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Route.title.ilike(pattern),
                Route.massif.ilike(pattern),
                Route.region.ilike(pattern),
            )
        )

    if sort == "gain":
        stmt = stmt.order_by(Route.elevation_gain_m.desc().nullslast(), dist_expr.asc())
    elif sort == "grade":
        stmt = stmt.order_by(Route.ski_rating_rank.desc().nullslast(), dist_expr.asc())
    elif sort == "altitude":
        stmt = stmt.order_by(Route.elevation_max_m.desc().nullslast(), dist_expr.asc())
    else:
        stmt = stmt.order_by(dist_expr.asc())

    stmt = stmt.limit(limit)
    rows = db.execute(stmt).all()

    summaries: list[RouteSummary] = []
    for row in rows:
        route: Route = row[0]
        track_geojson = _parse_geojson(row.track_geojson_raw)
        summaries.append(
            RouteSummary(
                id=route.id,
                source=route.source,
                external_id=route.external_id,
                title=route.title,
                massif=route.massif,
                region=route.region,
                country=route.country,
                start_lon=float(row.start_lon),
                start_lat=float(row.start_lat),
                summit_lon=float(row.summit_lon) if row.summit_lon is not None else None,
                summit_lat=float(row.summit_lat) if row.summit_lat is not None else None,
                track_geojson=track_geojson,
                has_track=track_geojson is not None,
                elevation_gain_m=route.elevation_gain_m,
                elevation_loss_m=route.elevation_loss_m,
                elevation_min_m=route.elevation_min_m,
                elevation_max_m=route.elevation_max_m,
                distance_km=route.distance_km,
                duration_hours=route.duration_hours,
                ski_rating=route.ski_rating,
                ski_rating_rank=route.ski_rating_rank,
                global_rating=route.global_rating,
                exposure=route.exposure,
                orientations=route.orientations or [],
                distance_from_start_km=(
                    round(float(row.distance_from_start_km), 1)
                    if row.distance_from_start_km is not None
                    else None
                ),
                outings_count=int(row.outings_count or 0),
                source_url=route.source_url,
            )
        )

    resp = RouteListResponse(
        total=len(summaries),
        start_lat=lat,
        start_lon=lon,
        routes=summaries,
    )
    routes_cache.set(cache_key, resp)
    return resp


def _fetch_route_detail(
    db: Session,
    route_id: UUID,
    start_lat: float | None,
    start_lon: float | None,
) -> RouteDetail:
    settings = get_settings()
    lat = start_lat if start_lat is not None else settings.default_start_lat
    lon = start_lon if start_lon is not None else settings.default_start_lon

    origin_geog = func.ST_GeogFromText(f"SRID=4326;POINT({lon} {lat})")
    start_geom = cast(Route.start_point, Geometry(geometry_type="POINT", srid=4326))
    summit_geom = cast(Route.summit_point, Geometry(geometry_type="POINT", srid=4326))

    stmt = (
        select(
            Route,
            func.ST_X(start_geom).label("start_lon"),
            func.ST_Y(start_geom).label("start_lat"),
            func.ST_X(summit_geom).label("summit_lon"),
            func.ST_Y(summit_geom).label("summit_lat"),
            func.ST_AsGeoJSON(Route.track_geom).label("track_geojson_raw"),
            (func.ST_Distance(Route.start_point, origin_geog) / 1000.0).label(
                "distance_from_start_km"
            ),
        )
        .options(selectinload(Route.outings))
        .where(Route.id == route_id)
    )

    row = db.execute(stmt).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Route not found")

    route: Route = row[0]
    track_geojson = _parse_geojson(row.track_geojson_raw)

    # Fetch outing track GeoJSONs in one query
    outing_geoms: dict[UUID, dict[str, Any] | None] = {}
    if route.outings:
        o_rows = db.execute(
            select(
                RouteOuting.id,
                func.ST_AsGeoJSON(RouteOuting.track_geom).label("track_geojson_raw"),
            ).where(RouteOuting.route_id == route.id)
        ).all()
        for orow in o_rows:
            outing_geoms[orow.id] = _parse_geojson(orow.track_geojson_raw)

    outings = [
        OutingSummary(
            id=o.id,
            external_id=o.external_id,
            outing_date=o.outing_date,
            title=o.title,
            snow_quality=o.snow_quality,
            condition_rating=o.condition_rating,
            track_geojson=outing_geoms.get(o.id),
            source_url=o.source_url,
        )
        for o in route.outings
    ]

    focus_lat = float(row.summit_lat) if row.summit_lat is not None else float(row.start_lat)
    focus_lon = float(row.summit_lon) if row.summit_lon is not None else float(row.start_lon)

    return RouteDetail(
        id=route.id,
        source=route.source,
        external_id=route.external_id,
        title=route.title,
        massif=route.massif,
        region=route.region,
        country=route.country,
        start_lon=float(row.start_lon),
        start_lat=float(row.start_lat),
        summit_lon=float(row.summit_lon) if row.summit_lon is not None else None,
        summit_lat=float(row.summit_lat) if row.summit_lat is not None else None,
        track_geojson=track_geojson,
        has_track=track_geojson is not None,
        elevation_gain_m=route.elevation_gain_m,
        elevation_loss_m=route.elevation_loss_m,
        elevation_min_m=route.elevation_min_m,
        elevation_max_m=route.elevation_max_m,
        distance_km=route.distance_km,
        duration_hours=route.duration_hours,
        ski_rating=route.ski_rating,
        ski_rating_rank=route.ski_rating_rank,
        global_rating=route.global_rating,
        exposure=route.exposure,
        orientations=route.orientations or [],
        distance_from_start_km=(
            round(float(row.distance_from_start_km), 1)
            if row.distance_from_start_km is not None
            else None
        ),
        outings_count=len(outings),
        source_url=route.source_url,
        elevation_profile=route.elevation_profile,
        max_slope_deg=route.max_slope_deg,
        summary=route.summary,
        itinerary=route.itinerary,
        access_notes=route.access_notes,
        synced_at=route.synced_at,
        outings=outings,
        strava_heatmap_url=_strava_heatmap_url(focus_lat, focus_lon),
        bera_url=BERA_URL,
        slf_url=SLF_URL,
    )


@router.get("/{route_id}", response_model=RouteDetail)
def get_route_detail(
    route_id: UUID,
    start_lat: float | None = Query(default=None, ge=-90.0, le=90.0),
    start_lon: float | None = Query(default=None, ge=-180.0, le=180.0),
    db: Session = Depends(get_db),
) -> RouteDetail:
    """Return full route information, itinerary, recent outings, and safety/heatmap links."""
    return _fetch_route_detail(db=db, route_id=route_id, start_lat=start_lat, start_lon=start_lon)


@router.get("/{route_id}/gpx")
def download_route_gpx(
    route_id: UUID,
    db: Session = Depends(get_db),
) -> Response:
    """Export a route track (or trailhead-to-summit fallback) as a downloadable GPX file."""
    start_geom = cast(Route.start_point, Geometry(geometry_type="POINT", srid=4326))
    summit_geom = cast(Route.summit_point, Geometry(geometry_type="POINT", srid=4326))
    row = db.execute(
        select(
            Route.title,
            func.ST_AsGeoJSON(Route.track_geom).label("track_geojson_raw"),
            func.ST_X(start_geom).label("start_lon"),
            func.ST_Y(start_geom).label("start_lat"),
            func.ST_X(summit_geom).label("summit_lon"),
            func.ST_Y(summit_geom).label("summit_lat"),
        ).where(Route.id == route_id)
    ).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Route not found")

    track_geojson = _parse_geojson(row.track_geojson_raw)
    lines = extract_multilinestring(track_geojson)
    if not lines:
        pts: list[list[float]] = [[float(row.start_lon), float(row.start_lat)]]
        if row.summit_lon is not None and row.summit_lat is not None:
            pts.append([float(row.summit_lon), float(row.summit_lat)])
        lines = [pts]

    gpx_xml = build_gpx_xml(str(row.title), lines)
    filename = f"{_slugify(str(row.title))}.gpx"
    return Response(
        content=gpx_xml,
        media_type="application/gpx+xml",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/upload-gpx", response_model=RouteDetail, status_code=201)
def upload_gpx_route(
    file: UploadFile = File(...),
    title: str = Form(..., min_length=2, max_length=140),
    massif: str | None = Form(default=None, max_length=100),
    ski_rating: str | None = Form(default=None, max_length=20),
    exposure: str | None = Form(default=None, max_length=10),
    orientations: str | None = Form(default=None, max_length=60),
    access_notes: str | None = Form(default=None, max_length=1000),
    summary: str | None = Form(default=None, max_length=2000),
    db: Session = Depends(get_db),
) -> RouteDetail:
    """Upload a custom .gpx ski touring track, compute metrics, and persist in Neon."""
    raw_bytes = file.file.read(MAX_GPX_BYTES + 1)
    if len(raw_bytes) > MAX_GPX_BYTES:
        raise HTTPException(status_code=413, detail="GPX file exceeds 5 MB limit")

    try:
        parsed = parse_gpx_bytes(raw_bytes)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    ori_list = (
        [o.strip().upper() for o in orientations.split(",") if o.strip()] if orientations else []
    )
    clean_exposure = exposure.strip().upper() if exposure and exposure.strip() else None
    clean_rating = ski_rating.strip() if ski_rating and ski_rating.strip() else None
    now = datetime.now(UTC)
    route_id = uuid.uuid4()

    route = Route(
        id=route_id,
        source="gpx",
        external_id=str(route_id),
        title=title.strip(),
        massif=massif.strip() if massif and massif.strip() else "Custom GPX",
        country="Custom",
        start_point=func.ST_GeogFromText(
            f"SRID=4326;{point_to_wkt(parsed.start_lon, parsed.start_lat)}"
        ),
        summit_point=func.ST_GeogFromText(
            f"SRID=4326;{point_to_wkt(parsed.summit_lon, parsed.summit_lat)}"
        ),
        track_geom=func.ST_GeomFromText(lines_to_wkt(parsed.lines), 4326),
        elevation_profile=parsed.elevation_profile or None,
        elevation_gain_m=parsed.elevation_gain_m,
        elevation_loss_m=parsed.elevation_loss_m,
        elevation_min_m=parsed.elevation_min_m,
        elevation_max_m=parsed.elevation_max_m,
        distance_km=parsed.distance_km,
        ski_rating=clean_rating,
        ski_rating_rank=normalize_ski_rating(clean_rating),
        exposure=clean_exposure,
        orientations=ori_list,
        summary=summary.strip() if summary and summary.strip() else None,
        access_notes=access_notes.strip() if access_notes and access_notes.strip() else None,
        synced_at=now,
    )
    db.add(route)
    db.commit()
    routes_cache.clear()
    return _fetch_route_detail(db=db, route_id=route_id, start_lat=None, start_lon=None)
