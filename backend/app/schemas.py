from datetime import date, datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    """Health check response."""

    status: str
    database: str
    routes_count: int


class OutingSummary(BaseModel):
    """Recent ski touring outing / trip report associated with a route."""

    id: UUID
    external_id: str
    outing_date: date | None = None
    title: str | None = None
    snow_quality: str | None = None
    condition_rating: str | None = None
    track_geojson: dict[str, Any] | None = None
    source_url: str | None = None


class RouteSummary(BaseModel):
    """Compact route card + map geometry returned in route discovery queries."""

    id: UUID
    source: str
    external_id: str
    title: str
    massif: str | None = None
    region: str | None = None
    country: str | None = None
    start_lon: float
    start_lat: float
    summit_lon: float | None = None
    summit_lat: float | None = None
    track_geojson: dict[str, Any] | None = None
    has_track: bool = False
    elevation_gain_m: int | None = None
    elevation_loss_m: int | None = None
    elevation_min_m: int | None = None
    elevation_max_m: int | None = None
    distance_km: float | None = None
    duration_hours: float | None = None
    ski_rating: str | None = None
    ski_rating_rank: float | None = None
    global_rating: str | None = None
    exposure: str | None = None
    orientations: list[str] = Field(default_factory=list)
    distance_from_start_km: float | None = None
    outings_count: int = 0
    source_url: str | None = None


class RouteDetail(RouteSummary):
    """Full route detail payload shown in the side pop-up drawer."""

    elevation_profile: list[dict[str, float]] | None = None
    max_slope_deg: int | None = None
    summary: str | None = None
    itinerary: str | None = None
    access_notes: str | None = None
    synced_at: datetime | None = None
    outings: list[OutingSummary] = Field(default_factory=list)
    strava_heatmap_url: str
    bera_url: str
    slf_url: str


class RouteListResponse(BaseModel):
    """Discovery query response containing matching routes and query metadata."""

    total: int
    start_lat: float
    start_lon: float
    routes: list[RouteSummary]


class GeocodeResult(BaseModel):
    """Normalized geocoding search suggestion."""

    name: str
    label: str
    lat: float
    lon: float
    country: str | None = None
    region: str | None = None


class SyncRequest(BaseModel):
    """Payload for triggering a server-side route sync."""

    lat: float = 46.3706
    lon: float = 6.4797
    radius_km: float = Field(default=45.0, ge=5.0, le=120.0)
    sources: list[str] = Field(default_factory=lambda: ["camptocamp", "swisstopo"])
    max_routes: int = Field(default=80, ge=1, le=200)


class SyncResponse(BaseModel):
    """Sync execution summary."""

    status: str
    routes_upserted: int
    outings_upserted: int
