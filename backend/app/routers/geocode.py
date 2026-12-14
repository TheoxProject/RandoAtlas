import httpx
from fastapi import APIRouter, HTTPException, Query

from backend.app.cache import geocode_cache
from backend.app.config import get_settings
from backend.app.schemas import GeocodeResult

router = APIRouter(prefix="/geocode", tags=["geocode"])

PHOTON_URL = "https://photon.komoot.io/api/"


@router.get("", response_model=list[GeocodeResult])
def geocode_place(
    q: str = Query(..., min_length=2, max_length=100),
    limit: int = Query(default=6, ge=1, le=10),
) -> list[GeocodeResult]:
    """Server-side proxy to Photon (OSM) geocoder biased around the Alps."""
    query = q.strip()
    cache_key = f"geo:{query.lower()}:{limit}"
    cached = geocode_cache.get(cache_key)
    if isinstance(cached, list):
        return cached

    settings = get_settings()
    try:
        with httpx.Client(
            timeout=10.0,
            headers={"User-Agent": "RandoAtlas/1.0"},
        ) as client:
            resp = client.get(
                PHOTON_URL,
                params={
                    "q": query,
                    "lat": settings.default_start_lat,
                    "lon": settings.default_start_lon,
                    "limit": limit,
                },
            )
            resp.raise_for_status()
            features = resp.json().get("features") or []
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Geocoding upstream error: {exc}") from exc

    results: list[GeocodeResult] = []
    for feat in features:
        props = feat.get("properties") or {}
        coords = (feat.get("geometry") or {}).get("coordinates") or []
        if len(coords) < 2:
            continue
        name = str(props.get("name") or query)
        region = props.get("county") or props.get("state")
        country = props.get("country")
        parts = [p for p in (name, region, country) if p]
        results.append(
            GeocodeResult(
                name=name,
                label=", ".join(parts),
                lon=float(coords[0]),
                lat=float(coords[1]),
                country=str(country) if country else None,
                region=str(region) if region else None,
            )
        )

    geocode_cache.set(cache_key, results)
    return results
