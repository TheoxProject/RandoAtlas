import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import {
  Compass,
  Crosshair,
  Flame,
  Layers,
  Mountain,
  SlidersHorizontal,
} from 'lucide-react';
import {
  BASEMAPS,
  OVERLAYS,
  SLOPE_LEGEND,
  TERRARIUM_DEM_SOURCE,
  type BasemapId,
  type OverlayId,
} from '../config/mapLayers';
import type { RouteDetail, RouteSummary } from '../types/route';

interface MapCanvasProps {
  routes: RouteSummary[];
  selectedRouteId: string | null;
  selectedDetail: RouteDetail | null;
  enabledOutingIds: string[];
  startLat: number;
  startLon: number;
  maxRadiusKm: number;
  pickingStartPoint: boolean;
  stravaEnabled: boolean;
  onToggleStrava: (enabled: boolean) => void;
  onSelectRoute: (routeId: string) => void;
  onPickStartPoint: (lat: number, lon: number) => void;
}

function buildRadiusRingGeoJson(lat: number, lon: number, radiusKm: number) {
  const steps = 72;
  const coords: number[][] = [];
  const earthRadiusKm = 6371.0088;
  const latRad = (lat * Math.PI) / 180;
  const lonRad = (lon * Math.PI) / 180;
  const angDist = radiusKm / earthRadiusKm;

  for (let i = 0; i <= steps; i++) {
    const bearing = (i / steps) * 2 * Math.PI;
    const destLat = Math.asin(
      Math.sin(latRad) * Math.cos(angDist) +
        Math.cos(latRad) * Math.sin(angDist) * Math.cos(bearing),
    );
    const destLon =
      lonRad +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angDist) * Math.cos(latRad),
        Math.cos(angDist) - Math.sin(latRad) * Math.sin(destLat),
      );
    coords.push([(destLon * 180) / Math.PI, (destLat * 180) / Math.PI]);
  }

  return {
    type: 'FeatureCollection' as const,
    features: [
      {
        type: 'Feature' as const,
        properties: {},
        geometry: {
          type: 'Polygon' as const,
          coordinates: [coords],
        },
      },
    ],
  };
}

function buildRoutesGeoJson(routes: RouteSummary[], selectedRouteId: string | null) {
  const trackFeatures: GeoJSON.Feature[] = [];
  const pointFeatures: GeoJSON.Feature[] = [];

  for (const r of routes) {
    const rank = r.ski_rating_rank ?? 2.5;
    const isSelected = r.id === selectedRouteId;
    const props = {
      id: r.id,
      title: r.title,
      massif: r.massif ?? '',
      ski_rating: r.ski_rating ?? '—',
      ski_rating_rank: rank,
      elevation_gain_m: r.elevation_gain_m ?? 0,
      elevation_max_m: r.elevation_max_m ?? 0,
      source: r.source,
      is_selected: isSelected,
      has_real_track: r.has_track,
    };

    if (r.track_geojson) {
      trackFeatures.push({
        type: 'Feature',
        properties: props,
        geometry: r.track_geojson as GeoJSON.Geometry,
      });
    } else if (
      r.summit_lon !== null &&
      r.summit_lat !== null &&
      (Math.abs(r.summit_lon - r.start_lon) > 0.0005 ||
        Math.abs(r.summit_lat - r.start_lat) > 0.0005)
    ) {
      // Waypoint-only route: draw dashed approach vector from trailhead to summit
      trackFeatures.push({
        type: 'Feature',
        properties: props,
        geometry: {
          type: 'LineString',
          coordinates: [
            [r.start_lon, r.start_lat],
            [r.summit_lon, r.summit_lat],
          ],
        },
      });
    }

    const pinLon = r.summit_lon ?? r.start_lon;
    const pinLat = r.summit_lat ?? r.start_lat;
    pointFeatures.push({
      type: 'Feature',
      properties: props,
      geometry: {
        type: 'Point',
        coordinates: [pinLon, pinLat],
      },
    });
  }

  return {
    tracks: {
      type: 'FeatureCollection' as const,
      features: trackFeatures,
    },
    points: {
      type: 'FeatureCollection' as const,
      features: pointFeatures,
    },
  };
}

function buildInitialStyle(): maplibregl.StyleSpecification {
  const sources: maplibregl.StyleSpecification['sources'] = {
    'terrarium-dem': TERRARIUM_DEM_SOURCE,
    'terrarium-hillshade': TERRARIUM_DEM_SOURCE,
  };
  const layers: maplibregl.LayerSpecification[] = [
    {
      id: 'background',
      type: 'background',
      paint: { 'background-color': '#0b1220' },
    },
  ];

  for (const bm of BASEMAPS) {
    sources[`basemap-${bm.id}`] = {
      type: 'raster',
      tiles: bm.tiles,
      tileSize: bm.tileSize,
      maxzoom: bm.maxzoom,
      attribution: bm.attribution,
    };
    layers.push({
      id: `basemap-${bm.id}-layer`,
      type: 'raster',
      source: `basemap-${bm.id}`,
      layout: { visibility: bm.id === 'ign-plan' ? 'visible' : 'none' },
      paint: { 'raster-opacity': 1 },
    });
  }

  layers.push({
    id: 'alpine-hillshade',
    type: 'hillshade',
    source: 'terrarium-hillshade',
    paint: {
      'hillshade-exaggeration': 0.32,
      'hillshade-shadow-color': '#0f172a',
      'hillshade-highlight-color': '#ffffff',
      'hillshade-accent-color': '#38bdf8',
    },
  });

  for (const ov of OVERLAYS) {
    sources[`overlay-${ov.id}`] = {
      type: 'raster',
      tiles: ov.tiles,
      tileSize: ov.tileSize,
      maxzoom: ov.maxzoom,
      attribution: ov.attribution,
    };
    layers.push({
      id: `overlay-${ov.id}-layer`,
      type: 'raster',
      source: `overlay-${ov.id}`,
      layout: { visibility: ov.id === 'slopes-ign' ? 'visible' : 'none' },
      paint: { 'raster-opacity': ov.defaultOpacity },
    });
  }

  return {
    version: 8,
    sources,
    layers,
    terrain: {
      source: 'terrarium-dem',
      exaggeration: 1.25,
    },
  };
}

export function MapCanvas({
  routes,
  selectedRouteId,
  selectedDetail,
  enabledOutingIds,
  startLat,
  startLon,
  maxRadiusKm,
  pickingStartPoint,
  stravaEnabled,
  onToggleStrava,
  onSelectRoute,
  onPickStartPoint,
}: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const onSelectRef = useRef(onSelectRoute);
  const onPickRef = useRef(onPickStartPoint);
  const pickingRef = useRef(pickingStartPoint);

  onSelectRef.current = onSelectRoute;
  onPickRef.current = onPickStartPoint;
  pickingRef.current = pickingStartPoint;

  const [mapReady, setMapReady] = useState(false);
  const [is3D, setIs3D] = useState(true);
  const [basemap, setBasemap] = useState<BasemapId>('ign-plan');
  const [layerPanelOpen, setLayerPanelOpen] = useState(false);
  const [slopeOpacity, setSlopeOpacity] = useState(0.62);
  const [activeOverlays, setActiveOverlays] = useState<Record<OverlayId, boolean>>({
    'slopes-ign': true,
    'slopes-ch': true,
    'swisstopo-skitouren': false,
    'strava-winter': false,
    'wildlife-ch': false,
  });

  // Sync external stravaEnabled prop with local overlay toggle
  useEffect(() => {
    setActiveOverlays((prev) => ({ ...prev, 'strava-winter': stravaEnabled }));
  }, [stravaEnabled]);

  const routesGeoJson = useMemo(
    () => buildRoutesGeoJson(routes, selectedRouteId),
    [routes, selectedRouteId],
  );

  const radiusGeoJson = useMemo(
    () => buildRadiusRingGeoJson(startLat, startLon, maxRadiusKm),
    [startLat, startLon, maxRadiusKm],
  );

  const outingsGeoJson = useMemo(() => {
    const features: GeoJSON.Feature[] = [];
    if (selectedDetail) {
      for (const outing of selectedDetail.outings) {
        if (outing.track_geojson && enabledOutingIds.includes(outing.id)) {
          features.push({
            type: 'Feature',
            properties: {
              id: outing.id,
              title: outing.title ?? 'Outing track',
              date: outing.outing_date ?? '',
            },
            geometry: outing.track_geojson as GeoJSON.Geometry,
          });
        }
      }
    }
    return {
      type: 'FeatureCollection' as const,
      features,
    };
  }, [selectedDetail, enabledOutingIds]);

  const startPointGeoJson = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          properties: {},
          geometry: {
            type: 'Point' as const,
            coordinates: [startLon, startLat],
          },
        },
      ],
    }),
    [startLat, startLon],
  );

  // Initialize MapLibre 3D terrain instance once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: buildInitialStyle(),
      center: [startLon, startLat],
      zoom: 10.3,
      pitch: 48,
      bearing: 12,
      maxPitch: 75,
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.addControl(
      new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }),
      'bottom-right',
    );

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
      className: 'rando-hover-popup',
    });
    popupRef.current = popup;

    map.on('load', () => {
      map.addSource('radius-ring', {
        type: 'geojson',
        data: buildRadiusRingGeoJson(startLat, startLon, maxRadiusKm),
      });
      map.addLayer({
        id: 'radius-ring-fill',
        type: 'fill',
        source: 'radius-ring',
        paint: {
          'fill-color': '#38bdf8',
          'fill-opacity': 0.04,
        },
      });
      map.addLayer({
        id: 'radius-ring-line',
        type: 'line',
        source: 'radius-ring',
        paint: {
          'line-color': '#38bdf8',
          'line-width': 1.5,
          'line-dasharray': [4, 4],
          'line-opacity': 0.65,
        },
      });

      map.addSource('start-point-src', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: {},
              geometry: { type: 'Point', coordinates: [startLon, startLat] },
            },
          ],
        },
      });
      map.addLayer({
        id: 'start-point-halo',
        type: 'circle',
        source: 'start-point-src',
        paint: {
          'circle-radius': 13,
          'circle-color': '#38bdf8',
          'circle-opacity': 0.25,
        },
      });
      map.addLayer({
        id: 'start-point-core',
        type: 'circle',
        source: 'start-point-src',
        paint: {
          'circle-radius': 6,
          'circle-color': '#0ea5e9',
          'circle-stroke-width': 2.5,
          'circle-stroke-color': '#ffffff',
        },
      });

      map.addSource('routes-tracks-src', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addSource('routes-points-src', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addSource('selected-outings-src', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });

      // Dark casing beneath all tracks
      map.addLayer({
        id: 'routes-tracks-casing',
        type: 'line',
        source: 'routes-tracks-src',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#020617',
          'line-width': ['case', ['get', 'is_selected'], 8, 5],
          'line-opacity': ['case', ['get', 'is_selected'], 0.9, 0.65],
        },
      });

      // Solid real tracks color-coded by difficulty
      map.addLayer({
        id: 'routes-tracks-solid',
        type: 'line',
        source: 'routes-tracks-src',
        filter: ['==', ['get', 'has_real_track'], true],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': [
            'case',
            ['get', 'is_selected'],
            '#22d3ee',
            [
              'step',
              ['get', 'ski_rating_rank'],
              '#10b981',
              2.5,
              '#38bdf8',
              3.5,
              '#f59e0b',
              4.5,
              '#ef4444',
            ],
          ],
          'line-width': ['case', ['get', 'is_selected'], 4.5, 2.8],
          'line-opacity': 0.95,
        },
      });

      // Dashed vector lines for waypoint-only routes
      map.addLayer({
        id: 'routes-tracks-dashed',
        type: 'line',
        source: 'routes-tracks-src',
        filter: ['==', ['get', 'has_real_track'], false],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': [
            'case',
            ['get', 'is_selected'],
            '#22d3ee',
            [
              'step',
              ['get', 'ski_rating_rank'],
              '#10b981',
              2.5,
              '#38bdf8',
              3.5,
              '#f59e0b',
              4.5,
              '#ef4444',
            ],
          ],
          'line-width': ['case', ['get', 'is_selected'], 3.5, 2.0],
          'line-dasharray': [2, 2],
          'line-opacity': 0.85,
        },
      });

      // Community outing GPS tracks for selected route
      map.addLayer({
        id: 'selected-outings-line',
        type: 'line',
        source: 'selected-outings-src',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#fbbf24',
          'line-width': 3,
          'line-dasharray': [3, 2],
          'line-opacity': 0.95,
        },
      });

      // Summit / route pins
      map.addLayer({
        id: 'routes-points-circle',
        type: 'circle',
        source: 'routes-points-src',
        paint: {
          'circle-radius': ['case', ['get', 'is_selected'], 8.5, 5.5],
          'circle-color': [
            'case',
            ['get', 'is_selected'],
            '#22d3ee',
            [
              'step',
              ['get', 'ski_rating_rank'],
              '#10b981',
              2.5,
              '#38bdf8',
              3.5,
              '#f59e0b',
              4.5,
              '#ef4444',
            ],
          ],
          'circle-stroke-width': ['case', ['get', 'is_selected'], 2.5, 1.5],
          'circle-stroke-color': '#020617',
        },
      });

      const interactiveLayers = [
        'routes-tracks-solid',
        'routes-tracks-dashed',
        'routes-points-circle',
      ];

      for (const layerId of interactiveLayers) {
        map.on('mouseenter', layerId, (e) => {
          if (pickingRef.current) return;
          map.getCanvas().style.cursor = 'pointer';
          const feat = e.features?.[0];
          if (!feat) return;
          const p = feat.properties ?? {};
          const gain = p.elevation_gain_m ? `+${p.elevation_gain_m}m` : '';
          const grade = p.ski_rating ? `${p.ski_rating}` : '';
          const maxAlt = p.elevation_max_m ? `${p.elevation_max_m}m` : '';
          const meta = [grade, gain, maxAlt].filter(Boolean).join(' • ');
          popup
            .setLngLat(e.lngLat)
            .setHTML(
              `<div style="background:rgba(15,23,42,0.95);color:#f8fafc;padding:6px 10px;border-radius:8px;border:1px solid rgba(56,189,248,0.35);font-family:Inter,sans-serif;max-width:240px;">
                <div style="font-weight:600;font-size:12px;line-height:1.25;">${String(p.title ?? '')}</div>
                ${meta ? `<div style="font-size:11px;color:#38bdf8;margin-top:2px;">${meta}</div>` : ''}
              </div>`,
            )
            .addTo(map);
        });

        map.on('mouseleave', layerId, () => {
          map.getCanvas().style.cursor = pickingRef.current ? 'crosshair' : '';
          popup.remove();
        });

        map.on('click', layerId, (e) => {
          if (pickingRef.current) return;
          const feat = e.features?.[0];
          const routeId = feat?.properties?.id;
          if (typeof routeId === 'string') {
            e.originalEvent.stopPropagation();
            onSelectRef.current(routeId);
          }
        });
      }

      map.on('click', (e) => {
        if (pickingRef.current) {
          onPickRef.current(
            Number(e.lngLat.lat.toFixed(4)),
            Number(e.lngLat.lng.toFixed(4)),
          );
        }
      });

      setMapReady(true);
    });

    mapRef.current = map;

    return () => {
      popup.remove();
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // Intentionally initialize map once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update GeoJSON sources when routes / selection / start point / outings change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    (map.getSource('routes-tracks-src') as maplibregl.GeoJSONSource | undefined)?.setData(
      routesGeoJson.tracks,
    );
    (map.getSource('routes-points-src') as maplibregl.GeoJSONSource | undefined)?.setData(
      routesGeoJson.points,
    );
    (map.getSource('radius-ring') as maplibregl.GeoJSONSource | undefined)?.setData(radiusGeoJson);
    (map.getSource('start-point-src') as maplibregl.GeoJSONSource | undefined)?.setData(
      startPointGeoJson,
    );
    (map.getSource('selected-outings-src') as maplibregl.GeoJSONSource | undefined)?.setData(
      outingsGeoJson,
    );
  }, [mapReady, routesGeoJson, radiusGeoJson, startPointGeoJson, outingsGeoJson]);

  // Update cursor during start-point picking mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = pickingStartPoint ? 'crosshair' : '';
  }, [pickingStartPoint]);

  // Update basemap visibility
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    for (const bm of BASEMAPS) {
      map.setLayoutProperty(
        `basemap-${bm.id}-layer`,
        'visibility',
        bm.id === basemap ? 'visible' : 'none',
      );
    }
  }, [mapReady, basemap]);

  // Update overlay visibility & slope opacity
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    for (const ov of OVERLAYS) {
      const layerId = `overlay-${ov.id}-layer`;
      const visible = activeOverlays[ov.id];
      map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
      if (ov.id === 'slopes-ign' || ov.id === 'slopes-ch') {
        map.setPaintProperty(layerId, 'raster-opacity', slopeOpacity);
      }
    }
  }, [mapReady, activeOverlays, slopeOpacity]);

  // Fly camera to selected route
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !selectedDetail) return;

    const pts: [number, number][] = [[selectedDetail.start_lon, selectedDetail.start_lat]];
    if (selectedDetail.summit_lon !== null && selectedDetail.summit_lat !== null) {
      pts.push([selectedDetail.summit_lon, selectedDetail.summit_lat]);
    }
    if (selectedDetail.track_geojson) {
      const g = selectedDetail.track_geojson;
      const rawCoords =
        g.type === 'LineString'
          ? (g.coordinates as number[][])
          : (g.coordinates as number[][][]).flat();
      for (const c of rawCoords) {
        if (c.length >= 2) pts.push([c[0], c[1]]);
      }
    }

    if (pts.length >= 2) {
      const bounds = new maplibregl.LngLatBounds(pts[0], pts[0]);
      for (const p of pts) bounds.extend(p);
      map.fitBounds(bounds, {
        padding: { top: 90, bottom: 90, left: 390, right: 420 },
        maxZoom: 13.8,
        pitch: is3D ? 52 : 0,
        duration: 900,
      });
    } else {
      map.flyTo({
        center: pts[0],
        zoom: 13.2,
        pitch: is3D ? 52 : 0,
        duration: 850,
      });
    }
  }, [mapReady, selectedDetail, is3D]);

  const toggle3DMode = () => {
    const map = mapRef.current;
    const next = !is3D;
    setIs3D(next);
    if (!map) return;
    if (next) {
      map.setTerrain({ source: 'terrarium-dem', exaggeration: 1.25 });
      map.easeTo({ pitch: 48, duration: 550 });
    } else {
      map.setTerrain(null);
      map.easeTo({ pitch: 0, bearing: 0, duration: 550 });
    }
  };

  const resetToStart = () => {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo({
      center: [startLon, startLat],
      zoom: 10.3,
      pitch: is3D ? 48 : 0,
      bearing: 12,
      duration: 800,
    });
  };

  const handleToggleOverlay = (id: OverlayId) => {
    const nextVal = !activeOverlays[id];
    setActiveOverlays((prev) => ({ ...prev, [id]: nextVal }));
    if (id === 'strava-winter') {
      onToggleStrava(nextVal);
    }
  };

  const anySlopesActive = activeOverlays['slopes-ign'] || activeOverlays['slopes-ch'];

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div ref={containerRef} className="h-full w-full" />

      {pickingStartPoint && (
        <div className="pointer-events-none absolute top-4 left-1/2 z-20 -translate-x-1/2 rounded-full border border-sky-400/50 bg-slate-950/90 px-4 py-2 text-xs font-medium text-sky-200 shadow-lg backdrop-blur-md">
          Click anywhere on the map to set your starting point
        </div>
      )}

      {/* Top-right floating Map & Slope Layer Controls */}
      <div className="absolute top-3 right-3 z-20 flex max-w-[calc(100vw-1.5rem)] flex-col items-end gap-2">
        <div className="flex flex-wrap items-center justify-end gap-1 rounded-xl border border-white/10 bg-slate-950/85 p-1.5 shadow-xl backdrop-blur-md">
          <button
            type="button"
            onClick={toggle3DMode}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              is3D
                ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/40'
                : 'text-slate-300 hover:bg-white/10'
            }`}
            title="Toggle 3D Terrain"
          >
            <Mountain className="h-3.5 w-3.5" />
            {is3D ? '3D' : '2D'}
          </button>

          <button
            type="button"
            onClick={() => handleToggleOverlay('strava-winter')}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              activeOverlays['strava-winter']
                ? 'bg-orange-500/25 text-orange-200 ring-1 ring-orange-400/40'
                : 'text-slate-300 hover:bg-white/10'
            }`}
            title="Toggle Strava Backcountry Ski Heatmap"
          >
            <Flame className="h-3.5 w-3.5" />
            Strava
          </button>

          <button
            type="button"
            onClick={() => {
              const target = !anySlopesActive;
              setActiveOverlays((prev) => ({
                ...prev,
                'slopes-ign': target,
                'slopes-ch': target,
              }));
            }}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              anySlopesActive
                ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/40'
                : 'text-slate-300 hover:bg-white/10'
            }`}
            title="Toggle >30° Slope Overlays (France + Switzerland)"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Slopes &gt;30°
          </button>

          <button
            type="button"
            onClick={resetToStart}
            className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-white/10"
            title="Center on starting point"
          >
            <Crosshair className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setLayerPanelOpen((v) => !v)}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              layerPanelOpen
                ? 'bg-white/15 text-white'
                : 'text-slate-300 hover:bg-white/10'
            }`}
            title="Basemaps & Map Overlays"
          >
            <Layers className="h-3.5 w-3.5" />
            Layers
          </button>
        </div>

        {layerPanelOpen && (
          <div className="w-76 rounded-2xl border border-white/10 bg-slate-950/92 p-3.5 text-xs shadow-2xl backdrop-blur-xl">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="font-display text-xs font-bold uppercase tracking-wider text-slate-300">
                Topographic Basemap
              </span>
              <Compass className="h-3.5 w-3.5 text-sky-400" />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {BASEMAPS.map((bm) => (
                <button
                  key={bm.id}
                  type="button"
                  onClick={() => setBasemap(bm.id)}
                  className={`rounded-lg px-2.5 py-2 text-left font-medium transition ${
                    basemap === bm.id
                      ? 'bg-sky-500/25 text-sky-100 ring-1 ring-sky-400/50'
                      : 'bg-slate-900/80 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {bm.shortLabel}
                </button>
              ))}
            </div>

            <div className="mt-3.5 mb-2 flex items-center justify-between">
              <span className="font-display text-xs font-bold uppercase tracking-wider text-slate-300">
                Terrain & Ski Overlays
              </span>
            </div>
            <div className="space-y-1.5">
              {OVERLAYS.map((ov) => (
                <label
                  key={ov.id}
                  className="flex cursor-pointer items-start justify-between gap-2 rounded-lg bg-slate-900/70 px-2.5 py-2 transition hover:bg-slate-800/80"
                >
                  <div>
                    <div className="font-medium text-slate-100">{ov.label}</div>
                    <div className="text-[10px] text-slate-400">{ov.description}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={activeOverlays[ov.id]}
                    onChange={() => handleToggleOverlay(ov.id)}
                    className="mt-0.5 h-4 w-4 accent-sky-400"
                  />
                </label>
              ))}
            </div>

            {anySlopesActive && (
              <div className="mt-3 border-t border-white/10 pt-2.5">
                <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-300">
                  <span>Slope &gt;30° Opacity</span>
                  <span className="font-mono-tabular">{Math.round(slopeOpacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={0.95}
                  step={0.05}
                  value={slopeOpacity}
                  onChange={(e) => setSlopeOpacity(Number(e.target.value))}
                  className="w-full accent-amber-400"
                />
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  {SLOPE_LEGEND.map((item) => (
                    <div key={item.range} className="flex items-center gap-1.5 text-[10px]">
                      <span
                        className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="font-mono-tabular text-slate-200">{item.range}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Compact Slope Legend Pill when panel closed & slopes active */}
        {!layerPanelOpen && anySlopesActive && (
          <div className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-slate-950/82 px-3 py-1.5 text-[10px] backdrop-blur-md">
            <span className="font-semibold text-amber-200">Slope &gt;30°</span>
            {SLOPE_LEGEND.map((item) => (
              <span key={item.range} className="flex items-center gap-1 text-slate-200">
                <span
                  className="inline-block h-2 w-2 rounded-xs"
                  style={{ backgroundColor: item.color }}
                />
                <span className="font-mono-tabular">{item.range.replace(' – ', '–')}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
