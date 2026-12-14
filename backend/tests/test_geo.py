import math

import pytest

from backend.app.services.geo import (
    bbox_from_point,
    build_gpx_xml,
    compute_lines_distance_km,
    epsg3857_to_wgs84,
    extract_multilinestring,
    normalize_ski_rating,
    parse_gpx_bytes,
    reproject_geojson_3857_to_4326,
    wgs84_to_epsg3857,
)


def test_web_mercator_roundtrip() -> None:
    lon, lat = 6.4797, 46.3706
    x, y = wgs84_to_epsg3857(lon, lat)
    rlon, rlat = epsg3857_to_wgs84(x, y)
    assert math.isclose(rlon, lon, abs_tol=1e-4)
    assert math.isclose(rlat, lat, abs_tol=1e-4)


def test_reproject_geojson_3857_to_4326() -> None:
    x0, y0 = wgs84_to_epsg3857(6.6, 46.2)
    x1, y1 = wgs84_to_epsg3857(6.7, 46.3)
    geom = {"type": "LineString", "coordinates": [[x0, y0, 1200], [x1, y1, 1800]]}
    out = reproject_geojson_3857_to_4326(geom)
    lines = extract_multilinestring(out)
    assert lines is not None
    assert len(lines) == 1
    assert len(lines[0]) == 2
    assert math.isclose(lines[0][0][0], 6.6, abs_tol=1e-3)
    assert math.isclose(lines[0][1][1], 46.3, abs_tol=1e-3)


def test_bbox_from_point_and_distance() -> None:
    min_lon, min_lat, max_lon, max_lat = bbox_from_point(46.3706, 6.4797, 30.0)
    assert min_lon < 6.4797 < max_lon
    assert min_lat < 46.3706 < max_lat
    dist = compute_lines_distance_km([[[6.4797, 46.3706], [6.6797, 46.3706]]])
    assert 14.0 < dist < 17.0


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("1.2", 1.2),
        ("3.3", 3.3),
        ("5.6", 5.5),
        ("WS+", 2.6),
        ("ZS-", 3.0),
        ("AD-", 3.0),
        ("PD+", 2.6),
        ("S", 4.3),
        ("EX", 5.5),
        (None, None),
        ("unknown", None),
    ],
)
def test_normalize_ski_rating(raw: str | None, expected: float | None) -> None:
    assert normalize_ski_rating(raw) == expected


def test_gpx_parse_and_build_roundtrip() -> None:
    gpx_xml = b"""<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Test">
  <trk>
    <name>Dent d'Oche</name>
    <trkseg>
      <trkpt lat="46.3400" lon="6.7300"><ele>1400</ele></trkpt>
      <trkpt lat="46.3450" lon="6.7320"><ele>1800</ele></trkpt>
      <trkpt lat="46.3510" lon="6.7350"><ele>2221</ele></trkpt>
    </trkseg>
  </trk>
</gpx>
"""

    parsed = parse_gpx_bytes(gpx_xml)
    assert parsed.elevation_min_m == 1400
    assert parsed.elevation_max_m == 2221
    assert parsed.elevation_gain_m == 821
    assert parsed.distance_km > 1.0
    assert math.isclose(parsed.summit_lat, 46.3510, abs_tol=1e-4)
    assert len(parsed.elevation_profile) == 3

    exported = build_gpx_xml("Dent d'Oche", parsed.lines)
    assert "<trk>" in exported
    assert "Dent d'Oche" in exported


def test_parse_gpx_invalid() -> None:
    with pytest.raises(ValueError):
        parse_gpx_bytes(b"not-xml")
