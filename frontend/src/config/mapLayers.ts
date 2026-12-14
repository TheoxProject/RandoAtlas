export type BasemapId = 'ign-plan' | 'swisstopo' | 'opentopomap' | 'ign-ortho';

export type OverlayId =
  | 'slopes-ign'
  | 'slopes-ch'
  | 'swisstopo-skitouren'
  | 'strava-winter'
  | 'wildlife-ch';

export interface BasemapConfig {
  id: BasemapId;
  label: string;
  shortLabel: string;
  tiles: string[];
  tileSize: number;
  maxzoom: number;
  attribution: string;
}

export interface OverlayConfig {
  id: OverlayId;
  label: string;
  description: string;
  tiles: string[];
  tileSize: number;
  maxzoom: number;
  defaultOpacity: number;
  attribution: string;
}

export const DEFAULT_START_POINT = {
  name: 'Thonon-les-Bains',
  lat: 46.3706,
  lon: 6.4797,
};

export const START_POINT_PRESETS = [
  { name: 'Thonon-les-Bains', lat: 46.3706, lon: 6.4797 },
  { name: 'Abondance', lat: 46.2792, lon: 6.7222 },
  { name: 'Morzine', lat: 46.1792, lon: 6.7094 },
  { name: 'Morgins (CH)', lat: 46.2367, lon: 6.8542 },
  { name: 'Chamonix-Mont-Blanc', lat: 45.9237, lon: 6.8694 },
];

export const TERRARIUM_DEM_SOURCE = {
  type: 'raster-dem' as const,
  tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
  tileSize: 256,
  encoding: 'terrarium' as const,
  maxzoom: 15,
  attribution: 'Terrain DEM © Mapzen / AWS Open Data',
};

export const BASEMAPS: BasemapConfig[] = [
  {
    id: 'ign-plan',
    label: 'IGN Plan v2 (France)',
    shortLabel: 'IGN Plan',
    tiles: [
      'https://data.geopf.fr/wmts?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetTile&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM_0_19&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
    ],
    tileSize: 256,
    maxzoom: 18,
    attribution: '© IGN Géoplateforme',
  },
  {
    id: 'swisstopo',
    label: 'Swisstopo Topo (CH)',
    shortLabel: 'Swisstopo',
    tiles: [
      'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-farbe/default/current/3857/{z}/{x}/{y}.jpeg',
    ],
    tileSize: 256,
    maxzoom: 18,
    attribution: '© swisstopo',
  },
  {
    id: 'opentopomap',
    label: 'OpenTopoMap',
    shortLabel: 'OpenTopo',
    tiles: [
      'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
      'https://b.tile.opentopomap.org/{z}/{x}/{y}.png',
      'https://c.tile.opentopomap.org/{z}/{x}/{y}.png',
    ],
    tileSize: 256,
    maxzoom: 17,
    attribution: '© OpenTopoMap (CC-BY-SA) • © OpenStreetMap',
  },
  {
    id: 'ign-ortho',
    label: 'IGN Satellite (Ortho)',
    shortLabel: 'Satellite',
    tiles: [
      'https://data.geopf.fr/wmts?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetTile&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM_0_19&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
    ],
    tileSize: 256,
    maxzoom: 18,
    attribution: '© IGN Orthophotos',
  },
];

export const OVERLAYS: OverlayConfig[] = [
  {
    id: 'slopes-ign',
    label: 'Slope >30° (IGN France)',
    description: 'Steepness classes 30–35°, 35–40°, 40–45°, >45°',
    tiles: [
      'https://data.geopf.fr/wmts?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetTile&LAYER=GEOGRAPHICALGRIDSYSTEMS.SLOPES.MOUNTAIN&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
    ],
    tileSize: 256,
    maxzoom: 17,
    defaultOpacity: 0.62,
    attribution: '© IGN Carte des pentes',
  },
  {
    id: 'slopes-ch',
    label: 'Slope >30° (Swisstopo CH)',
    description: 'Swiss avalanche slope classes >30°',
    tiles: [
      'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.hangneigung-ueber_30/default/current/3857/{z}/{x}/{y}.png',
    ],
    tileSize: 256,
    maxzoom: 17,
    defaultOpacity: 0.62,
    attribution: '© swisstopo',
  },
  {
    id: 'swisstopo-skitouren',
    label: 'SAC / Swisstopo Ski Network',
    description: 'Official Swiss ski touring line network',
    tiles: [
      'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo-karto.skitouren/default/current/3857/{z}/{x}/{y}.png',
    ],
    tileSize: 256,
    maxzoom: 17,
    defaultOpacity: 0.85,
    attribution: '© swisstopo / SAC',
  },
  {
    id: 'strava-winter',
    label: 'Strava Winter Heatmap',
    description: 'Real-world winter activity density (public z11 overzoomed)',
    tiles: [
      'https://heatmap-external-a.strava.com/tiles/winter/hot/{z}/{x}/{y}.png',
      'https://heatmap-external-b.strava.com/tiles/winter/hot/{z}/{x}/{y}.png',
      'https://heatmap-external-c.strava.com/tiles/winter/hot/{z}/{x}/{y}.png',
    ],
    tileSize: 256,
    maxzoom: 11,
    defaultOpacity: 0.82,
    attribution: 'Strava Global Heatmap (public winter)',
  },
  {
    id: 'wildlife-ch',
    label: 'Wildlife Quiet Zones (CH)',
    description: 'Protected winter wildlife refuges in Switzerland',
    tiles: [
      'https://wmts.geo.admin.ch/1.0.0/ch.bafu.wrz-wildruhezonen_portal/default/current/3857/{z}/{x}/{y}.png',
    ],
    tileSize: 256,
    maxzoom: 17,
    defaultOpacity: 0.55,
    attribution: '© BAFU / FOEN',
  },
];

export const SLOPE_LEGEND = [
  { range: '30° – 35°', color: '#facc15', note: 'Avalanche release possible' },
  { range: '35° – 40°', color: '#f97316', note: 'Peak avalanche terrain' },
  { range: '40° – 45°', color: '#ef4444', note: 'High consequence / steep' },
  { range: '> 45°', color: '#a855f7', note: 'Extreme ski / cliff' },
];

export const AVALANCHE_BULLETINS = {
  beraUrl: 'https://meteofrance.com/meteo-montagne/alpes-du-nord/risques-avalanche',
  slfUrl: 'https://www.slf.ch/en/avalanche-bulletin-and-snow-situation/',
};
