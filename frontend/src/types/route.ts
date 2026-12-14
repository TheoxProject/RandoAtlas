export type AspectDirection = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';

export interface GeoJsonLineGeometry {
  type: 'LineString' | 'MultiLineString';
  coordinates: number[][] | number[][][];
}

export interface ElevationProfilePoint {
  dist_km: number;
  ele_m: number;
  slope_deg: number;
}

export interface OutingSummary {
  id: string;
  external_id: string;
  outing_date: string | null;
  title: string | null;
  snow_quality: string | null;
  condition_rating: string | null;
  track_geojson: GeoJsonLineGeometry | null;
  source_url: string | null;
}

export interface RouteSummary {
  id: string;
  source: 'camptocamp' | 'swisstopo' | 'gpx' | string;
  external_id: string;
  title: string;
  massif: string | null;
  region: string | null;
  country: string | null;
  start_lon: number;
  start_lat: number;
  summit_lon: number | null;
  summit_lat: number | null;
  track_geojson: GeoJsonLineGeometry | null;
  has_track: boolean;
  elevation_gain_m: number | null;
  elevation_loss_m: number | null;
  elevation_min_m: number | null;
  elevation_max_m: number | null;
  distance_km: number | null;
  duration_hours: number | null;
  ski_rating: string | null;
  ski_rating_rank: number | null;
  global_rating: string | null;
  exposure: string | null;
  orientations: string[];
  distance_from_start_km: number | null;
  outings_count: number;
  source_url: string | null;
}

export interface RouteDetail extends RouteSummary {
  elevation_profile: ElevationProfilePoint[] | null;
  max_slope_deg: number | null;
  summary: string | null;
  itinerary: string | null;
  access_notes: string | null;
  synced_at: string | null;
  outings: OutingSummary[];
  strava_heatmap_url: string;
  bera_url: string;
  slf_url: string;
}

export interface RouteListResponse {
  total: number;
  start_lat: number;
  start_lon: number;
  routes: RouteSummary[];
}

export interface GeocodeResult {
  name: string;
  label: string;
  lat: number;
  lon: number;
  country: string | null;
  region: string | null;
}

export interface RouteFilterState {
  startLat: number;
  startLon: number;
  startName: string;
  maxRadiusKm: number;
  minGain: number | null;
  maxGain: number | null;
  minAlt: number | null;
  maxAlt: number | null;
  minDist: number | null;
  maxDist: number | null;
  minGrade: number;
  maxGrade: number;
  exposures: string[];
  orientations: AspectDirection[];
  sources: string[];
  q: string;
  sort: 'distance' | 'gain' | 'grade' | 'altitude';
  onlyFavorites: boolean;
}
