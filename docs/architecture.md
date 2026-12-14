# RandoAtlas — Architecture & Technical Design

## 1. Product Goal
**RandoAtlas** is an interactive 3D topographic web application for discovering, filtering, and inspecting backcountry ski touring routes and GPS tracks around a configurable starting point (default: **Thonon-les-Bains / Chablais**, `46.3706, 6.4797`).

---

## 2. Technology Stack & Hosting Constraints
Selected to satisfy the zero-cost budget on **Render Free Tier** + **Neon Lakebase Postgres**:

| Layer | Choice | Rationale |
| --- | --- | --- |
| **Backend API** | Python 3.11 + **FastAPI** + Uvicorn (`--workers 1`) | User-requested Python backend; synchronous FastAPI route handlers run in AnyIO's threadpool without Windows/PgBouncer async pitfalls, keeping memory footprint low (~80–120 MB) on Render's 512 MB RAM tier. |
| **Database** | **Neon Lakebase Postgres 18** + **PostGIS** (`aws-eu-central-1`) | Serverless Postgres with `GEOGRAPHY(Point, 4326)` and `GEOMETRY(MultiLineString, 4326)` GiST spatial indexes for radius/distance queries. |
| **DB Driver / ORM** | **SQLAlchemy 2.0** + **`psycopg[binary,pool]`** + **GeoAlchemy2** + **Alembic** | Pooled `DATABASE_URL` (`-pooler`) with `prepare_threshold=None` for PgBouncer transaction mode; direct `DATABASE_URL_UNPOOLED` for Alembic migrations. |
| **Frontend** | **Vite + React + TypeScript + Tailwind CSS** | Fast static bundle (`frontend/dist`) served directly by FastAPI on the same Render Web Service port (single service, zero CORS overhead in production). |
| **3D Map Engine** | **MapLibre GL JS** | Free, open-source WebGL 3D terrain rendering using free AWS Mapzen Terrarium elevation tiles, 2D/3D pitch toggle, and multi-source WMTS raster overlays. |
| **GPX Processing** | **`gpxpy`** | Pure-Python GPX parsing, track metric extraction (D+, D-, distance, min/max altitude), and `.gpx` export. |

---

## 3. System Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser (React + TS + MapLibre GL JS 3D)"]
        UI[Filter Sidebar & Route Detail Drawer]
        Map[3D Terrain Canvas]
        Tiles["Free Tile Providers\nIGN • Swisstopo • OpenTopoMap\nAWS Terrarium DEM • Strava Winter"]
        Map -->|Tiles| Tiles
    end

    subgraph Render["Render Web Service (FastAPI + Uvicorn)"]
        Static[Static SPA frontend/dist]
        API["REST API (/api/*)\nRoutes • Detail • GPX • Geocode • Sync"]
        Cache[In-Memory TTL Cache]
        Sync["Server-Side Sync Workers\nCamptocamp v6 • Swisstopo API"]
    end

    subgraph Neon["Neon Lakebase Postgres (PostGIS)"]
        DB["main (prod) / dev (dev & sync)"]
    end

    subgraph External["External Open APIs (Server-Side Only)"]
        C2C[api.camptocamp.org]
        ST[api3.geo.admin.ch]
        Photon[photon.komoot.io]
    end

    UI <-->|JSON / GeoJSON / GPX| API
    Browser -->|GET /| Static
    API <--> Cache
    API <-->|Pooled DATABASE_URL| DB
    Sync -->|Upsert| DB
    Sync -->|EPSG:3857 BBox| C2C
    Sync -->|GeoJSON Envelope| ST
    API -->|Proxied Search| Photon
```

---

## 4. Database Schema (Neon PostGIS)

1. **`routes`**
   - `id` (`UUID`, PK)
   - `source` (`TEXT`: `'camptocamp' | 'swisstopo' | 'gpx'`)
   - `external_id` (`TEXT`, unique with `source`)
   - `title`, `massif`, `region`, `country` (`TEXT`)
   - `start_point` (`GEOGRAPHY(Point, 4326)`, GiST index)
   - `summit_point` (`GEOGRAPHY(Point, 4326)`, nullable)
   - `track_geom` (`GEOMETRY(MultiLineString, 4326)`, nullable, GiST index)
   - `elevation_profile` (`JSONB`, nullable)
   - `elevation_gain_m`, `elevation_loss_m`, `elevation_min_m`, `elevation_max_m` (`INTEGER`)
   - `distance_km`, `duration_hours` (`DOUBLE PRECISION`)
   - `ski_rating` (`TEXT`: Toponeige `1.1–5.6` or SAC `L–EX` / `F–ED`), `ski_rating_rank` (`DOUBLE PRECISION`: normalized `1.0–5.5`)
   - `global_rating`, `exposure` (`TEXT`)
   - `orientations` (`TEXT[]`, GIN index)
   - `max_slope_deg` (`INTEGER`)
   - `summary`, `itinerary`, `access_notes`, `source_url` (`TEXT`)
   - `created_at`, `updated_at`, `synced_at` (`TIMESTAMPTZ`)
2. **`route_outings`**
   - `id` (`UUID`, PK), `route_id` (`UUID` FK -> `routes.id` `ON DELETE CASCADE`)
   - `external_id` (`TEXT`, unique)
   - `outing_date` (`DATE`), `title`, `snow_quality`, `condition_rating`, `source_url` (`TEXT`)
   - `track_geom` (`GEOMETRY(MultiLineString, 4326)`, nullable)
   - `synced_at` (`TIMESTAMPTZ`)
3. **`sync_runs`**
   - `id` (`UUID`, PK), `source`, `status`, `routes_upserted`, `outings_upserted`, `error_message`, `started_at`, `finished_at`.

### Neon Connection & Branch Safety
- **Branches**: Production uses `main`; all local migrations, sync runs, and manual checks run against `dev`. Automated `pytest` suites run against local test fixtures/mocks and never touch Neon `main`.
- **Pooled vs. Direct**:
  - Runtime app queries use `DATABASE_URL` (`-pooler` hostname) with `prepare_threshold=None`, `pool_size=3`, `max_overflow=2`, `pool_pre_ping=True`, `pool_recycle=300`.
  - Alembic migrations use `DATABASE_URL_UNPOOLED` (direct endpoint, no `-pooler`).

---

## 5. Verified Free Map Layers & External Data Sources

All external tile endpoints and API schemas below were live-verified against official endpoints:

### Basemaps & 3D Terrain
- **3D Terrain DEM (AWS Mapzen Terrarium)**:
  `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png` (`encoding: "terrarium"`, `maxzoom: 15`)
- **IGN Plan v2 (France)**:
  `https://data.geopf.fr/wmts?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetTile&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM_0_19&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`
- **IGN Satellite Orthophotos (France)**:
  `https://data.geopf.fr/wmts?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetTile&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM_0_19&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`
- **Swisstopo Pixelkarte Farbe (Switzerland)**:
  `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-farbe/default/current/3857/{z}/{x}/{y}.jpeg`
- **OpenTopoMap**:
  `https://a.tile.opentopomap.org/{z}/{x}/{y}.png`

### Slope >30° & Ski Overlays
- **IGN Mountain Slopes >30° (France)**:
  `https://data.geopf.fr/wmts?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetTile&LAYER=GEOGRAPHICALGRIDSYSTEMS.SLOPES.MOUNTAIN&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`
  *(Note: requires `TILEMATRIXSET=PM` on Géoplateforme).*
- **Swisstopo Slope >30° (Switzerland)**:
  `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.hangneigung-ueber_30/default/current/3857/{z}/{x}/{y}.png`
- **Swisstopo Official Ski Routes (SAC)**:
  `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo-karto.skitouren/default/current/3857/{z}/{x}/{y}.png`
- **Swiss Wildlife Quiet Zones**:
  `https://wmts.geo.admin.ch/1.0.0/ch.bafu.wrz-wildruhezonen_portal/default/current/3857/{z}/{x}/{y}.png`
- **Strava Public Backcountry Ski Heatmap**:
  Optional manual overlay (never auto-enabled on route click) proxied via `/api/tiles/strava/backcountry/{z}/{x}/{y}.png` (`maxzoom: 11`, overzoomed by MapLibre) to `https://heatmap-external-{a,b,c}.strava.com/tiles/sport_BackcountrySki/hot/{z}/{x}/{y}.png` so only backcountry skiing / ski touring activity renders without browser CORS blocks; paired with real Camptocamp community GPS outing tracks and a 1-click Strava Global Heatmap deep-link.

### Server-Side Route Sync & Proxied Search (Never called directly from browser)
- **Camptocamp v6 API**:
  - `GET https://api.camptocamp.org/routes?act=skitouring&bbox={xmin},{ymin},{xmax},{ymax}&limit=100` (EPSG:3857 meters)
  - `GET https://api.camptocamp.org/routes/{document_id}` (detail, waypoints, `geom_detail`, ratings, orientations, locales)
  - `GET https://api.camptocamp.org/outings?r={document_id}&act=skitouring&limit=5` (community snow reports & GPS tracks)
- **Swisstopo Identify API**:
  - `GET https://api3.geo.admin.ch/rest/services/api/MapServer/identify?geometryType=esriGeometryEnvelope&sr=4326&geometryFormat=geojson&layers=all:ch.swisstopo-karto.skitouren` (with `mapExtent`, `imageDisplay`, `tolerance`, filtering for named SAC routes).
- **Photon Geocoder (proxied via `/api/geocode`)**:
  - `GET https://photon.komoot.io/api/?q=...&lat=46.3706&lon=6.4797`

---

## 6. Guardrails & Safety
- **Mountain Safety**: No route or slope is ever labeled "safe." Official avalanche bulletin links (**BERA Météo-France Alpes du Nord / Chablais** and **SLF Switzerland**) are always visible in the header and inside every route detail pop-up.
- **Secrets**: `.env` is gitignored; only `.env.example` is tracked.
- **Render Free Tier Optimization**: 60 s in-memory TTL cache for `/api/routes`, simplified overview geometries in list payloads (`ST_SimplifyPreserveTopology`), GZip compression, single Uvicorn worker, and static SPA serving from the same FastAPI process.
