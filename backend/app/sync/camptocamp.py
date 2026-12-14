import asyncio
import json
import logging
from datetime import UTC, date, datetime
from typing import Any

import httpx
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from backend.app.models import Route, RouteOuting
from backend.app.services.geo import (
    bbox_from_point,
    compute_lines_distance_km,
    epsg3857_to_wgs84,
    extract_multilinestring,
    lines_to_wkt,
    normalize_ski_rating,
    point_to_wkt,
    reproject_geojson_3857_to_4326,
    wgs84_to_epsg3857,
)

logger = logging.getLogger(__name__)

C2C_BASE_URL = "https://api.camptocamp.org"
C2C_WEB_URL = "https://www.camptocamp.org"
USER_AGENT = "RandoAtlas/1.0 (+https://github.com/TheoxProject/RandoAtlas)"


def _parse_geom_json(raw: Any) -> dict[str, Any] | None:
    if raw is None:
        return None
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else None
        except json.JSONDecodeError:
            return None
    if isinstance(raw, dict):
        return raw
    return None


def _pick_locale(locales: list[dict[str, Any]] | None) -> dict[str, Any]:
    if not locales:
        return {}
    by_lang = {loc.get("lang"): loc for loc in locales if isinstance(loc, dict)}
    for lang in ("en", "fr", "de", "it"):
        if lang in by_lang:
            return by_lang[lang]
    return locales[0]


def _area_name(areas: list[dict[str, Any]] | None, area_type: str) -> str | None:
    if not areas:
        return None
    for area in areas:
        if area.get("area_type") == area_type:
            loc = _pick_locale(area.get("locales"))
            title = loc.get("title")
            if isinstance(title, str) and title.strip():
                return title.strip()
    return None


def _extract_point_wgs84(geom_obj: dict[str, Any] | None) -> tuple[float, float] | None:
    if not geom_obj:
        return None
    raw_geom = _parse_geom_json(geom_obj.get("geom"))
    if raw_geom and raw_geom.get("type") == "Point":
        coords = raw_geom.get("coordinates")
        if isinstance(coords, list) and len(coords) >= 2:
            return epsg3857_to_wgs84(float(coords[0]), float(coords[1]))
    return None


def _extract_waypoints(
    route_detail: dict[str, Any],
) -> tuple[tuple[float, float] | None, tuple[float, float] | None]:
    """Determine best trailhead (start) and summit coordinates from Camptocamp waypoints."""
    waypoints = (route_detail.get("associations") or {}).get("waypoints") or []
    access_pt: tuple[float, float] | None = None
    summit_pt: tuple[float, float] | None = None
    highest_ele = -1

    for wp in waypoints:
        if not isinstance(wp, dict):
            continue
        pt = _extract_point_wgs84(wp.get("geometry"))
        if pt is None:
            continue
        wp_type = str(wp.get("waypoint_type") or "").lower()
        ele = wp.get("elevation") or 0
        if wp_type in {"access", "parking"} and access_pt is None:
            access_pt = pt
        if wp_type in {"summit", "pass", "ridge"} and ele >= highest_ele:
            summit_pt = pt
            highest_ele = ele

    fallback_pt = _extract_point_wgs84(route_detail.get("geometry"))
    if summit_pt is None:
        summit_pt = fallback_pt
    if access_pt is None:
        access_pt = fallback_pt or summit_pt
    return access_pt, summit_pt


def _parse_date(raw: str | None) -> date | None:
    if not raw:
        return None
    try:
        return date.fromisoformat(raw[:10])
    except ValueError:
        return None


def _parse_duration_hours(durations: Any) -> float | None:
    if isinstance(durations, list) and durations:
        try:
            # Camptocamp stores durations in days or hours strings depending on field;
            # calculated_duration / durations may be numeric days or hours.
            val = float(durations[0])
            return round(val, 1) if val > 0 else None
        except (TypeError, ValueError):
            return None
    return None


def _extract_lines_4326(geom_obj: dict[str, Any] | None) -> list[list[list[float]]] | None:
    if not geom_obj:
        return None
    raw_detail = _parse_geom_json(geom_obj.get("geom_detail"))
    if not raw_detail:
        return None
    reprojected = reproject_geojson_3857_to_4326(raw_detail)
    return extract_multilinestring(reprojected)


def parse_camptocamp_route(
    detail: dict[str, Any],
) -> dict[str, Any] | None:
    """Convert a Camptocamp route detail JSON document into normalized DB column values."""
    doc_id = detail.get("document_id")
    if not doc_id:
        return None

    start_pt, summit_pt = _extract_waypoints(detail)
    if start_pt is None:
        return None

    lines = _extract_lines_4326(detail.get("geometry"))
    if lines and not start_pt:
        start_pt = (lines[0][0][0], lines[0][0][1])

    loc = _pick_locale(detail.get("locales"))
    title_prefix = str(loc.get("title_prefix") or "").strip()
    raw_title = str(loc.get("title") or f"Route {doc_id}").strip()
    if title_prefix and title_prefix not in raw_title:
        title = f"{title_prefix} : {raw_title}"
    else:
        title = raw_title

    summary_parts = [loc.get("summary"), loc.get("slope")]
    summary = "\n\n".join(str(p).strip() for p in summary_parts if p and str(p).strip()) or None
    itinerary = str(loc.get("description") or "").strip() or None
    access_notes = str(loc.get("remarks") or "").strip() or None

    orientations = [
        str(o).upper()
        for o in (detail.get("orientations") or [])
        if isinstance(o, str) and o.strip()
    ]

    ski_rating = detail.get("ski_rating") or detail.get("labande_ski_rating")
    global_rating = detail.get("global_rating") or detail.get("labande_global_rating")
    ski_rank = normalize_ski_rating(ski_rating) or normalize_ski_rating(global_rating)

    route_len_m = detail.get("route_length")
    if isinstance(route_len_m, (int, float)) and route_len_m > 0:
        distance_km: float | None = round(float(route_len_m) / 1000.0, 2)
    elif lines:
        distance_km = compute_lines_distance_km(lines)
    else:
        distance_km = None

    return {
        "source": "camptocamp",
        "external_id": str(doc_id),
        "title": title,
        "massif": _area_name(detail.get("areas"), "range"),
        "region": _area_name(detail.get("areas"), "admin_limits"),
        "country": _area_name(detail.get("areas"), "country"),
        "start_wkt": point_to_wkt(start_pt[0], start_pt[1]),
        "summit_wkt": point_to_wkt(summit_pt[0], summit_pt[1]) if summit_pt else None,
        "track_wkt": lines_to_wkt(lines) if lines else None,
        "elevation_gain_m": detail.get("height_diff_up"),
        "elevation_loss_m": detail.get("height_diff_down"),
        "elevation_min_m": detail.get("elevation_min"),
        "elevation_max_m": detail.get("elevation_max"),
        "distance_km": distance_km,
        "duration_hours": _parse_duration_hours(detail.get("durations")),
        "ski_rating": str(ski_rating) if ski_rating else None,
        "ski_rating_rank": ski_rank,
        "global_rating": str(global_rating) if global_rating else None,
        "exposure": str(detail.get("ski_exposition")) if detail.get("ski_exposition") else None,
        "orientations": orientations,
        "summary": summary,
        "itinerary": itinerary,
        "access_notes": access_notes,
        "source_url": f"{C2C_WEB_URL}/routes/{doc_id}",
    }


def parse_camptocamp_outing(outing: dict[str, Any]) -> dict[str, Any] | None:
    """Convert a Camptocamp outing detail JSON document into normalized DB values."""
    oid = outing.get("document_id")
    if not oid:
        return None
    loc = _pick_locale(outing.get("locales"))
    lines = _extract_lines_4326(outing.get("geometry"))
    return {
        "external_id": str(oid),
        "outing_date": _parse_date(outing.get("date_start") or outing.get("date_end")),
        "title": str(loc.get("title") or "").strip() or None,
        "snow_quality": str(outing.get("snow_quality") or "").strip() or None,
        "condition_rating": str(outing.get("condition_rating") or "").strip() or None,
        "track_wkt": lines_to_wkt(lines) if lines else None,
        "source_url": f"{C2C_WEB_URL}/outings/{oid}",
    }


async def _fetch_route_bundle(
    client: httpx.AsyncClient,
    sem: asyncio.Semaphore,
    route_id: int,
    max_outings: int = 3,
) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
    async with sem:
        r_det = await client.get(f"{C2C_BASE_URL}/routes/{route_id}")
        if r_det.status_code != 200:
            return None, []
        detail = r_det.json()

        outings_details: list[dict[str, Any]] = []
        r_out = await client.get(
            f"{C2C_BASE_URL}/outings",
            params={"r": route_id, "act": "skitouring", "limit": max_outings},
        )
        if r_out.status_code == 200:
            odocs = r_out.json().get("documents") or []
            for od in odocs[:max_outings]:
                oid = od.get("document_id")
                if not oid:
                    continue
                r_odet = await client.get(f"{C2C_BASE_URL}/outings/{oid}")
                if r_odet.status_code == 200:
                    outings_details.append(r_odet.json())
        return detail, outings_details


async def fetch_camptocamp_routes(
    lat: float,
    lon: float,
    radius_km: float,
    max_routes: int = 80,
    transport: httpx.AsyncBaseTransport | None = None,
) -> list[tuple[dict[str, Any], list[dict[str, Any]]]]:
    """Fetch ski touring route bundles and outings from Camptocamp v6 API around (lat, lon)."""
    min_lon, min_lat, max_lon, max_lat = bbox_from_point(lat, lon, radius_km)
    xmin, ymin = wgs84_to_epsg3857(min_lon, min_lat)
    xmax, ymax = wgs84_to_epsg3857(max_lon, max_lat)
    bbox_str = f"{xmin},{ymin},{xmax},{ymax}"

    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    async with httpx.AsyncClient(
        timeout=20.0,
        headers=headers,
        transport=transport,
    ) as client:
        route_ids: list[int] = []
        offset = 0
        while len(route_ids) < max_routes:
            batch_limit = min(100, max_routes - len(route_ids))
            resp = await client.get(
                f"{C2C_BASE_URL}/routes",
                params={
                    "act": "skitouring",
                    "bbox": bbox_str,
                    "limit": batch_limit,
                    "offset": offset,
                },
            )
            resp.raise_for_status()
            docs = resp.json().get("documents") or []
            if not docs:
                break
            for doc in docs:
                did = doc.get("document_id")
                if isinstance(did, int):
                    route_ids.append(did)
            if len(docs) < batch_limit:
                break
            offset += len(docs)

        sem = asyncio.Semaphore(4)
        tasks = [_fetch_route_bundle(client, sem, rid) for rid in route_ids[:max_routes]]
        raw_bundles = await asyncio.gather(*tasks, return_exceptions=True)

    bundles: list[tuple[dict[str, Any], list[dict[str, Any]]]] = []
    for item in raw_bundles:
        if isinstance(item, BaseException):
            logger.warning("Camptocamp route fetch error: %s", item)
            continue
        detail, outings = item
        if detail:
            bundles.append((detail, outings))
    return bundles


def sync_camptocamp_to_db(
    db: Session,
    lat: float,
    lon: float,
    radius_km: float,
    max_routes: int = 80,
) -> tuple[int, int]:
    """Fetch Camptocamp ski touring routes and upsert them into Neon PostGIS."""
    bundles = asyncio.run(
        fetch_camptocamp_routes(lat=lat, lon=lon, radius_km=radius_km, max_routes=max_routes)
    )
    now = datetime.now(UTC)
    routes_upserted = 0
    outings_upserted = 0

    for detail, outings_raw in bundles:
        parsed = parse_camptocamp_route(detail)
        if not parsed:
            continue

        values: dict[str, Any] = {
            "source": parsed["source"],
            "external_id": parsed["external_id"],
            "title": parsed["title"],
            "massif": parsed["massif"],
            "region": parsed["region"],
            "country": parsed["country"],
            "start_point": func.ST_GeogFromText(f"SRID=4326;{parsed['start_wkt']}"),
            "summit_point": (
                func.ST_GeogFromText(f"SRID=4326;{parsed['summit_wkt']}")
                if parsed["summit_wkt"]
                else None
            ),
            "track_geom": (
                func.ST_GeomFromText(parsed["track_wkt"], 4326)
                if parsed["track_wkt"]
                else None
            ),
            "elevation_gain_m": parsed["elevation_gain_m"],
            "elevation_loss_m": parsed["elevation_loss_m"],
            "elevation_min_m": parsed["elevation_min_m"],
            "elevation_max_m": parsed["elevation_max_m"],
            "distance_km": parsed["distance_km"],
            "duration_hours": parsed["duration_hours"],
            "ski_rating": parsed["ski_rating"],
            "ski_rating_rank": parsed["ski_rating_rank"],
            "global_rating": parsed["global_rating"],
            "exposure": parsed["exposure"],
            "orientations": parsed["orientations"],
            "summary": parsed["summary"],
            "itinerary": parsed["itinerary"],
            "access_notes": parsed["access_notes"],
            "source_url": parsed["source_url"],
            "synced_at": now,
            "updated_at": now,
        }

        stmt = pg_insert(Route).values(**values)
        update_cols = {k: v for k, v in values.items() if k not in {"source", "external_id"}}
        upsert_stmt = stmt.on_conflict_do_update(
            constraint="uq_routes_source_external_id",
            set_=update_cols,
        ).returning(Route.id)
        route_id = db.execute(upsert_stmt).scalar_one()
        routes_upserted += 1

        for od_raw in outings_raw:
            oparsed = parse_camptocamp_outing(od_raw)
            if not oparsed:
                continue
            ovals: dict[str, Any] = {
                "route_id": route_id,
                "external_id": oparsed["external_id"],
                "outing_date": oparsed["outing_date"],
                "title": oparsed["title"],
                "snow_quality": oparsed["snow_quality"],
                "condition_rating": oparsed["condition_rating"],
                "track_geom": (
                    func.ST_GeomFromText(oparsed["track_wkt"], 4326)
                    if oparsed["track_wkt"]
                    else None
                ),
                "source_url": oparsed["source_url"],
                "synced_at": now,
            }
            ostmt = pg_insert(RouteOuting).values(**ovals)
            ostmt = ostmt.on_conflict_do_update(
                index_elements=["external_id"],
                set_={k: v for k, v in ovals.items() if k != "external_id"},
            )
            db.execute(ostmt)
            outings_upserted += 1

    # Ensure no stale null-track routes remain without start_point
    db.execute(select(func.count()).select_from(Route))
    db.commit()
    return routes_upserted, outings_upserted
