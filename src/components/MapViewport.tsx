/// <reference types="google.maps" />
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APILoadingStatus,
  Map as GoogleMap,
  Pin,
  useApiIsLoaded,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import { Layers, LocateFixed, MapPin, Minus, Pin as PinIcon, Plus } from 'lucide-react';
import {
  type ActiveRouteSummary,
  type LatLng,
  type SavedLocation,
  type TravelModeOption,
} from '../types/location';
import { RouteLayer } from './RouteLayer';

interface SavedMarkerItemProps {
  location: SavedLocation;
  isSelected: boolean;
  isNavigating: boolean;
  onStartNavigate: (loc: SavedLocation) => void;
}

function SavedMarkerItem({
  location,
  isSelected,
  isNavigating,
  onStartNavigate,
}: SavedMarkerItemProps) {
  const background = isNavigating
    ? '#0F766E'
    : location.isPinned
      ? '#D97706'
      : '#334155';
  const borderColor = isNavigating
    ? '#115E59'
    : location.isPinned
      ? '#B45309'
      : '#0F172A';

  return (
    <AdvancedMarker
      position={{ lat: location.lat, lng: location.lng }}
      title={location.title}
      zIndex={isNavigating ? 40 : isSelected ? 30 : location.isPinned ? 20 : 10}
      onClick={() => onStartNavigate(location)}
    >
      <Pin
        background={background}
        borderColor={borderColor}
        glyphColor="#FFFFFF"
        scale={isNavigating || isSelected ? 1.2 : 1.0}
      />
    </AdvancedMarker>
  );
}

interface MapControlsOverlayProps {
  currentPosition: LatLng | null;
  mapType: 'roadmap' | 'hybrid';
  onToggleMapType: () => void;
  dropPinMode: boolean;
  isNavigatingActive: boolean;
  onToggleDropPinMode: () => void;
  onRecenterGps: () => void;
  focusTarget: LatLng | null;
}

function MapControlsOverlay({
  currentPosition,
  mapType,
  onToggleMapType,
  dropPinMode,
  isNavigatingActive,
  onToggleDropPinMode,
  onRecenterGps,
  focusTarget,
}: MapControlsOverlayProps) {
  const map = useMap();

  useEffect(() => {
    if (!map) return;
    map.setMapTypeId(mapType);
  }, [map, mapType]);

  useEffect(() => {
    if (!map || !focusTarget) return;
    map.panTo(focusTarget);
    const currentZoom = map.getZoom() ?? 14;
    if (currentZoom < 15) {
      map.setZoom(16);
    }
  }, [map, focusTarget]);

  const handleCenterOnMe = useCallback(() => {
    onRecenterGps();
    if (map && currentPosition) {
      map.panTo(currentPosition);
      map.setZoom(16);
    }
  }, [currentPosition, map, onRecenterGps]);

  return (
    <>
      {/* Top-right floating map tool stack */}
      <div className="absolute top-3 right-3 z-20 flex flex-col items-stretch gap-2">
        <button
          type="button"
          onClick={handleCenterOnMe}
          title="Center on current location"
          className="min-h-[44px] min-w-[44px] w-full px-3 bg-white/95 hover:bg-white text-slate-800 border border-slate-200 rounded-xl shadow-sm flex items-center justify-center sm:justify-start gap-2 text-xs font-medium transition-colors whitespace-nowrap"
        >
          <LocateFixed className="w-4 h-4 text-teal-700 shrink-0" />
          <span className="hidden sm:inline">My Location</span>
        </button>

        <button
          type="button"
          onClick={onToggleMapType}
          title="Switch map layer"
          className="min-h-[44px] min-w-[44px] w-full px-3 bg-white/95 hover:bg-white text-slate-800 border border-slate-200 rounded-xl shadow-sm flex items-center justify-center sm:justify-start gap-2 text-xs font-medium transition-colors whitespace-nowrap"
        >
          <Layers className="w-4 h-4 text-slate-600 shrink-0" />
          <span className="hidden sm:inline">{mapType === 'roadmap' ? 'Satellite' : 'Map'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleDropPinMode}
          title="Click anywhere on map to save or set location"
          className={`min-h-[44px] min-w-[44px] w-full px-3 border rounded-xl shadow-sm flex items-center justify-center sm:justify-start gap-2 text-xs font-medium transition-colors whitespace-nowrap ${
            dropPinMode
              ? 'bg-amber-600 text-white border-amber-700'
              : 'bg-white/95 hover:bg-white text-slate-800 border-slate-200'
          }`}
        >
          <MapPin className="w-4 h-4 shrink-0" />
          <span className="hidden sm:inline">{dropPinMode ? 'Tap Map to Pin' : 'Drop Pin'}</span>
        </button>
      </div>

      {/* Horizontal zoom -/+ stepper centered near bottom */}
      <div className="absolute bottom-10 left-1/2 -translate-x-1/2 z-20 flex flex-row bg-white/95 border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <button
          type="button"
          onClick={() => {
            if (!map) return;
            map.setZoom(Math.max(2, (map.getZoom() ?? 14) - 1));
          }}
          title="Zoom out"
          aria-label="Zoom out"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors border-r border-slate-200"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            if (!map) return;
            map.setZoom(Math.min(21, (map.getZoom() ?? 14) + 1));
          }}
          title="Zoom in"
          aria-label="Zoom in"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {/* Drop pin helper hint */}
      {dropPinMode && (
        <div
          className={`absolute left-3 z-20 bg-slate-900/90 text-white text-xs px-3.5 py-2 rounded-xl shadow-sm flex items-center gap-2 popup-float-in ${
            isNavigatingActive
              ? 'bottom-24 right-3 sm:right-auto lg:top-3 lg:bottom-auto'
              : 'top-3 right-20 sm:right-auto'
          }`}
        >
          <PinIcon className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>Click anywhere on the map to remember that spot or set your origin.</span>
        </div>
      )}
    </>
  );
}

interface MapViewportProps {
  currentPosition: LatLng | null;
  locations: SavedLocation[];
  selectedLocationId: string | null;
  navigationTarget: SavedLocation | null;
  travelMode: TravelModeOption;
  isWatching?: boolean;
  routeRetryToken: number;
  dropPinMode: boolean;
  focusTarget: LatLng | null;
  onToggleDropPinMode: () => void;
  onMapClickCoordinate: (coords: LatLng) => void;
  onStartNavigate: (loc: SavedLocation) => void;
  onCancelNavigation?: () => void;
  onRecenterGps: () => void;
  onRouteLoading: (loading: boolean) => void;
  onRouteResult: (summary: ActiveRouteSummary | null) => void;
  onRouteError: (error: string | null) => void;
}

const DEFAULT_FALLBACK_CENTER: LatLng = { lat: 37.7749, lng: -122.4194 };

export function MapViewport({
  currentPosition,
  locations,
  selectedLocationId,
  navigationTarget,
  travelMode,
  isWatching = false,
  routeRetryToken,
  dropPinMode,
  focusTarget,
  onToggleDropPinMode,
  onMapClickCoordinate,
  onStartNavigate,
  onCancelNavigation,
  onRecenterGps,
  onRouteLoading,
  onRouteResult,
  onRouteError,
}: MapViewportProps) {
  const isLoaded = useApiIsLoaded();
  const status = useApiLoadingStatus();
  const [mapType, setMapType] = useState<'roadmap' | 'hybrid'>('roadmap');
  const [hasInitializedCenter, setHasInitializedCenter] = useState(false);
  const lastMarkerClickAtRef = useRef(0);

  const initialCenter =
    currentPosition ||
    (locations[0] ? { lat: locations[0].lat, lng: locations[0].lng } : DEFAULT_FALLBACK_CENTER);

  useEffect(() => {
    if (currentPosition && !hasInitializedCenter) {
      setHasInitializedCenter(true);
    }
  }, [currentPosition, hasInitializedCenter]);

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="h-full w-full flex items-center justify-center bg-slate-100 p-6">
        <div className="max-w-md bg-white border border-slate-200 rounded-2xl p-6 text-center">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Map could not be loaded
          </h3>
          <p className="mt-2 text-sm text-slate-600">
            Please verify your Google Maps Platform configuration and network connection. Your saved location history remains accessible in the logbook.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full min-h-0 bg-slate-100">
      {!isLoaded && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-100/90 text-sm text-slate-600">
          Loading interactive map...
        </div>
      )}

      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={initialCenter}
        defaultZoom={currentPosition ? 15 : 13}
        gestureHandling="greedy"
        disableDefaultUI
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        className="w-full h-full"
        onClick={(ev) => {
          if (dropPinMode) {
            const latLng = ev.detail?.latLng;
            if (latLng) {
              onMapClickCoordinate({ lat: latLng.lat, lng: latLng.lng });
            }
            return;
          }
          if (Date.now() - lastMarkerClickAtRef.current < 250) {
            return;
          }
          if (navigationTarget && onCancelNavigation) {
            onCancelNavigation();
          }
        }}
      >
        {currentPosition && (
          <AdvancedMarker
            position={currentPosition}
            title="Your current location"
            zIndex={50}
          >
            <div className="relative flex items-center justify-center w-6 h-6">
              <span className="absolute inset-0 rounded-full bg-sky-500/25 border border-sky-500/40" />
              <span className="w-3.5 h-3.5 rounded-full bg-sky-600 border-2 border-white shadow-sm" />
            </div>
          </AdvancedMarker>
        )}

        {locations.map((loc) => (
          <SavedMarkerItem
            key={loc.id}
            location={loc}
            isSelected={selectedLocationId === loc.id}
            isNavigating={navigationTarget?.id === loc.id}
            onStartNavigate={(item) => {
              lastMarkerClickAtRef.current = Date.now();
              onStartNavigate(item);
            }}
          />
        ))}

        <RouteLayer
          origin={navigationTarget ? currentPosition : null}
          destination={
            navigationTarget
              ? { lat: navigationTarget.lat, lng: navigationTarget.lng }
              : null
          }
          travelMode={travelMode}
          isLiveTracking={isWatching}
          retryToken={routeRetryToken}
          onRouteLoading={onRouteLoading}
          onRouteResult={onRouteResult}
          onRouteError={onRouteError}
        />

        <MapControlsOverlay
          currentPosition={currentPosition}
          mapType={mapType}
          onToggleMapType={() => setMapType((prev) => (prev === 'roadmap' ? 'hybrid' : 'roadmap'))}
          dropPinMode={dropPinMode}
          isNavigatingActive={Boolean(navigationTarget)}
          onToggleDropPinMode={onToggleDropPinMode}
          onRecenterGps={onRecenterGps}
          focusTarget={focusTarget}
        />
      </GoogleMap>
    </div>
  );
}
