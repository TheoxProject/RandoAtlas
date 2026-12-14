import math
import re
from dataclasses import dataclass
from typing import Any

import gpxpy
import gpxpy.gpx

EARTH_RADIUS_M = 6378137.0
MEAN_EARTH_RADIUS_KM = 6371.0088

SAC_SCALE_MAP: dict[str, float] = {
    "L": 1.3,
    "F": 1.3,
    "WS-": 2.0,
    "PD-": 2.0,
    "WS": 2.3,
    "PD": 2.3,
    "WS+": 2.6,
    "PD+": 2.6,
    "ZS-": 3.0,
    "AD-": 3.0,
    "ZS": 3.3,
    "AD": 3.3,
    "ZS+": 3.6,
    "AD+": 3.6,
    "S-": 4.0,
    "D-": 4.0,
    "S": 4.3,
    "D": 4.3,
    "S+": 4.6,
    "D+": 4.6,
    "SS": 5.0,
    "TD-": 4.9,
    "TD": 5.0,
    "TD+": 5.1,
    "AS": 5.3,
    "ED-": 5.3,
    "ED": 5.4,
    "EX": 5.5,
}

_TOPONEIGE_RE = re.compile(r"([1-5]\.[1-6])")


@dataclass(frozen=True)
class ParsedGpx:
    """Extracted metrics and geometries from a GPX file."""

    lines: list[list[list[float]]]
    start_lon: float
    start_lat: float
    summit_lon: float
    summit_lat: float
    elevation_gain_m: int | None
    elevation_loss_m: int | None
    elevation_min_m: int | None
    elevation_max_m: int | None
    distance_km: float
    elevation_profile: list[dict[str, float]]


def epsg3857_to_wgs84(x: float, y: float) -> tuple[float, float]:
    """Convert Spherical Web Mercator (EPSG:3857) meters to WGS84 (lon, lat)."""
    lon = (x / EARTH_RADIUS_M) * (180.0 / math.pi)
    lat = (2.0 * math.atan(math.exp(y / EARTH_RADIUS_M)) - (math.pi / 2.0)) * (180.0 / math.pi)
    return round(lon, 6), round(lat, 6)


def wgs84_to_epsg3857(lon: float, lat: float) -> tuple[float, float]:
    """Convert WGS84 (lon, lat) degrees to Spherical Web Mercator (EPSG:3857) meters."""
    clamped_lat = max(-85.05112878, min(85.05112878, lat))
    x = EARTH_RADIUS_M * math.radians(lon)
    y = EARTH_RADIUS_M * math.log(math.tan((math.pi / 4.0) + (math.radians(clamped_lat) / 2.0)))
    return round(x, 2), round(y, 2)


def bbox_from_point(lat: float, lon: float, radius_km: float) -> tuple[float, float, float, float]:
    """Return WGS84 bounding box (min_lon, min_lat, max_lon, max_lat) around a center point."""
    lat_delta = math.degrees(radius_km / MEAN_EARTH_RADIUS_KM)
    cos_lat = max(0.1, math.cos(math.radians(lat)))
    lon_delta = math.degrees(radius_km / (MEAN_EARTH_RADIUS_KM * cos_lat))
    return (
        round(lon - lon_delta, 6),
        round(lat - lat_delta, 6),
        round(lon + lon_delta, 6),
        round(lat + lat_delta, 6),
    )


def haversine_km(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    """Great-circle distance in kilometers between two WGS84 points."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * (math.sin(dlambda / 2.0) ** 2)
    return 2.0 * MEAN_EARTH_RADIUS_KM * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def compute_lines_distance_km(lines: list[list[list[float]]]) -> float:
    """Compute total 2D track distance in kilometers across one or more linestrings."""
    total = 0.0
    for line in lines:
        for i in range(1, len(line)):
            p0, p1 = line[i - 1], line[i]
            total += haversine_km(p0[0], p0[1], p1[0], p1[1])
    return round(total, 2)


def _reproject_coords(coords: Any) -> Any:
    if not isinstance(coords, list):
        return coords
    if coords and isinstance(coords[0], (int, float)):
        lon, lat = epsg3857_to_wgs84(float(coords[0]), float(coords[1]))
        return [lon, lat]
    return [_reproject_coords(item) for item in coords]


def reproject_geojson_3857_to_4326(geom: dict[str, Any]) -> dict[str, Any]:
    """Reproject a GeoJSON geometry dict from EPSG:3857 to WGS84 (EPSG:4326)."""
    return {
        "type": geom.get("type"),
        "coordinates": _reproject_coords(geom.get("coordinates", [])),
    }


def _strip_z_line(line: list[Any]) -> list[list[float]]:
    cleaned: list[list[float]] = []
    for pt in line:
        if isinstance(pt, (list, tuple)) and len(pt) >= 2:
            cleaned.append([round(float(pt[0]), 6), round(float(pt[1]), 6)])
    return cleaned


def extract_multilinestring(geom: dict[str, Any] | None) -> list[list[list[float]]] | None:
    """Normalize a GeoJSON LineString or MultiLineString into 2D MultiLineString coordinates."""
    if not geom:
        return None
    gtype = geom.get("type")
    coords = geom.get("coordinates")
    if not coords:
        return None

    lines: list[list[list[float]]] = []
    if gtype == "LineString":
        cleaned = _strip_z_line(coords)
        if len(cleaned) >= 2:
            lines.append(cleaned)
    elif gtype == "MultiLineString":
        for part in coords:
            cleaned = _strip_z_line(part)
            if len(cleaned) >= 2:
                lines.append(cleaned)
    return lines or None


def lines_to_wkt(lines: list[list[list[float]]]) -> str:
    """Serialize 2D MultiLineString coordinates into EWKT-compatible WKT."""
    parts = []
    for line in lines:
        pts = ", ".join(f"{pt[0]} {pt[1]}" for pt in line)
        parts.append(f"({pts})")
    return f"MULTILINESTRING({', '.join(parts)})"


def point_to_wkt(lon: float, lat: float) -> str:
    """Serialize WGS84 lon/lat to WKT Point."""
    return f"POINT({lon} {lat})"


def normalize_ski_rating(rating: str | None) -> float | None:
    """Normalize Toponeige (1.1-5.6) or SAC ski/alpine grades onto a 1.0-5.5 numeric scale."""
    if not rating:
        return None
    cleaned = rating.strip().upper()
    m = _TOPONEIGE_RE.search(cleaned)
    if m:
        return min(5.5, float(m.group(1)))
    for token in cleaned.replace("/", " ").split():
        if token in SAC_SCALE_MAP:
            return SAC_SCALE_MAP[token]
    return None


def parse_gpx_bytes(data: bytes) -> ParsedGpx:
    """Parse GPX XML bytes into coordinates, elevation metrics, and elevation profile."""
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ValueError("GPX file must be UTF-8 encoded") from exc

    try:
        gpx = gpxpy.parse(text)
    except Exception as exc:
        raise ValueError(f"Invalid GPX XML: {exc}") from exc

    lines: list[list[list[float]]] = []
    raw_points: list[tuple[float, float, float | None]] = []

    for track in gpx.tracks:
        for segment in track.segments:
            line: list[list[float]] = []
            for pt in segment.points:
                lon = round(float(pt.longitude), 6)
                lat = round(float(pt.latitude), 6)
                ele = float(pt.elevation) if pt.elevation is not None else None
                line.append([lon, lat])
                raw_points.append((lon, lat, ele))
            if len(line) >= 2:
                lines.append(line)

    for route in gpx.routes:
        line = []
        for rpt in route.points:
            lon = round(float(rpt.longitude), 6)
            lat = round(float(rpt.latitude), 6)
            ele = float(rpt.elevation) if rpt.elevation is not None else None
            line.append([lon, lat])
            raw_points.append((lon, lat, ele))
        if len(line) >= 2:
            lines.append(line)

    if not lines or not raw_points:
        raise ValueError("GPX file contains no valid track or route points")

    start_lon, start_lat, _ = raw_points[0]

    elevations = [pt[2] for pt in raw_points if pt[2] is not None]
    if elevations:
        max_idx = max(
            (idx for idx, pt in enumerate(raw_points) if pt[2] is not None),
            key=lambda idx: raw_points[idx][2] or -9999.0,
        )
        summit_lon, summit_lat, _ = raw_points[max_idx]
    else:
        mid_pt = raw_points[len(raw_points) // 2]
        summit_lon, summit_lat = mid_pt[0], mid_pt[1]

    uphill, downhill = gpx.get_uphill_downhill()
    min_ele, max_ele = gpx.get_elevation_extremes()
    distance_km = compute_lines_distance_km(lines)

    elevation_profile: list[dict[str, float]] = []
    if elevations:
        cum_dist = 0.0
        full_profile: list[dict[str, float]] = []
        prev_lon, prev_lat, prev_ele = raw_points[0]
        if prev_ele is not None:
            full_profile.append({"dist_km": 0.0, "ele_m": round(prev_ele, 1), "slope_deg": 0.0})
        for lon, lat, ele in raw_points[1:]:
            step_km = haversine_km(prev_lon, prev_lat, lon, lat)
            cum_dist += step_km
            if ele is not None:
                slope_deg = 0.0
                if prev_ele is not None and step_km > 0.003:
                    slope_rad = math.atan2(abs(ele - prev_ele), step_km * 1000.0)
                    slope_deg = min(75.0, round(math.degrees(slope_rad), 1))
                full_profile.append(
                    {
                        "dist_km": round(cum_dist, 3),
                        "ele_m": round(ele, 1),
                        "slope_deg": slope_deg,
                    }
                )
                prev_ele = ele
            prev_lon, prev_lat = lon, lat

        if len(full_profile) > 120:
            step = max(1, len(full_profile) // 120)
            elevation_profile = full_profile[::step]
            if elevation_profile[-1] != full_profile[-1]:
                elevation_profile.append(full_profile[-1])
        else:
            elevation_profile = full_profile

    return ParsedGpx(
        lines=lines,
        start_lon=start_lon,
        start_lat=start_lat,
        summit_lon=summit_lon,
        summit_lat=summit_lat,
        elevation_gain_m=round(uphill) if uphill and uphill > 0 else None,
        elevation_loss_m=round(downhill) if downhill and downhill > 0 else None,
        elevation_min_m=round(min_ele) if min_ele is not None else None,
        elevation_max_m=round(max_ele) if max_ele is not None else None,
        distance_km=distance_km,
        elevation_profile=elevation_profile,
    )


def build_gpx_xml(route_title: str, lines: list[list[list[float]]]) -> str:
    """Serialize MultiLineString coordinates into a downloadable GPX XML string."""
    gpx = gpxpy.gpx.GPX()
    gpx.name = route_title
    gpx.creator = "RandoAtlas"
    track = gpxpy.gpx.GPXTrack(name=route_title)
    gpx.tracks.append(track)

    for line in lines:
        segment = gpxpy.gpx.GPXTrackSegment()
        for pt in line:
            segment.points.append(gpxpy.gpx.GPXTrackPoint(latitude=pt[1], longitude=pt[0]))
        track.segments.append(segment)

    return gpx.to_xml()
