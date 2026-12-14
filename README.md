# RandoAtlas

Interactive 3D topographic ski touring discovery map centered on **Thonon-les-Bains / Chablais** (`46.3706, 6.4797`), backed by **Neon Lakebase Postgres (PostGIS)** and deployable on **Render**.

## Key Features
- **3D Alpine Map (MapLibre GL JS + AWS Terrarium DEM)** with 2D/3D toggle, switchable free Franco-Swiss basemaps (**IGN Plan v2**, **Swisstopo Pixelkarte**, **OpenTopoMap**, **IGN Satellite**), and toggleable **>30° slope overlays** (IGN & Swisstopo).
- **Server-Side Route & Track Sync**: Fetches and caches ski touring routes and recent community GPS outings from **Camptocamp** and **Swisstopo** (`ch.swisstopo-karto.skitouren`) into Neon PostGIS.
- **Discovery Filters**: Configurable starting point (town search, click-on-map, presets) + radius filter, elevation gain (D+), altitude, distance, normalized ski grade (Toponeige & SAC), exposure, 8-point aspect compass, and keyword search.
- **Route Detail Side Drawer**: Full metrics, aspect rose, itinerary & access notes, recent outings with overlaid GPS tracks, auto-enabled **Strava Public Winter Heatmap** + 1-click Strava deep-link, `.gpx` download, and direct links to official **BERA Météo-France** & **SLF** avalanche bulletins.
- **Custom GPX Upload**: Upload personal `.gpx` tracks to store and inspect in 3D.

## Local Development

### 1. Environment Setup
Copy `.env.example` to `.env` and fill in your Neon **dev** branch pooled (`DATABASE_URL`) and unpooled (`DATABASE_URL_UNPOOLED`) connection strings.

### 2. Backend Setup & Database Migration
```bash
uv sync --extra dev
uv run alembic upgrade head
uv run python -m backend.app.cli sync --lat 46.3706 --lon 6.4797 --radius-km 45 --sources camptocamp,swisstopo --max-routes 80
```

### 3. Frontend Setup & Build
```bash
cd frontend
npm install
npm run build
```

### 4. Run Locally
- Production-like single server:
  ```bash
  uv run uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
  ```
- Dev hot-reload (run backend on `:8000` and Vite on `:5173`):
  ```bash
  cd frontend && npm run dev
  ```

### 5. Verification
```bash
uv run pytest -v
uv run ruff check backend
uv run mypy backend
cd frontend && npm run lint && npm run typecheck && npm run build
```

## Architecture & Deployment
See [docs/architecture.md](docs/architecture.md) and [render.yaml](render.yaml) for Render Free Tier deployment configuration.
