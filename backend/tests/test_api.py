import uuid
from datetime import UTC, date, datetime
from types import SimpleNamespace
from typing import Any

import respx
from fastapi.testclient import TestClient

from backend.app.cache import geocode_cache, routes_cache
from backend.app.config import get_settings
from backend.app.database import get_db
from backend.app.main import create_app


class _FakeResult:
    def __init__(self, rows: list[Any] | None = None, scalar: Any = None) -> None:
        self._rows = rows or []
        self._scalar = scalar

    def all(self) -> list[Any]:
        return self._rows

    def first(self) -> Any | None:
        return self._rows[0] if self._rows else None

    def scalar_one(self) -> Any:
        return self._scalar


class _FakeSession:
    def __init__(self, execute_results: list[_FakeResult]) -> None:
        self._results = list(execute_results)
        self.added: list[Any] = []
        self.committed = False

    def execute(self, *_args: Any, **_kwargs: Any) -> _FakeResult:
        if not self._results:
            return _FakeResult()
        return self._results.pop(0)

    def add(self, obj: Any) -> None:
        self.added.append(obj)

    def commit(self) -> None:
        self.committed = True

    def close(self) -> None:
        pass


def _make_sample_route(route_id: uuid.UUID) -> SimpleNamespace:
    outing = SimpleNamespace(
        id=uuid.uuid4(),
        external_id="o-1",
        outing_date=date(2026, 2, 10),
        title="Good powder",
        snow_quality="powder",
        condition_rating="good",
        source_url="https://www.camptocamp.org/outings/1",
    )
    return SimpleNamespace(
        id=route_id,
        source="camptocamp",
        external_id="12345",
        title="Dent d'Oche — Face N",
        massif="Chablais",
        region="Haute-Savoie",
        country="France",
        elevation_gain_m=1020,
        elevation_loss_m=1020,
        elevation_min_m=1200,
        elevation_max_m=2221,
        distance_km=9.4,
        duration_hours=4.0,
        ski_rating="3.2",
        ski_rating_rank=3.2,
        global_rating="AD",
        exposure="E2",
        orientations=["N", "NE"],
        max_slope_deg=38,
        summary="Classic Chablais ski tour.",
        itinerary="Ascend via Refuge de la Dent d'Oche.",
        access_notes="Park at Pre Richard.",
        source_url="https://www.camptocamp.org/routes/12345",
        elevation_profile=[{"dist_km": 0.0, "ele_m": 1200.0, "slope_deg": 0.0}],
        synced_at=datetime.now(UTC),
        outings=[outing],
    )


def test_health_and_routes_endpoints() -> None:
    routes_cache.clear()
    route_id = uuid.uuid4()
    route_obj = _make_sample_route(route_id)

    row_list = SimpleNamespace(
        start_lon=6.72,
        start_lat=46.34,
        summit_lon=6.73,
        summit_lat=46.35,
        track_geojson_raw='{"type":"MultiLineString","coordinates":[[[6.72,46.34],[6.73,46.35]]]}',
        distance_from_start_km=18.5,
        outings_count=1,
    )
    # Build tuple-like access row[0] == route_obj
    class _Row(tuple):  # type: ignore[type-arg]
        def __new__(cls, r: Any, ns: SimpleNamespace) -> "_Row":
            inst = super().__new__(cls, [r])
            for k, v in vars(ns).items():
                setattr(inst, k, v)
            return inst

    fake_db = _FakeSession(
        [
            _FakeResult(scalar=1),  # /api/health
            _FakeResult(rows=[_Row(route_obj, row_list)]),  # /api/routes
            _FakeResult(rows=[_Row(route_obj, row_list)]),  # /api/routes/{id}
            _FakeResult(
                rows=[
                    SimpleNamespace(
                        id=route_obj.outings[0].id,
                        track_geojson_raw=(
                            '{"type":"MultiLineString","coordinates":[[[6.72,46.34],[6.73,46.35]]]}'
                        ),
                    )
                ]
            ),  # outings geoms
            _FakeResult(
                rows=[
                    SimpleNamespace(
                        title=route_obj.title,
                        track_geojson_raw=row_list.track_geojson_raw,
                        start_lon=6.72,
                        start_lat=46.34,
                        summit_lon=6.73,
                        summit_lat=46.35,
                    )
                ]
            ),  # /api/routes/{id}/gpx
        ]
    )

    app = create_app()
    app.dependency_overrides[get_db] = lambda: fake_db
    client = TestClient(app)

    r_health = client.get("/api/health")
    assert r_health.status_code == 200
    assert r_health.json()["routes_count"] == 1

    r_list = client.get("/api/routes?max_radius_km=40&orientations=N")
    assert r_list.status_code == 200
    body = r_list.json()
    assert body["total"] == 1
    assert body["routes"][0]["title"] == "Dent d'Oche — Face N"
    assert body["routes"][0]["has_track"] is True

    r_det = client.get(f"/api/routes/{route_id}")
    assert r_det.status_code == 200
    det = r_det.json()
    assert det["bera_url"].startswith("https://meteofrance.com")
    assert det["slf_url"].startswith("https://www.slf.ch")
    assert "strava.com/maps/global-heatmap" in det["strava_heatmap_url"]
    assert "sport=BackcountrySki" in det["strava_heatmap_url"]
    assert len(det["outings"]) == 1

    r_gpx = client.get(f"/api/routes/{route_id}/gpx")
    assert r_gpx.status_code == 200
    assert "application/gpx+xml" in r_gpx.headers["content-type"]
    assert "<trk>" in r_gpx.text


def test_upload_gpx_and_geocode_and_sync_auth() -> None:
    routes_cache.clear()
    geocode_cache.clear()

    bad_db = _FakeSession([])
    app = create_app()
    app.dependency_overrides[get_db] = lambda: bad_db
    client = TestClient(app)

    # Invalid GPX
    r_bad = client.post(
        "/api/routes/upload-gpx",
        files={"file": ("bad.gpx", b"not-gpx", "application/gpx+xml")},
        data={"title": "Bad Track"},
    )
    assert r_bad.status_code == 400

    # Sync auth check
    r_unauth = client.post("/api/sync", json={"lat": 46.37, "lon": 6.48})
    assert r_unauth.status_code == 401

    settings = get_settings()
    r_wrong = client.post(
        "/api/sync",
        json={"lat": 46.37, "lon": 6.48},
        headers={"X-Sync-Secret": settings.sync_api_secret + "-wrong"},
    )
    assert r_wrong.status_code == 401

    # Geocode proxy mocked
    with respx.mock(assert_all_called=False) as mock:
        mock.get("https://photon.komoot.io/api/").respond(
            200,
            json={
                "features": [
                    {
                        "properties": {
                            "name": "Thonon-les-Bains",
                            "county": "Haute-Savoie",
                            "country": "France",
                        },
                        "geometry": {"type": "Point", "coordinates": [6.4797, 46.3706]},
                    }
                ]
            },
        )
        r_geo = client.get("/api/geocode?q=Thonon")
        assert r_geo.status_code == 200
        assert r_geo.json()[0]["name"] == "Thonon-les-Bains"

        mock.get(
            "https://heatmap-external-a.strava.com/tiles/sport_BackcountrySki/hot/10/531/363.png"
        ).respond(200, content=b"\x89PNG\r\n\x1a\n", headers={"Content-Type": "image/png"})
        r_tile = client.get("/api/tiles/strava/backcountry/10/531/363.png")
        assert r_tile.status_code == 200
        assert r_tile.headers["content-type"] == "image/png"

        r_tile_bad = client.get("/api/tiles/strava/backcountry/12/531/363.png")
        assert r_tile_bad.status_code == 400
