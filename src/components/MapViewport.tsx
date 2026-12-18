import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Layers, LocateFixed, MapPin, Minus, Pin as PinIcon, Plus } from 'lucide-react';
import {
  type ActiveRouteSummary,
  type LatLng,
  type SavedLocation,
  type TravelModeOption,
} from '../types/location';
import { RouteLayer } from './RouteLayer';

interface MapViewportProps {
  currentPosition: LatLng | null;
  locations: SavedLocation[];
  selectedLocationId: string | null;
  navigationTarget: SavedLocation | null;
  travelMode: TravelModeOption;
  isWatching?: boolean;
  routeRetryToken: number;
  dropPinMode: boolean;
  focusTarget: (LatLng & { zoom?: number }) | null;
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

function createCurrentPositionIcon(): L.DivIcon {
  return L.divIcon({
    className: 'waymark-gps-marker',
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    html: `
      <div style="position:relative;width:24px;height:24px;display:flex;align-items:center;justify-content:center;">
        <span style="position:absolute;inset:0;border-radius:9999px;background:rgba(14,165,233,0.25);border:1px solid rgba(14,165,233,0.45);"></span>
        <span style="position:relative;width:14px;height:14px;border-radius:9999px;background:#0284C7;border:2px solid #ffffff;box-shadow:0 1px 3px rgba(15,23,42,0.35);"></span>
      </div>
    `,
  });
}

function createSavedPinIcon(
  background: string,
  borderColor: string,
  scale: number
): L.DivIcon {
  const width = Math.round(28 * scale);
  const height = Math.round(38 * scale);
  return L.divIcon({
    className: 'waymark-pin-marker',
    iconSize: [width, height],
    iconAnchor: [Math.round(width / 2), height - 2],
    html: `
      <svg width="${width}" height="${height}" viewBox="0 0 28 38" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block;filter:drop-shadow(0 2px 4px rgba(15,23,42,0.28));">
        <path d="M14 1.5C7.1 1.5 1.5 7.1 1.5 14C1.5 23.1 14 36.2 14 36.2C14 36.2 26.5 23.1 26.5 14C26.5 7.1 20.9 1.5 14 1.5Z" fill="${background}" stroke="${borderColor}" stroke-width="2"/>
        <circle cx="14" cy="13.5" r="4.5" fill="#FFFFFF"/>
      </svg>
    `,
  });
}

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
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const currentMarkerRef = useRef<L.Marker | null>(null);
  const savedMarkersRef = useRef<L.Marker[]>([]);
  const lastMarkerClickAtRef = useRef(0);

  const [mapInstance, setMapInstance] = useState<L.Map | null>(null);
  const [mapType, setMapType] = useState<'roadmap' | 'hybrid'>('roadmap');

  const dropPinModeRef = useRef(dropPinMode);
  const navigationTargetRef = useRef(navigationTarget);
  const onMapClickRef = useRef(onMapClickCoordinate);
  const onCancelNavRef = useRef(onCancelNavigation);
  const onStartNavigateRef = useRef(onStartNavigate);

  useEffect(() => {
    dropPinModeRef.current = dropPinMode;
    navigationTargetRef.current = navigationTarget;
    onMapClickRef.current = onMapClickCoordinate;
    onCancelNavRef.current = onCancelNavigation;
    onStartNavigateRef.current = onStartNavigate;
  });

  // Initialize Leaflet map once
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapRef.current) return;

    const initialCenter =
      currentPosition ||
      (locations[0] ? { lat: locations[0].lat, lng: locations[0].lng } : DEFAULT_FALLBACK_CENTER);

    const map = L.map(container, {
      center: [initialCenter.lat, initialCenter.lng],
      zoom: currentPosition ? 15 : 13,
      zoomControl: false,
      attributionControl: true,
    });

    map.attributionControl.setPrefix(false);

    map.on('click', (ev: L.LeafletMouseEvent) => {
      if (dropPinModeRef.current) {
        onMapClickRef.current({ lat: ev.latlng.lat, lng: ev.latlng.lng });
        return;
      }
      if (Date.now() - lastMarkerClickAtRef.current < 250) {
        return;
      }
      if (navigationTargetRef.current && onCancelNavRef.current) {
        onCancelNavRef.current();
      }
    });

    mapRef.current = map;
    setMapInstance(map);

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      currentMarkerRef.current = null;
      savedMarkersRef.current = [];
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      setMapInstance(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch between OpenStreetMap standard tiles and Satellite imagery
  useEffect(() => {
    const map = mapInstance;
    if (!map) return;

    if (tileLayerRef.current) {
      tileLayerRef.current.remove();
      tileLayerRef.current = null;
    }

    const layer =
      mapType === 'hybrid'
        ? L.tileLayer(
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            {
              maxZoom: 19,
              attribution: 'Tiles &copy; Esri',
            }
          )
        : L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: '&copy; OpenStreetMap contributors',
          });

    layer.addTo(map);
    tileLayerRef.current = layer;
  }, [mapInstance, mapType]);

  // Update crosshair cursor when Drop Pin mode is active
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;
    container.style.cursor = dropPinMode ? 'crosshair' : '';
  }, [dropPinMode]);

  // Pan/zoom when focusTarget updates
  useEffect(() => {
    const map = mapInstance;
    if (!map || !focusTarget) return;
    map.invalidateSize({ animate: false });
    const currentZoom = map.getZoom();
    const targetZoom =
      typeof focusTarget.zoom === 'number'
        ? focusTarget.zoom
        : currentZoom < 15
          ? 16
          : currentZoom;
    map.setView([focusTarget.lat, focusTarget.lng], targetZoom, { animate: true });
  }, [mapInstance, focusTarget]);

  // Render current GPS / manual origin marker
  useEffect(() => {
    const map = mapInstance;
    if (!map) return;

    if (!currentPosition) {
      if (currentMarkerRef.current) {
        currentMarkerRef.current.remove();
        currentMarkerRef.current = null;
      }
      return;
    }

    if (currentMarkerRef.current) {
      currentMarkerRef.current.setLatLng([currentPosition.lat, currentPosition.lng]);
    } else {
      const marker = L.marker([currentPosition.lat, currentPosition.lng], {
        icon: createCurrentPositionIcon(),
        title: 'Your current location',
        zIndexOffset: 500,
        interactive: false,
      }).addTo(map);
      currentMarkerRef.current = marker;
    }
  }, [mapInstance, currentPosition]);

  // Render saved location markers
  useEffect(() => {
    const map = mapInstance;
    if (!map) return;

    savedMarkersRef.current.forEach((m) => m.remove());
    savedMarkersRef.current = [];

    const created = locations.map((loc) => {
      const isNavigating = navigationTarget?.id === loc.id;
      const isSelected = selectedLocationId === loc.id;
      const background = isNavigating
        ? '#0F766E'
        : loc.isPinned
          ? '#D97706'
          : '#334155';
      const borderColor = isNavigating
        ? '#115E59'
        : loc.isPinned
          ? '#B45309'
          : '#0F172A';
      const scale = isNavigating || isSelected ? 1.2 : 1.0;
      const zIndexOffset = isNavigating ? 400 : isSelected ? 300 : loc.isPinned ? 200 : 100;

      const marker = L.marker([loc.lat, loc.lng], {
        icon: createSavedPinIcon(background, borderColor, scale),
        title: loc.title,
        zIndexOffset,
      }).addTo(map);

      marker.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        lastMarkerClickAtRef.current = Date.now();
        onStartNavigateRef.current(loc);
      });

      return marker;
    });

    savedMarkersRef.current = created;
  }, [mapInstance, locations, selectedLocationId, navigationTarget?.id]);

  const handleCenterOnMe = useCallback(() => {
    onRecenterGps();
    if (mapInstance && currentPosition) {
      mapInstance.panTo([currentPosition.lat, currentPosition.lng]);
    }
  }, [currentPosition, mapInstance, onRecenterGps]);

  return (
    <div className="relative h-full w-full min-h-0 bg-slate-100">
      <div ref={mapContainerRef} className="w-full h-full z-0" />

      <RouteLayer
        map={mapInstance}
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

      {/* Top-right floating map tool stack */}
      <div className="absolute top-3 right-3 z-[1000] flex flex-col items-stretch gap-2">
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
          onClick={() => setMapType((prev) => (prev === 'roadmap' ? 'hybrid' : 'roadmap'))}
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
      <div className="absolute bottom-10 left-1/2 -translate-x-1/2 z-[1000] flex flex-row bg-white/95 border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <button
          type="button"
          onClick={() => mapInstance?.zoomOut()}
          title="Zoom out"
          aria-label="Zoom out"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors border-r border-slate-200"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => mapInstance?.zoomIn()}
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
          className={`absolute left-3 z-[1000] bg-slate-900/90 text-white text-xs px-3.5 py-2 rounded-xl shadow-sm flex items-center gap-2 popup-float-in ${
            navigationTarget
              ? 'bottom-24 right-3 sm:right-auto lg:top-3 lg:bottom-auto'
              : 'top-3 right-20 sm:right-auto'
          }`}
        >
          <PinIcon className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>Click anywhere on the map to remember that spot or set your origin.</span>
        </div>
      )}
    </div>
  );
}
