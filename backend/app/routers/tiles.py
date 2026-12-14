import httpx
from fastapi import APIRouter, HTTPException, Response

from backend.app.cache import TTLCache

router = APIRouter(prefix="/tiles", tags=["tiles"])

_tile_cache = TTLCache(ttl_seconds=86400.0, max_entries=512)
_STRAVA_HOSTS = ("a", "b", "c")


@router.get("/strava/backcountry/{z}/{x}/{y}.png")
@router.get("/strava/{z}/{x}/{y}.png")
def proxy_strava_backcountry_tile(z: int, x: int, y: int) -> Response:
    """Proxy public Strava BackcountrySki heatmap tiles (z <= 11) to avoid browser CORS blocks."""
    if z < 0 or z > 11:
        raise HTTPException(status_code=400, detail="Zoom level must be between 0 and 11")
    max_coord = (1 << z) - 1
    if x < 0 or x > max_coord or y < 0 or y > max_coord:
        raise HTTPException(status_code=400, detail="Tile coordinates out of range")

    cache_key = f"strava:backcountry:{z}:{x}:{y}"
    cached = _tile_cache.get(cache_key)
    if isinstance(cached, bytes):
        return Response(
            content=cached,
            media_type="image/png",
            headers={"Cache-Control": "public, max-age=3600"},
        )

    host = _STRAVA_HOSTS[(x + y) % len(_STRAVA_HOSTS)]
    url = f"https://heatmap-external-{host}.strava.com/tiles/sport_BackcountrySki/hot/{z}/{x}/{y}.png"

    try:
        with httpx.Client(
            timeout=10.0,
            headers={"User-Agent": "RandoAtlas/1.0"},
        ) as client:
            resp = client.get(url)
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Upstream tile error: {exc}") from exc

    if resp.status_code == 404:
        raise HTTPException(status_code=404, detail="Tile not found")
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail=f"Upstream tile status {resp.status_code}")

    _tile_cache.set(cache_key, resp.content)
    return Response(
        content=resp.content,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=3600"},
    )
