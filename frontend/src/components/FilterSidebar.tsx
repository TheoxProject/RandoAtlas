import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  ExternalLink,
  Filter,
  MapPin,
  RotateCcw,
  Search,
  Star,
  Upload,
} from 'lucide-react';
import { geocodePlace } from '../api/client';
import { AVALANCHE_BULLETINS, START_POINT_PRESETS } from '../config/mapLayers';
import type {
  AspectDirection,
  GeocodeResult,
  RouteFilterState,
  RouteSummary,
} from '../types/route';
import { AspectCompass } from './AspectCompass';

interface FilterSidebarProps {
  filters: RouteFilterState;
  routes: RouteSummary[];
  loading: boolean;
  error: string | null;
  selectedRouteId: string | null;
  pickingStartPoint: boolean;
  favoriteIds: string[];
  onChangeFilters: (next: RouteFilterState) => void;
  onResetFilters: () => void;
  onTogglePickStartPoint: () => void;
  onSelectRoute: (routeId: string) => void;
  onToggleFavorite: (routeId: string) => void;
  onOpenUploadModal: () => void;
}

const EXPOSURES = ['E1', 'E2', 'E3', 'E4'];

function gradeColor(rank: number | null): string {
  if (rank === null) return 'bg-slate-800 text-slate-300';
  if (rank < 2.5) return 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/30';
  if (rank < 3.5) return 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/30';
  if (rank < 4.5) return 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/30';
  return 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/30';
}

export function FilterSidebar({
  filters,
  routes,
  loading,
  error,
  selectedRouteId,
  pickingStartPoint,
  favoriteIds,
  onChangeFilters,
  onResetFilters,
  onTogglePickStartPoint,
  onSelectRoute,
  onToggleFavorite,
  onOpenUploadModal,
}: FilterSidebarProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [geoQuery, setGeoQuery] = useState('');
  const [geoResults, setGeoResults] = useState<GeocodeResult[]>([]);
  const [geoLoading, setGeoLoading] = useState(false);

  useEffect(() => {
    const trimmed = geoQuery.trim();
    if (trimmed.length < 2) {
      setGeoResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setGeoLoading(true);
      try {
        const res = await geocodePlace(trimmed);
        setGeoResults(res);
      } catch {
        setGeoResults([]);
      } finally {
        setGeoLoading(false);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [geoQuery]);

  const toggleOrientation = (dir: AspectDirection) => {
    const exists = filters.orientations.includes(dir);
    const next = exists
      ? filters.orientations.filter((o) => o !== dir)
      : [...filters.orientations, dir];
    onChangeFilters({ ...filters, orientations: next });
  };

  const toggleExposure = (exp: string) => {
    const exists = filters.exposures.includes(exp);
    const next = exists
      ? filters.exposures.filter((e) => e !== exp)
      : [...filters.exposures, exp];
    onChangeFilters({ ...filters, exposures: next });
  };

  if (collapsed) {
    return (
      <div className="absolute top-4 left-4 z-20 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="flex items-center gap-2 rounded-xl border border-white/10 bg-slate-950/90 px-3.5 py-2.5 text-sm font-semibold text-white shadow-xl backdrop-blur-md transition hover:bg-slate-900"
        >
          <ChevronRight className="h-4 w-4 text-sky-400" />
          <span>RandoAtlas</span>
          <span className="rounded-full bg-sky-500/20 px-2 py-0.5 font-mono-tabular text-xs text-sky-300">
            {routes.length}
          </span>
        </button>
      </div>
    );
  }

  return (
    <aside className="absolute top-3 bottom-3 left-3 z-20 flex w-[336px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-950/90 shadow-2xl backdrop-blur-xl">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/40">
              ▲
            </span>
            <h1 className="font-display text-base font-bold tracking-tight text-white">
              RandoAtlas
            </h1>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400">
            Chablais &amp; Alps 3D Ski Touring Discovery
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenUploadModal}
            className="flex items-center gap-1 rounded-lg bg-sky-500/15 px-2.5 py-1.5 text-xs font-semibold text-sky-200 ring-1 ring-sky-400/30 transition hover:bg-sky-500/25"
            title="Upload GPX Track"
          >
            <Upload className="h-3.5 w-3.5" />
            GPX
          </button>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
            title="Collapse sidebar"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Quick Mountain Safety Bulletins Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-amber-500/10 px-3.5 py-2 text-[11px]">
        <span className="flex items-center gap-1.5 font-medium text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          Avalanche Bulletins:
        </span>
        <div className="flex items-center gap-2">
          <a
            href={AVALANCHE_BULLETINS.beraUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-amber-300 underline-offset-2 hover:underline"
          >
            BERA FR <ExternalLink className="h-2.5 w-2.5" />
          </a>
          <span className="text-slate-600">|</span>
          <a
            href={AVALANCHE_BULLETINS.slfUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-amber-300 underline-offset-2 hover:underline"
          >
            SLF CH <ExternalLink className="h-2.5 w-2.5" />
          </a>
        </div>
      </div>

      {/* Scrollable Filter + Route List Container */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
        {/* Starting Point Card */}
        <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <MapPin className="h-3.5 w-3.5 text-sky-400" />
              Start: <span className="text-sky-300">{filters.startName}</span>
            </span>
            <button
              type="button"
              onClick={onTogglePickStartPoint}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                pickingStartPoint
                  ? 'bg-sky-500 text-slate-950'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <Crosshair className="h-3 w-3" />
              {pickingStartPoint ? 'Click Map...' : 'Pick on Map'}
            </button>
          </div>

          {/* Town Search */}
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={geoQuery}
              onChange={(e) => setGeoQuery(e.target.value)}
              placeholder="Change starting town (e.g. Morzine)..."
              className="w-full rounded-lg border border-white/10 bg-slate-950/90 py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />
            {(geoLoading || geoResults.length > 0) && (
              <div className="absolute right-0 left-0 z-30 mt-1 max-h-44 overflow-y-auto rounded-lg border border-white/15 bg-slate-950 shadow-xl">
                {geoLoading && (
                  <div className="px-3 py-2 text-[11px] text-slate-400">Searching places...</div>
                )}
                {geoResults.map((place, idx) => (
                  <button
                    key={`${place.name}-${idx}`}
                    type="button"
                    onClick={() => {
                      onChangeFilters({
                        ...filters,
                        startLat: place.lat,
                        startLon: place.lon,
                        startName: place.name,
                      });
                      setGeoQuery('');
                      setGeoResults([]);
                    }}
                    className="block w-full border-b border-white/5 px-3 py-2 text-left text-xs text-slate-200 transition last:border-0 hover:bg-sky-500/20"
                  >
                    {place.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Quick Presets */}
          <div className="mt-2 flex flex-wrap gap-1">
            {START_POINT_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() =>
                  onChangeFilters({
                    ...filters,
                    startLat: preset.lat,
                    startLon: preset.lon,
                    startName: preset.name,
                  })
                }
                className={`rounded-md px-2 py-0.5 text-[10px] font-medium transition ${
                  filters.startName === preset.name
                    ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/40'
                    : 'bg-slate-800/80 text-slate-400 hover:text-slate-200'
                }`}
              >
                {preset.name}
              </button>
            ))}
          </div>

          {/* Radius Slider */}
          <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-300">
            <span>Max Search Radius</span>
            <span className="font-mono-tabular font-semibold text-sky-300">
              {filters.maxRadiusKm} km
            </span>
          </div>
          <input
            type="range"
            min={5}
            max={100}
            step={5}
            value={filters.maxRadiusKm}
            onChange={(e) =>
              onChangeFilters({ ...filters, maxRadiusKm: Number(e.target.value) })
            }
            className="mt-1 w-full accent-sky-400"
          />
        </div>

        {/* Keyword Search & Filter Toggle */}
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={filters.q}
              onChange={(e) => onChangeFilters({ ...filters, q: e.target.value })}
              placeholder="Search peak, massif, route..."
              className="w-full rounded-lg border border-white/10 bg-slate-900/90 py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setFiltersExpanded((v) => !v)}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              filtersExpanded
                ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                : 'border-white/10 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Filter className="h-3.5 w-3.5" />
            Filters
          </button>
          <button
            type="button"
            onClick={onResetFilters}
            className="rounded-lg border border-white/10 bg-slate-900 p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
            title="Reset all filters"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Collapsible Mountain Filters */}
        {filtersExpanded && (
          <div className="space-y-3 rounded-xl border border-white/10 bg-slate-900/70 p-3 text-xs">
            {/* Elevation Gain D+ & Max Altitude */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[10px] font-medium uppercase text-slate-400">
                  Min D+ (m)
                </label>
                <input
                  type="number"
                  step={100}
                  min={0}
                  placeholder="0"
                  value={filters.minGain ?? ''}
                  onChange={(e) =>
                    onChangeFilters({
                      ...filters,
                      minGain: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  className="w-full rounded-md border border-white/10 bg-slate-950 px-2 py-1 font-mono-tabular text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-medium uppercase text-slate-400">
                  Max D+ (m)
                </label>
                <input
                  type="number"
                  step={100}
                  min={0}
                  placeholder="Any"
                  value={filters.maxGain ?? ''}
                  onChange={(e) =>
                    onChangeFilters({
                      ...filters,
                      maxGain: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  className="w-full rounded-md border border-white/10 bg-slate-950 px-2 py-1 font-mono-tabular text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[10px] font-medium uppercase text-slate-400">
                  Max Alt ≥ (m)
                </label>
                <input
                  type="number"
                  step={100}
                  min={0}
                  placeholder="Any"
                  value={filters.minAlt ?? ''}
                  onChange={(e) =>
                    onChangeFilters({
                      ...filters,
                      minAlt: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  className="w-full rounded-md border border-white/10 bg-slate-950 px-2 py-1 font-mono-tabular text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-medium uppercase text-slate-400">
                  Max Dist (km)
                </label>
                <input
                  type="number"
                  step={1}
                  min={0}
                  placeholder="Any"
                  value={filters.maxDist ?? ''}
                  onChange={(e) =>
                    onChangeFilters({
                      ...filters,
                      maxDist: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  className="w-full rounded-md border border-white/10 bg-slate-950 px-2 py-1 font-mono-tabular text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                />
              </div>
            </div>

            {/* Ski Difficulty Grade Range */}
            <div>
              <div className="mb-1 flex items-center justify-between text-[11px] text-slate-300">
                <span>Ski Grade (Toponeige / SAC)</span>
                <span className="font-mono-tabular text-sky-300">
                  {filters.minGrade.toFixed(1)} – {filters.maxGrade.toFixed(1)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={1.0}
                  max={5.5}
                  step={0.1}
                  value={filters.minGrade}
                  onChange={(e) =>
                    onChangeFilters({
                      ...filters,
                      minGrade: Math.min(Number(e.target.value), filters.maxGrade),
                    })
                  }
                  className="w-full accent-emerald-400"
                />
                <input
                  type="range"
                  min={1.0}
                  max={5.5}
                  step={0.1}
                  value={filters.maxGrade}
                  onChange={(e) =>
                    onChangeFilters({
                      ...filters,
                      maxGrade: Math.max(Number(e.target.value), filters.minGrade),
                    })
                  }
                  className="w-full accent-amber-400"
                />
              </div>
            </div>

            {/* Exposure + Favorites */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <span className="mr-1 text-[10px] font-medium uppercase text-slate-400">Exp:</span>
                {EXPOSURES.map((exp) => (
                  <button
                    key={exp}
                    type="button"
                    onClick={() => toggleExposure(exp)}
                    className={`rounded px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold transition ${
                      filters.exposures.includes(exp)
                        ? 'bg-sky-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {exp}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() =>
                  onChangeFilters({ ...filters, onlyFavorites: !filters.onlyFavorites })
                }
                className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                  filters.onlyFavorites
                    ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/40'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <Star className="h-3 w-3" />
                Saved ({favoriteIds.length})
              </button>
            </div>

            {/* Interactive 8-Point Aspect Compass */}
            <div className="flex items-center justify-between border-t border-white/10 pt-2.5">
              <div>
                <div className="text-[11px] font-semibold text-slate-200">Slope Aspect</div>
                <div className="mt-0.5 text-[10px] text-slate-400">
                  {filters.orientations.length > 0
                    ? `Selected: ${filters.orientations.join(', ')}`
                    : 'All aspects'}
                </div>
              </div>
              <AspectCompass
                selected={filters.orientations}
                onToggle={toggleOrientation}
                size={104}
              />
            </div>
          </div>
        )}

        {/* Route Results Header */}
        <div className="flex items-center justify-between pt-1 text-xs">
          <span className="font-semibold text-slate-200">
            {loading ? 'Loading routes...' : `${routes.length} routes found`}
          </span>
          <select
            value={filters.sort}
            onChange={(e) =>
              onChangeFilters({
                ...filters,
                sort: e.target.value as RouteFilterState['sort'],
              })
            }
            className="rounded-md border border-white/10 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 focus:border-sky-400 focus:outline-none"
          >
            <option value="distance">Nearest first</option>
            <option value="gain">Highest D+</option>
            <option value="altitude">Highest Summit</option>
            <option value="grade">Hardest Grade</option>
          </select>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        {/* Route Cards */}
        <div className="space-y-2 pb-2">
          {!loading && routes.length === 0 && (
            <div className="rounded-xl border border-white/10 bg-slate-900/50 p-4 text-center text-xs text-slate-400">
              No ski touring routes match these filters. Try increasing your radius or resetting
              filters.
            </div>
          )}

          {routes.map((route) => {
            const active = route.id === selectedRouteId;
            const fav = favoriteIds.includes(route.id);
            return (
              <div
                key={route.id}
                onClick={() => onSelectRoute(route.id)}
                className={`cursor-pointer rounded-xl border p-3 transition ${
                  active
                    ? 'border-sky-400/70 bg-sky-500/12 shadow-lg'
                    : 'border-white/8 bg-slate-900/70 hover:border-white/20 hover:bg-slate-900'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-xs font-semibold leading-snug text-white">
                    {route.title}
                  </h3>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(route.id);
                    }}
                    className="shrink-0 text-slate-500 hover:text-amber-300"
                    title="Bookmark route"
                  >
                    <Star
                      className={`h-3.5 w-3.5 ${
                        fav ? 'fill-amber-400 text-amber-400' : ''
                      }`}
                    />
                  </button>
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                  {route.massif && <span>{route.massif}</span>}
                  {route.distance_from_start_km !== null && (
                    <span className="font-mono-tabular text-slate-300">
                      • {route.distance_from_start_km} km away
                    </span>
                  )}
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 uppercase text-slate-400">
                    {route.source}
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                  {route.ski_rating && (
                    <span
                      className={`rounded-md px-1.5 py-0.5 font-mono-tabular font-semibold ${gradeColor(
                        route.ski_rating_rank,
                      )}`}
                    >
                      {route.ski_rating}
                    </span>
                  )}
                  {route.elevation_gain_m !== null && (
                    <span className="rounded-md bg-slate-800 px-1.5 py-0.5 font-mono-tabular text-slate-200">
                      +{route.elevation_gain_m}m
                    </span>
                  )}
                  {route.elevation_max_m !== null && (
                    <span className="rounded-md bg-slate-800 px-1.5 py-0.5 font-mono-tabular text-slate-200">
                      {route.elevation_max_m}m
                    </span>
                  )}
                  {route.orientations.length > 0 && (
                    <span className="rounded-md bg-slate-800/80 px-1.5 py-0.5 font-mono-tabular text-sky-300">
                      {route.orientations.slice(0, 3).join('/')}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
