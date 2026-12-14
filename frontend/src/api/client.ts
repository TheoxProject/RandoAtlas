import type {
  GeocodeResult,
  RouteDetail,
  RouteFilterState,
  RouteListResponse,
} from '../types/route';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, init);
  if (!resp.ok) {
    let detail = `HTTP ${resp.status}`;
    try {
      const err = (await resp.json()) as { detail?: string };
      if (err.detail) detail = err.detail;
    } catch {
      // ignore non-json errors
    }
    throw new Error(detail);
  }
  return (await resp.json()) as T;
}

export function fetchRoutes(filters: RouteFilterState): Promise<RouteListResponse> {
  const params = new URLSearchParams();
  params.set('start_lat', String(filters.startLat));
  params.set('start_lon', String(filters.startLon));
  params.set('max_radius_km', String(filters.maxRadiusKm));
  params.set('sort', filters.sort);
  params.set('limit', '300');

  if (filters.minGain !== null) params.set('min_gain', String(filters.minGain));
  if (filters.maxGain !== null) params.set('max_gain', String(filters.maxGain));
  if (filters.minAlt !== null) params.set('min_alt', String(filters.minAlt));
  if (filters.maxAlt !== null) params.set('max_alt', String(filters.maxAlt));
  if (filters.minDist !== null) params.set('min_dist', String(filters.minDist));
  if (filters.maxDist !== null) params.set('max_dist', String(filters.maxDist));
  if (filters.minGrade > 1.0) params.set('min_grade', String(filters.minGrade));
  if (filters.maxGrade < 5.5) params.set('max_grade', String(filters.maxGrade));
  if (filters.exposures.length > 0) params.set('exposures', filters.exposures.join(','));
  if (filters.orientations.length > 0) params.set('orientations', filters.orientations.join(','));
  if (filters.sources.length > 0 && filters.sources.length < 3) {
    params.set('sources', filters.sources.join(','));
  }
  if (filters.q.trim()) params.set('q', filters.q.trim());

  return requestJson<RouteListResponse>(`/api/routes?${params.toString()}`);
}

export function fetchRouteDetail(
  routeId: string,
  startLat: number,
  startLon: number,
): Promise<RouteDetail> {
  const params = new URLSearchParams({
    start_lat: String(startLat),
    start_lon: String(startLon),
  });
  return requestJson<RouteDetail>(`/api/routes/${routeId}?${params.toString()}`);
}

export function geocodePlace(query: string): Promise<GeocodeResult[]> {
  const params = new URLSearchParams({ q: query, limit: '6' });
  return requestJson<GeocodeResult[]>(`/api/geocode?${params.toString()}`);
}

export function uploadGpxRoute(formData: FormData): Promise<RouteDetail> {
  return requestJson<RouteDetail>('/api/routes/upload-gpx', {
    method: 'POST',
    body: formData,
  });
}

export function getRouteGpxDownloadUrl(routeId: string): string {
  return `/api/routes/${routeId}/gpx`;
}
