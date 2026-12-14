import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchRouteDetail, fetchRoutes } from './api/client';
import { FilterSidebar } from './components/FilterSidebar';
import { GpxUploadModal } from './components/GpxUploadModal';
import { MapCanvas } from './components/MapCanvas';
import { RouteDrawer } from './components/RouteDrawer';
import { DEFAULT_START_POINT } from './config/mapLayers';
import { useFavorites } from './hooks/useFavorites';
import type { RouteDetail, RouteFilterState, RouteSummary } from './types/route';

const INITIAL_FILTERS: RouteFilterState = {
  startLat: DEFAULT_START_POINT.lat,
  startLon: DEFAULT_START_POINT.lon,
  startName: DEFAULT_START_POINT.name,
  maxRadiusKm: 45,
  minGain: null,
  maxGain: null,
  minAlt: null,
  maxAlt: null,
  minDist: null,
  maxDist: null,
  minGrade: 1.0,
  maxGrade: 5.5,
  exposures: [],
  orientations: [],
  sources: ['camptocamp', 'swisstopo', 'gpx'],
  q: '',
  sort: 'distance',
  onlyFavorites: false,
};

export function App() {
  const [filters, setFilters] = useState<RouteFilterState>(INITIAL_FILTERS);
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<RouteDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [pickingStartPoint, setPickingStartPoint] = useState(false);
  const [stravaEnabled, setStravaEnabled] = useState(false);
  const [enabledOutingIds, setEnabledOutingIds] = useState<string[]>([]);
  const [uploadOpen, setUploadOpen] = useState(false);

  const { favoriteIds, toggleFavorite, isFavorite } = useFavorites();

  const loadRoutes = useCallback(async (activeFilters: RouteFilterState) => {
    setLoadingList(true);
    setListError(null);
    try {
      const resp = await fetchRoutes(activeFilters);
      setRoutes(resp.routes);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Failed to load routes');
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadRoutes(filters);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [filters, loadRoutes]);

  const visibleRoutes = useMemo(() => {
    if (!filters.onlyFavorites) return routes;
    return routes.filter((r) => favoriteIds.includes(r.id));
  }, [routes, filters.onlyFavorites, favoriteIds]);

  const handleSelectRoute = useCallback(
    async (routeId: string) => {
      setSelectedRouteId(routeId);
      setLoadingDetail(true);
      // Auto-enable Strava Winter Heatmap when a route/summit is selected
      setStravaEnabled(true);
      try {
        const detail = await fetchRouteDetail(routeId, filters.startLat, filters.startLon);
        setSelectedDetail(detail);
        setEnabledOutingIds(
          detail.outings.filter((o) => o.track_geojson !== null).map((o) => o.id),
        );
      } catch {
        setSelectedDetail(null);
      } finally {
        setLoadingDetail(false);
      }
    },
    [filters.startLat, filters.startLon],
  );

  const handleCloseDrawer = () => {
    setSelectedRouteId(null);
    setSelectedDetail(null);
    setEnabledOutingIds([]);
  };

  const handlePickStartPoint = (lat: number, lon: number) => {
    setPickingStartPoint(false);
    setFilters((prev) => ({
      ...prev,
      startLat: lat,
      startLon: lon,
      startName: `${lat.toFixed(3)}, ${lon.toFixed(3)}`,
    }));
  };

  const handleToggleOutingTrack = (outingId: string) => {
    setEnabledOutingIds((prev) =>
      prev.includes(outingId) ? prev.filter((id) => id !== outingId) : [...prev, outingId],
    );
  };

  const handleUploadedGpx = (created: RouteDetail) => {
    void loadRoutes(filters);
    setSelectedRouteId(created.id);
    setSelectedDetail(created);
    setStravaEnabled(true);
  };

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-slate-950">
      <MapCanvas
        routes={visibleRoutes}
        selectedRouteId={selectedRouteId}
        selectedDetail={selectedDetail}
        enabledOutingIds={enabledOutingIds}
        startLat={filters.startLat}
        startLon={filters.startLon}
        maxRadiusKm={filters.maxRadiusKm}
        pickingStartPoint={pickingStartPoint}
        stravaEnabled={stravaEnabled}
        onToggleStrava={setStravaEnabled}
        onSelectRoute={handleSelectRoute}
        onPickStartPoint={handlePickStartPoint}
      />

      <FilterSidebar
        filters={filters}
        routes={visibleRoutes}
        loading={loadingList}
        error={listError}
        selectedRouteId={selectedRouteId}
        pickingStartPoint={pickingStartPoint}
        favoriteIds={favoriteIds}
        onChangeFilters={setFilters}
        onResetFilters={() => setFilters(INITIAL_FILTERS)}
        onTogglePickStartPoint={() => setPickingStartPoint((v) => !v)}
        onSelectRoute={handleSelectRoute}
        onToggleFavorite={toggleFavorite}
        onOpenUploadModal={() => setUploadOpen(true)}
      />

      <RouteDrawer
        detail={selectedDetail}
        loading={loadingDetail}
        isFavorite={selectedRouteId ? isFavorite(selectedRouteId) : false}
        stravaEnabled={stravaEnabled}
        enabledOutingIds={enabledOutingIds}
        onClose={handleCloseDrawer}
        onToggleFavorite={toggleFavorite}
        onToggleStrava={setStravaEnabled}
        onToggleOutingTrack={handleToggleOutingTrack}
      />

      <GpxUploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={handleUploadedGpx}
      />
    </main>
  );
}

export default App;
