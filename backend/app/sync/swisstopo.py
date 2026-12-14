import asyncio
import logging
import re
from datetime import UTC, datetime
from typing import Any

import httpx
from sqlalchemy import func
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from backend.app.models import Route
from backend.app.services.geo import (
    bbox_from_point,
    compute_lines_distance_km,
    extract_multilinestring,
    lines_to_wkt,
    normalize_ski_rating,
    point_to_wkt,
)

logger = logging.getLogger(__name__)

SWISSTOPO_IDENTIFY_URL = "https://api3.geo.admin.ch/rest/services/api/MapServer/identify"
SWISSTOPO_LAYER = "ch.swisstopo-karto.skitouren"
USER_AGENT = "RandoAtlas/1.0 (+https://github.com/TheoxProject/RandoAtlas)"

_TIME_RE = re.compile(r"(\d{1,2}):(\d{2})")
_GENERIC_NAMES = {
    "no route information available",
    "keine routeninfo verfügbar",
    "pas d'info itinéraire disponible",
    "non è disponibile alcuna informazione sul itinerario",
}


def _parse_int_str(value: Any) -> int | None:
    if value is None:
        return None
    try:
        return int(float(str(value).strip()))
    except (TypeError, ValueError):
        return None


def _parse_time_hours(label: str | None) -> float | None:
    if not label:
        return None
    m = _TIME_RE.search(label)
    if not m:
        return None
    hours = int(m.group(1))
    minutes = int(m.group(2))
    return round(hours + minutes / 60.0, 2)


def parse_swisstopo_feature(feature: dict[str, Any]) -> dict[str, Any] | None:
    """Convert a Swisstopo Identify GeoJSON feature into normalized Route DB values."""
    props = feature.get("properties") or {}
    geom = feature.get("geometry")
    lines = extract_multilinestring(geom)
    if not lines:
        return None

    target_name = str(props.get("target_name") or "").strip()
    raw_name = str(
        props.get("name_en") or props.get("name_fr") or props.get("name") or ""
    ).strip()

    if raw_name.lower() in _GENERIC_NAMES and not target_name:
        return None

    if target_name and raw_name and raw_name.lower() not in _GENERIC_NAMES:
        title = f"{target_name} — {raw_name}"
    elif target_name:
        title = target_name
    elif raw_name and raw_name.lower() not in _GENERIC_NAMES:
        title = raw_name
    else:
        return None

    feature_id = str(feature.get("featureId") or feature.get("id") or "")
    sac_url = (
        props.get("url_sac_en")
        or props.get("url_sac_fr")
        or props.get("url_sac_de")
        or props.get("source_url")
        or None
    )
    if sac_url == "":
        sac_url = None

    external_id = feature_id or str(sac_url or title)
    difficulty_en = str(props.get("difficulty_en") or "").strip() or None
    difficulty_de = str(props.get("difficulty_de") or "").strip() or None
    ski_rating = difficulty_en or difficulty_de
    ski_rank = normalize_ski_rating(difficulty_de) or normalize_ski_rating(difficulty_en)

    first_pt = lines[0][0]
    last_pt = lines[-1][-1]

    elevation_max = _parse_int_str(props.get("target_altitude"))
    ascent_m = _parse_int_str(props.get("ascent_altitude"))
    descent_m = _parse_int_str(props.get("descent_altitude"))
    elevation_min = (
        elevation_max - ascent_m
        if elevation_max is not None and ascent_m is not None and elevation_max > ascent_m
        else None
    )

    return {
        "source": "swisstopo",
        "external_id": external_id,
        "title": title,
        "massif": "Chablais / Valais (CH)",
        "region": "Valais / Vaud",
        "country": "Switzerland",
        "start_wkt": point_to_wkt(first_pt[0], first_pt[1]),
        "summit_wkt": point_to_wkt(last_pt[0], last_pt[1]),
        "track_wkt": lines_to_wkt(lines),
        "elevation_gain_m": ascent_m,
        "elevation_loss_m": descent_m,
        "elevation_min_m": elevation_min,
        "elevation_max_m": elevation_max,
        "distance_km": compute_lines_distance_km(lines),
        "duration_hours": _parse_time_hours(props.get("ascent_time_label")),
        "ski_rating": ski_rating,
        "ski_rating_rank": ski_rank,
        "global_rating": difficulty_de if difficulty_de and difficulty_de != ski_rating else None,
        "exposure": None,
        "orientations": [],
        "summary": (
            "Official SAC / Swisstopo ski touring route "
            f"({props.get('source_txt') or 'swisstopo'})."
        ),
        "itinerary": raw_name if raw_name.lower() not in _GENERIC_NAMES else None,
        "access_notes": None,
        "source_url": str(sac_url) if sac_url else "https://map.geo.admin.ch/?layers=ch.swisstopo-karto.skitouren",
    }


def _sub_envelopes(
    min_lon: float, min_lat: float, max_lon: float, max_lat: float
) -> list[str]:
    """Split an area into 2x2 sub-envelopes so Swisstopo's 200-feature cap covers more routes."""
    # Focus within Switzerland border region around Chablais/Valais (lon >= 6.65)
    swiss_min_lon = max(6.65, min_lon)
    if swiss_min_lon >= max_lon:
        return []
    mid_lon = (swiss_min_lon + max_lon) / 2.0
    mid_lat = (min_lat + max_lat) / 2.0
    boxes = [
        (swiss_min_lon, min_lat, mid_lon, mid_lat),
        (mid_lon, min_lat, max_lon, mid_lat),
        (swiss_min_lon, mid_lat, mid_lon, max_lat),
        (mid_lon, mid_lat, max_lon, max_lat),
    ]
    return [f"{x0:.5f},{y0:.5f},{x1:.5f},{y1:.5f}" for x0, y0, x1, y1 in boxes]


async def fetch_swisstopo_routes(
    lat: float,
    lon: float,
    radius_km: float,
    transport: httpx.AsyncBaseTransport | None = None,
) -> list[dict[str, Any]]:
    """Fetch named Swisstopo/SAC ski touring routes from geo.admin.ch MapServer Identify."""
    min_lon, min_lat, max_lon, max_lat = bbox_from_point(lat, lon, radius_km)
    envelopes = _sub_envelopes(min_lon, min_lat, max_lon, max_lat)
    if not envelopes:
        return []

    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    results_by_id: dict[str, dict[str, Any]] = {}

    async with httpx.AsyncClient(
        timeout=20.0,
        headers=headers,
        transport=transport,
    ) as client:
        for env in envelopes:
            resp = await client.get(
                SWISSTOPO_IDENTIFY_URL,
                params={
                    "geometryType": "esriGeometryEnvelope",
                    "geometry": env,
                    "mapExtent": env,
                    "imageDisplay": "1000,1000,96",
                    "tolerance": "10",
                    "sr": "4326",
                    "geometryFormat": "geojson",
                    "layers": f"all:{SWISSTOPO_LAYER}",
                },
            )
            if resp.status_code != 200:
                logger.warning("Swisstopo identify returned %s for %s", resp.status_code, env)
                continue
            for feat in resp.json().get("results") or []:
                fid = str(feat.get("featureId") or feat.get("id") or "")
                if fid and fid not in results_by_id:
                    results_by_id[fid] = feat

    return list(results_by_id.values())


def sync_swisstopo_to_db(
    db: Session,
    lat: float,
    lon: float,
    radius_km: float,
) -> int:
    """Fetch Swisstopo/SAC ski touring routes and upsert them into Neon PostGIS."""
    features = asyncio.run(fetch_swisstopo_routes(lat=lat, lon=lon, radius_km=radius_km))
    now = datetime.now(UTC)
    upserted = 0

    for feat in features:
        parsed = parse_swisstopo_feature(feat)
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
            "summit_point": func.ST_GeogFromText(f"SRID=4326;{parsed['summit_wkt']}"),
            "track_geom": func.ST_GeomFromText(parsed["track_wkt"], 4326),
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
        stmt = stmt.on_conflict_do_update(
            constraint="uq_routes_source_external_id",
            set_=update_cols,
        )
        db.execute(stmt)
        upserted += 1

    db.commit()
    return upserted
