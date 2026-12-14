import { useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  Copy,
  Download,
  ExternalLink,
  Flame,
  MapPin,
  Navigation,
  Route as RouteIcon,
  Star,
  X,
} from 'lucide-react';
import { getRouteGpxDownloadUrl } from '../api/client';
import type { RouteDetail } from '../types/route';
import { AspectCompass } from './AspectCompass';

interface RouteDrawerProps {
  detail: RouteDetail | null;
  loading: boolean;
  isFavorite: boolean;
  stravaEnabled: boolean;
  enabledOutingIds: string[];
  onClose: () => void;
  onToggleFavorite: (routeId: string) => void;
  onToggleStrava: (enabled: boolean) => void;
  onToggleOutingTrack: (outingId: string) => void;
}

export function RouteDrawer({
  detail,
  loading,
  isFavorite,
  stravaEnabled,
  enabledOutingIds,
  onClose,
  onToggleFavorite,
  onToggleStrava,
  onToggleOutingTrack,
}: RouteDrawerProps) {
  const [copiedCoords, setCopiedCoords] = useState(false);

  if (!detail && !loading) return null;

  const copyTrailhead = async () => {
    if (!detail) return;
    const text = `${detail.start_lat.toFixed(5)}, ${detail.start_lon.toFixed(5)}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCoords(true);
      window.setTimeout(() => setCopiedCoords(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <aside className="absolute top-16 right-3 bottom-3 z-20 flex w-[395px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-2xl border border-white/12 bg-slate-950/94 shadow-2xl backdrop-blur-xl">
      {loading && !detail ? (
        <div className="flex flex-1 items-center justify-center text-sm text-slate-400">
          Loading route details...
        </div>
      ) : (
        detail && (
          <>
            {/* Drawer Header */}
            <div className="border-b border-white/10 px-4 py-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-sky-400">
                    <span>{detail.source}</span>
                    {detail.massif && (
                      <>
                        <span>•</span>
                        <span>{detail.massif}</span>
                      </>
                    )}
                    {detail.country && (
                      <>
                        <span>•</span>
                        <span className="text-slate-400">{detail.country}</span>
                      </>
                    )}
                  </div>
                  <h2 className="mt-1 font-display text-base font-bold leading-snug text-white">
                    {detail.title}
                  </h2>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(detail.id)}
                    className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-amber-300"
                    title="Bookmark route"
                  >
                    <Star
                      className={`h-4 w-4 ${
                        isFavorite ? 'fill-amber-400 text-amber-400' : ''
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
                    title="Close route details"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Scrollable Detail Content */}
            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3.5 text-xs">
              {/* Key Metrics + Aspect Rose */}
              <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-slate-900/75 p-3">
                <div className="grid flex-1 grid-cols-2 gap-2">
                  <div>
                    <div className="text-[10px] uppercase text-slate-400">Elevation Gain</div>
                    <div className="font-mono-tabular text-sm font-bold text-white">
                      {detail.elevation_gain_m !== null ? `+${detail.elevation_gain_m} m` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-400">Max Altitude</div>
                    <div className="font-mono-tabular text-sm font-bold text-white">
                      {detail.elevation_max_m !== null ? `${detail.elevation_max_m} m` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-400">Ski Grade</div>
                    <div className="font-mono-tabular text-sm font-bold text-sky-300">
                      {detail.ski_rating ?? detail.global_rating ?? '—'}
                      {detail.exposure ? ` • ${detail.exposure}` : ''}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-400">Distance</div>
                    <div className="font-mono-tabular text-sm font-bold text-white">
                      {detail.distance_km !== null ? `${detail.distance_km} km` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-400">Min Alt / Loss</div>
                    <div className="font-mono-tabular text-[11px] font-medium text-slate-200">
                      {detail.elevation_min_m !== null ? `${detail.elevation_min_m}m` : '—'} /{' '}
                      {detail.elevation_loss_m !== null ? `-${detail.elevation_loss_m}m` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-400">From Start</div>
                    <div className="font-mono-tabular text-[11px] font-medium text-slate-200">
                      {detail.distance_from_start_km !== null
                        ? `${detail.distance_from_start_km} km`
                        : '—'}
                    </div>
                  </div>
                </div>
                <div className="shrink-0">
                  <AspectCompass selected={detail.orientations} size={96} readOnly />
                </div>
              </div>

              {/* Where People Truly Go (Strava Backcountry Ski Heatmap + Community GPS Outings) */}
              <div className="rounded-xl border border-orange-400/25 bg-orange-500/10 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-semibold text-orange-200">
                    <Flame className="h-4 w-4 text-orange-400" />
                    Where People Truly Go
                  </span>
                  <button
                    type="button"
                    onClick={() => onToggleStrava(!stravaEnabled)}
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                      stravaEnabled
                        ? 'bg-orange-500 text-slate-950'
                        : 'bg-slate-900 text-orange-200 ring-1 ring-orange-400/40'
                    }`}
                  >
                    {stravaEnabled ? 'Heatmap ON' : 'Heatmap OFF'}
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-orange-100/80">
                  Public Strava Backcountry Ski Heatmap tiles render up to zoom 11 (overzoomed on
                  map). For full high-zoom tracks, open the exact summit directly in Strava:
                </p>
                <a
                  href={detail.strava_heatmap_url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-slate-950/80 px-2.5 py-1.5 text-[11px] font-semibold text-orange-300 ring-1 ring-orange-400/30 transition hover:bg-slate-900"
                >
                  Open exact area in Strava Global Heatmap
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              {/* Trailhead & Access Notes */}
              <div className="rounded-xl border border-white/10 bg-slate-900/70 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                    <MapPin className="h-3.5 w-3.5 text-sky-400" />
                    Trailhead Coordinates
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={copyTrailhead}
                      className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 font-mono-tabular text-[10px] text-slate-200 hover:bg-slate-700"
                    >
                      {copiedCoords ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-400" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" /> {detail.start_lat.toFixed(4)},{' '}
                          {detail.start_lon.toFixed(4)}
                        </>
                      )}
                    </button>
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${detail.start_lat},${detail.start_lon}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded bg-sky-500/20 px-2 py-1 text-[10px] font-semibold text-sky-300 hover:bg-sky-500/30"
                    >
                      <Navigation className="h-3 w-3" /> Drive
                    </a>
                  </div>
                </div>
                {detail.access_notes && (
                  <p className="whitespace-pre-line text-[11px] leading-relaxed text-slate-300">
                    {detail.access_notes}
                  </p>
                )}
              </div>

              {/* Summary & Itinerary */}
              {(detail.summary || detail.itinerary) && (
                <div className="rounded-xl border border-white/10 bg-slate-900/70 p-3 space-y-2">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                    <RouteIcon className="h-3.5 w-3.5 text-sky-400" />
                    Route Itinerary &amp; Notes
                  </div>
                  {detail.summary && (
                    <p className="whitespace-pre-line text-[11px] leading-relaxed text-slate-200">
                      {detail.summary}
                    </p>
                  )}
                  {detail.itinerary && (
                    <p className="whitespace-pre-line border-t border-white/10 pt-2 text-[11px] leading-relaxed text-slate-300">
                      {detail.itinerary}
                    </p>
                  )}
                </div>
              )}

              {/* Recent Community Outings & GPS Tracks */}
              <div className="rounded-xl border border-white/10 bg-slate-900/70 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                    <Calendar className="h-3.5 w-3.5 text-amber-400" />
                    Recent Outings ({detail.outings.length})
                  </span>
                </div>
                {detail.outings.length === 0 ? (
                  <p className="text-[11px] text-slate-400">
                    No recent community trip reports cached for this route.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {detail.outings.map((o) => {
                      const trackOn = enabledOutingIds.includes(o.id);
                      return (
                        <div
                          key={o.id}
                          className="rounded-lg border border-white/8 bg-slate-950/70 p-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-medium text-slate-100">
                                {o.title ?? 'Ski touring outing'}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                                {o.outing_date && (
                                  <span className="font-mono-tabular text-slate-300">
                                    {o.outing_date}
                                  </span>
                                )}
                                {o.snow_quality && (
                                  <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300">
                                    Snow: {o.snow_quality}
                                  </span>
                                )}
                                {o.condition_rating && (
                                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                                    {o.condition_rating}
                                  </span>
                                )}
                              </div>
                            </div>
                            {o.source_url && (
                              <a
                                href={o.source_url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-slate-400 hover:text-sky-300"
                                title="View outing report"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                          </div>
                          {o.track_geojson && (
                            <button
                              type="button"
                              onClick={() => onToggleOutingTrack(o.id)}
                              className={`mt-2 rounded px-2 py-0.5 text-[10px] font-semibold transition ${
                                trackOn
                                  ? 'bg-amber-400 text-slate-950'
                                  : 'bg-slate-800 text-amber-200 hover:bg-slate-700'
                              }`}
                            >
                              {trackOn ? 'Hide GPS track on map' : 'Overlay GPS track on map'}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Mandatory Mountain Safety Panel */}
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 space-y-2">
                <div className="flex items-center gap-1.5 font-semibold text-amber-200">
                  <AlertTriangle className="h-4 w-4 text-amber-400" />
                  Mountain &amp; Avalanche Safety
                </div>
                <p className="text-[11px] leading-relaxed text-amber-100/85">
                  Backcountry terrain and snowpack change constantly. Always assess &gt;30° slopes,
                  carry transceiver/shovel/probe, and consult official avalanche bulletins before
                  departing.
                </p>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={detail.bera_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-400/20 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 ring-1 ring-amber-400/40 hover:bg-amber-400/30"
                  >
                    BERA Météo-France (Chablais) <ExternalLink className="h-3 w-3" />
                  </a>
                  <a
                    href={detail.slf_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-400/20 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 ring-1 ring-amber-400/40 hover:bg-amber-400/30"
                  >
                    SLF Switzerland <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="flex items-center gap-2 border-t border-white/10 bg-slate-950 px-4 py-3">
              <a
                href={getRouteGpxDownloadUrl(detail.id)}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 transition hover:bg-sky-400"
              >
                <Download className="h-3.5 w-3.5" />
                Download GPX
              </a>
              {detail.source_url && (
                <a
                  href={detail.source_url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-800"
                >
                  Open Source
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </>
        )
      )}
    </aside>
  );
}
