import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  ExternalLink,
  LocateFixed,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  bearingToCardinal,
  calculateBearingDegrees,
  calculateHaversineMeters,
  estimateLiveRouteProgress,
  formatCoordinates,
  formatDistance,
  formatDuration,
  type ActiveRouteSummary,
  type LatLng,
  type SavedLocation,
  type TravelModeOption,
} from '../types/location';

interface NavigationPanelProps {
  target: SavedLocation;
  currentPosition: LatLng | null;
  travelMode: TravelModeOption;
  unit: 'metric' | 'imperial';
  isWatching: boolean;
  isLoadingRoute: boolean;
  routeSummary: ActiveRouteSummary | null;
  routeError: string | null;
  compact?: boolean;
  expandTrigger?: number;
  onLocate?: () => void;
  onChangeTravelMode: (mode: TravelModeOption) => void;
  onToggleLiveTracking: () => void;
  onRetryRoute: () => void;
  onStopNavigation: () => void;
}

const TRAVEL_MODES: Array<{ value: TravelModeOption; label: string }> = [
  { value: 'WALKING', label: 'Walk' },
  { value: 'DRIVING', label: 'Drive' },
  { value: 'BICYCLING', label: 'Bike' },
  { value: 'TRANSIT', label: 'Transit' },
];

export function NavigationPanel({
  target,
  currentPosition,
  travelMode,
  unit,
  isWatching,
  isLoadingRoute,
  routeSummary,
  routeError,
  compact = false,
  expandTrigger = 0,
  onLocate,
  onChangeTravelMode,
  onToggleLiveTracking,
  onRetryRoute,
  onStopNavigation,
}: NavigationPanelProps) {
  const [stepsExpanded, setStepsExpanded] = useState(false);
  const [panelExpanded, setPanelExpanded] = useState(true);

  useEffect(() => {
    setPanelExpanded(true);
  }, [target.id, expandTrigger]);

  const straightLineMeters = currentPosition
    ? calculateHaversineMeters(currentPosition, { lat: target.lat, lng: target.lng })
    : null;
  const bearingDeg = currentPosition
    ? Math.round(calculateBearingDegrees(currentPosition, { lat: target.lat, lng: target.lng }))
    : null;
  const cardinal = bearingDeg !== null ? bearingToCardinal(bearingDeg) : null;

  const osmEngine =
    travelMode === 'WALKING'
      ? 'fossgis_osrm_foot'
      : travelMode === 'BICYCLING'
        ? 'fossgis_osrm_bike'
        : 'fossgis_osrm_car';
  const openStreetMapUrl = currentPosition
    ? `https://www.openstreetmap.org/directions?engine=${osmEngine}&route=${currentPosition.lat}%2C${currentPosition.lng}%3B${target.lat}%2C${target.lng}`
    : `https://www.openstreetmap.org/?mlat=${target.lat}&mlon=${target.lng}#map=16/${target.lat}/${target.lng}`;

  const liveRoute = routeSummary
    ? estimateLiveRouteProgress(routeSummary, currentPosition)
    : null;

  const summaryDistance = isLoadingRoute
    ? '...'
    : liveRoute
      ? formatDistance(liveRoute.distanceMeters, unit)
      : straightLineMeters !== null
        ? formatDistance(straightLineMeters, unit)
        : '--';

  const summaryDuration = isLoadingRoute
    ? '...'
    : liveRoute
      ? formatDuration(liveRoute.durationMillis)
      : '--';

  return (
    <section
      aria-label="Active navigation"
      className={`text-white rounded-xl ${
        compact
          ? 'bg-teal-950/75 backdrop-blur-md p-3 space-y-2.5 shadow-lg border border-teal-800/60'
          : 'bg-teal-950/90 backdrop-blur-sm p-4 space-y-3.5'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium text-teal-300">Navigating back to</p>
          <h2 className="font-display text-sm sm:text-base font-semibold text-white truncate">
            {target.title}
          </h2>
          {compact && !panelExpanded && (
            <p className="mt-0.5 text-[11px] font-mono tabular-nums text-teal-200 truncate">
              {summaryDistance}
              {summaryDuration !== '--' ? ` · ${summaryDuration}` : ''}
              {isWatching && straightLineMeters !== null
                ? ` · Direct ${formatDistance(straightLineMeters, unit)}`
                : bearingDeg !== null && cardinal
                  ? ` · ${cardinal} ${bearingDeg}°`
                  : ''}
            </p>
          )}
          {(!compact || panelExpanded) && target.address && (
            <p className="mt-0.5 text-xs text-teal-100/90 line-clamp-2">{target.address}</p>
          )}
          {(!compact || panelExpanded) && (
            <p className="mt-0.5 text-[11px] font-mono tabular-nums text-teal-300/80">
              {formatCoordinates(target.lat, target.lng)}
            </p>
          )}
          {(!compact || panelExpanded) && target.notes && (
            <p className="mt-1 text-xs text-teal-100/80 line-clamp-2">{target.notes}</p>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {compact && (
            <button
              type="button"
              onClick={() => setPanelExpanded((v) => !v)}
              aria-label={panelExpanded ? 'Collapse navigation panel' : 'Expand navigation panel'}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-teal-200 hover:text-white hover:bg-white/10 transition-colors"
            >
              {panelExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={onStopNavigation}
            aria-label="Stop navigation"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-teal-200 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {(!compact || panelExpanded) && (
        <>
          {/* Mode segmented selector */}
          <div className="grid grid-cols-4 gap-1 p-1 bg-white/10 rounded-lg">
            {TRAVEL_MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                onClick={() => onChangeTravelMode(m.value)}
                className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  travelMode === m.value
                    ? 'bg-white text-teal-950 shadow-sm'
                    : 'text-teal-100 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Metrics & Bearing row */}
          <div className="grid grid-cols-3 gap-2 pt-1 border-t border-white/10">
            <div>
              <p className="text-[11px] text-teal-300">Route</p>
              <p className="text-sm font-mono font-semibold tabular-nums text-white">
                {summaryDistance}
              </p>
            </div>

            <div>
              <p className="text-[11px] text-teal-300">Est. Time</p>
              <p className="text-sm font-mono font-semibold tabular-nums text-white">
                {summaryDuration}
              </p>
            </div>

            <div>
              <p className="text-[11px] text-teal-300 flex items-center gap-1">
                <Compass className="w-3 h-3" />
                <span>{isWatching ? 'Live Direct' : 'Bearing'}</span>
              </p>
              <p className="text-sm font-mono font-semibold tabular-nums text-white truncate">
                {isWatching
                  ? straightLineMeters !== null
                    ? formatDistance(straightLineMeters, unit)
                    : '--'
                  : bearingDeg !== null && cardinal
                    ? `${cardinal} ${bearingDeg}°`
                    : '--'}
              </p>
            </div>
          </div>

          {!currentPosition && (
            <div className="text-xs text-amber-200 bg-amber-500/15 border border-amber-400/25 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
              <span>
                Waiting for your location. Allow GPS or use Drop Pin to set a start point.
              </span>
              {onLocate && (
                <button
                  type="button"
                  onClick={onLocate}
                  className="px-2.5 py-1 bg-white/15 hover:bg-white/25 rounded text-white font-medium inline-flex items-center gap-1 shrink-0"
                >
                  <LocateFixed className="w-3 h-3" />
                  <span>Locate</span>
                </button>
              )}
            </div>
          )}

          {routeError && (
            <div className="text-xs text-amber-200 bg-amber-500/15 border border-amber-400/25 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
              <span>{routeError}</span>
              <button
                type="button"
                onClick={onRetryRoute}
                className="px-2 py-1 bg-white/15 hover:bg-white/25 rounded text-white font-medium inline-flex items-center gap-1 shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            </div>
          )}

          {routeSummary && routeSummary.steps.length > 0 && (
            <div className="border-t border-white/10 pt-2">
              <button
                type="button"
                onClick={() => setStepsExpanded((v) => !v)}
                className="w-full flex items-center justify-between text-xs font-medium text-teal-200 hover:text-white py-1"
              >
                <span>Turn-by-turn directions ({routeSummary.steps.length} steps)</span>
                {stepsExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
              {stepsExpanded && (
                <ol
                  className={`mt-2 space-y-2 overflow-y-auto pr-1 text-xs popup-float-in ${
                    compact ? 'max-h-36' : 'max-h-48'
                  }`}
                >
                  {routeSummary.steps.map((step, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-teal-50">
                      <span className="font-mono text-teal-300 tabular-nums shrink-0">
                        {idx + 1}.
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="leading-snug">{step.instruction}</p>
                        {(step.distanceText || step.durationText) && (
                          <p className="mt-0.5 text-[11px] font-mono tabular-nums text-teal-300">
                            {[step.distanceText, step.durationText].filter(Boolean).join(' · ')}
                          </p>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onToggleLiveTracking}
              className={`flex-1 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                isWatching
                  ? 'bg-teal-600 text-white'
                  : 'bg-white/10 hover:bg-white/20 text-teal-100'
              }`}
            >
              <LocateFixed className="w-3.5 h-3.5" />
              <span>{isWatching ? 'Live GPS On' : 'Track Live GPS'}</span>
            </button>

            {isWatching && currentPosition && (
              <button
                type="button"
                onClick={onRetryRoute}
                disabled={isLoadingRoute}
                title="Recalculate route from current GPS position"
                aria-label="Recalculate route from current GPS position"
                className="min-h-[38px] min-w-[38px] px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/20 disabled:opacity-50 text-teal-100 inline-flex items-center justify-center transition-colors shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingRoute ? 'animate-spin' : ''}`} />
              </button>
            )}

            <a
              href={openStreetMapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-teal-950 hover:bg-teal-50 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <span>OpenStreetMap</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </>
      )}
    </section>
  );
}
