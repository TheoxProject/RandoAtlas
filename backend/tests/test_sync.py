import asyncio
import json

import respx

from backend.app.services.geo import wgs84_to_epsg3857
from backend.app.sync.camptocamp import (
    fetch_camptocamp_routes,
    parse_camptocamp_outing,
    parse_camptocamp_route,
)
from backend.app.sync.swisstopo import fetch_swisstopo_routes, parse_swisstopo_feature


def test_parse_camptocamp_route_and_outing() -> None:
    sx, sy = wgs84_to_epsg3857(6.72, 46.34)
    tx, ty = wgs84_to_epsg3857(6.73, 46.35)
    route_json = {
        "document_id": 12345,
        "locales": [
            {
                "lang": "fr",
                "title_prefix": "Dent d'Oche",
                "title": "Face N",
                "summary": "Classic Chablais tour",
                "description": "Skin up from Bernex.",
                "remarks": "Park at Pre Richard.",
            }
        ],
        "areas": [
            {"area_type": "range", "locales": [{"lang": "en", "title": "Chablais"}]},
            {"area_type": "country", "locales": [{"lang": "en", "title": "France"}]},
        ],
        "geometry": {
            "geom": json.dumps({"type": "Point", "coordinates": [tx, ty]}),
            "geom_detail": json.dumps({"type": "LineString", "coordinates": [[sx, sy], [tx, ty]]}),
        },
        "associations": {
            "waypoints": [
                {
                    "waypoint_type": "access",
                    "elevation": 1200,
                    "geometry": {"geom": json.dumps({"type": "Point", "coordinates": [sx, sy]})},
                },
                {
                    "waypoint_type": "summit",
                    "elevation": 2221,
                    "geometry": {"geom": json.dumps({"type": "Point", "coordinates": [tx, ty]})},
                },
            ]
        },
        "height_diff_up": 1020,
        "height_diff_down": 1020,
        "elevation_min": 1200,
        "elevation_max": 2221,
        "ski_rating": "3.2",
        "ski_exposition": "E2",
        "orientations": ["N", "NE"],
    }

    parsed = parse_camptocamp_route(route_json)
    assert parsed is not None
    assert parsed["external_id"] == "12345"
    assert parsed["massif"] == "Chablais"
    assert parsed["ski_rating_rank"] == 3.2
    assert parsed["orientations"] == ["N", "NE"]
    assert parsed["track_wkt"] is not None
    assert parsed["track_wkt"].startswith("MULTILINESTRING(")

    outing_json = {
        "document_id": 99999,
        "date_start": "2026-02-14",
        "condition_rating": "good",
        "snow_quality": "powder",
        "locales": [{"lang": "en", "title": "Great powder"}],
        "geometry": {
            "geom_detail": json.dumps({"type": "LineString", "coordinates": [[sx, sy], [tx, ty]]})
        },
    }
    oparsed = parse_camptocamp_outing(outing_json)
    assert oparsed is not None
    assert oparsed["snow_quality"] == "powder"
    assert str(oparsed["outing_date"]) == "2026-02-14"


def test_parse_swisstopo_feature_filters_unnamed() -> None:
    unnamed = {
        "featureId": 1,
        "properties": {"target_name": None, "name_en": "No route information available"},
        "geometry": {"type": "LineString", "coordinates": [[6.8, 46.2], [6.81, 46.21]]},
    }
    assert parse_swisstopo_feature(unnamed) is None

    named = {
        "featureId": 40767,
        "properties": {
            "target_name": "Le Linleu",
            "target_altitude": 2094,
            "name_fr": "De Torgon, par le col d'Outanne",
            "difficulty_de": "ZS-",
            "difficulty_en": "AD-",
            "ascent_altitude": "900",
            "descent_altitude": "900",
            "ascent_time_label": "03:30 h",
            "url_sac_en": "https://www.sac-cas.ch/en/test",
            "source_txt": "©swisstopo",
        },
        "geometry": {"type": "LineString", "coordinates": [[6.82, 46.30], [6.84, 46.32]]},
    }
    parsed = parse_swisstopo_feature(named)
    assert parsed is not None
    assert parsed["source"] == "swisstopo"
    assert parsed["title"].startswith("Le Linleu")
    assert parsed["ski_rating_rank"] == 3.0
    assert parsed["elevation_max_m"] == 2094
    assert parsed["duration_hours"] == 3.5


def test_fetch_camptocamp_and_swisstopo_mocked() -> None:
    async def _run() -> None:
        with respx.mock(assert_all_called=False) as mock:
            mock.get("https://api.camptocamp.org/routes").respond(
                200, json={"total": 1, "documents": [{"document_id": 1001}]}
            )
            sx, sy = wgs84_to_epsg3857(6.6, 46.3)
            mock.get("https://api.camptocamp.org/routes/1001").respond(
                200,
                json={
                    "document_id": 1001,
                    "locales": [{"lang": "en", "title": "Mock Peak"}],
                    "geometry": {"geom": json.dumps({"type": "Point", "coordinates": [sx, sy]})},
                    "orientations": ["N"],
                },
            )
            mock.get("https://api.camptocamp.org/outings").respond(200, json={"documents": []})
            bundles = await fetch_camptocamp_routes(46.37, 6.48, 30.0, max_routes=5)
            assert len(bundles) == 1

            mock.get("https://api3.geo.admin.ch/rest/services/api/MapServer/identify").respond(
                200,
                json={
                    "results": [
                        {
                            "featureId": 55,
                            "properties": {
                                "target_name": "Cornettes de Bise",
                                "difficulty_de": "WS+",
                            },
                            "geometry": {
                                "type": "LineString",
                                "coordinates": [[6.78, 46.33], [6.79, 46.34]],
                            },
                        }
                    ]
                },
            )
            feats = await fetch_swisstopo_routes(46.37, 6.48, 35.0)
            assert len(feats) == 1

    asyncio.run(_run())
