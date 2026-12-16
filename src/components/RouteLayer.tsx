import { useEffect, useRef } from 'react';
import L from 'leaflet';
import {
  buildRouteCacheKey,
  clearRouteRateLimit,
  getCachedRoute,
  isRouteRateLimited,
  markRouteRateLimited,
  setCachedRoute,
  type RouteBounds,
} from '../services/routeCache';
import type {
  ActiveRouteSummary,
  LatLng,
  TravelModeOption,
} from '../types/location';

interface RouteApiResponse {
  paths: LatLng[][];
  viewport: RouteBounds | null;
  summary: ActiveRouteSummary;
}

interface RouteLayerProps {
  map: L.Map | null;
  origin: LatLng | null;
  destination: LatLng | null;
  travelMode: TravelModeOption;
  isLiveTracking?: boolean;
  retryToken: number;
  onRouteLoading: (loading: boolean) => void;
  onRouteResult: (summary: ActiveRouteSummary | null) => void;
  onRouteError: (error: string | null) => void;
}

export function RouteLayer({
  map,
  origin,
  destination,
  travelMode,
  isLiveTracking = false,
  retryToken,
  onRouteLoading,
  onRouteResult,
  onRouteError,
}: RouteLayerProps) {
  const polylinesRef = useRef<L.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const lastRetryTokenRef = useRef(retryToken);
  const lockedOriginRef = useRef<{ destKey: string; origin: LatLng } | null>(null);
  const inFlightRef = useRef<{ key: string; promise: Promise<RouteApiResponse> } | null>(null);

  const isLiveTrackingRef = useRef(isLiveTracking);
  const onLoadingRef = useRef(onRouteLoading);
  const onResultRef = useRef(onRouteResult);
  const onErrorRef = useRef(onRouteError);

  useEffect(() => {
    isLiveTrackingRef.current = isLiveTracking;
    onLoadingRef.current = onRouteLoading;
    onResultRef.current = onRouteResult;
    onErrorRef.current = onRouteError;
  });

  const originLat = origin?.lat ?? null;
  const originLng = origin?.lng ?? null;
  const destLat = destination?.lat ?? null;
  const destLng = destination?.lng ?? null;

  useEffect(() => {
    const clearPolylines = () => {
      polylinesRef.current.forEach((p) => p.remove());
      polylinesRef.current = [];
    };

    if (
      originLat === null ||
      originLng === null ||
      destLat === null ||
      destLng === null
    ) {
      clearPolylines();
      lastFetchedKeyRef.current = null;
      lockedOriginRef.current = null;
      inFlightRef.current = null;
      onLoadingRef.current(false);
      onResultRef.current(null);
      onErrorRef.current(null);
      return;
    }

    if (!map) {
      clearPolylines();
      return;
    }

    const isManualRetry = retryToken !== lastRetryTokenRef.current;
    lastRetryTokenRef.current = retryToken;

    const destPt: LatLng = { lat: destLat, lng: destLng };
    const destKey = `${destPt.lat.toFixed(5)},${destPt.lng.toFixed(5)}:${travelMode}`;

    let originPt: LatLng;
    if (!isManualRetry && isLiveTrackingRef.current && lockedOriginRef.current?.destKey === destKey) {
      originPt = lockedOriginRef.current.origin;
    } else {
      originPt = { lat: originLat, lng: originLng };
      lockedOriginRef.current = { destKey, origin: originPt };
    }

    const cacheKey = buildRouteCacheKey(originPt, destPt, travelMode);
    const requestKey = `${cacheKey}:${retryToken}`;

    if (!isManualRetry && lastFetchedKeyRef.current === cacheKey) {
      polylinesRef.current.forEach((p) => {
        if (!map.hasLayer(p)) {
          p.addTo(map);
        }
      });
      return;
    }

    const drawPathsAndFit = (paths: LatLng[][], viewport: RouteBounds | null) => {
      clearPolylines();
      const created = paths
        .filter((path) => path.length > 0)
        .map((path) =>
          L.polyline(
            path.map((pt) => [pt.lat, pt.lng] as L.LatLngExpression),
            {
              color: '#0F766E',
              opacity: 0.92,
              weight: 6,
              lineCap: 'round',
              lineJoin: 'round',
            }
          ).addTo(map)
        );
      polylinesRef.current = created;

      if (viewport) {
        map.fitBounds(
          [
            [viewport.south, viewport.west],
            [viewport.north, viewport.east],
          ],
          { padding: [56, 56], maxZoom: 17 }
        );
      }
    };

    if (!isManualRetry) {
      const cached = getCachedRoute(originPt, destPt, travelMode);
      if (cached) {
        drawPathsAndFit(cached.paths, cached.viewport);
        lastFetchedKeyRef.current = cacheKey;
        onErrorRef.current(null);
        onLoadingRef.current(false);
        onResultRef.current({
          ...cached.summary,
          paths: cached.paths,
        });
        return;
      }
    } else {
      clearRouteRateLimit();
    }

    if (isRouteRateLimited()) {
      clearPolylines();
      lastFetchedKeyRef.current = cacheKey;
      onLoadingRef.current(false);
      onResultRef.current(null);
      onErrorRef.current(
        'Route service is temporarily busy. Compass bearing and straight-line distance remain active.'
      );
      return;
    }

    let cancelled = false;
    const reusesInFlight = inFlightRef.current?.key === requestKey;
    let activePromise: Promise<RouteApiResponse>;

    if (reusesInFlight && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      clearPolylines();
      lastFetchedKeyRef.current = null;

      const params = new URLSearchParams({
        originLat: String(originPt.lat),
        originLng: String(originPt.lng),
        destLat: String(destPt.lat),
        destLng: String(destPt.lng),
        mode: travelMode,
      });

      activePromise = fetch(`/api/route?${params.toString()}`).then(async (res) => {
        if (res.status === 429) {
          throw new Error('RATE_LIMITED');
        }
        if (!res.ok) {
          throw new Error('ROUTE_UNAVAILABLE');
        }
        return (await res.json()) as RouteApiResponse;
      });
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    onErrorRef.current(null);
    onLoadingRef.current(true);

    activePromise
      .then((data) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = cacheKey;
        onLoadingRef.current(false);

        if (!data.paths || data.paths.length === 0 || data.paths[0].length === 0) {
          onResultRef.current(null);
          onErrorRef.current(
            'No road or pedestrian route found between these coordinates. Use compass bearing below.'
          );
          return;
        }

        drawPathsAndFit(data.paths, data.viewport);

        setCachedRoute({
          origin: originPt,
          destination: destPt,
          travelMode,
          paths: data.paths,
          viewport: data.viewport,
          summary: data.summary,
        });

        onResultRef.current({
          ...data.summary,
          paths: data.paths,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = cacheKey;
        onLoadingRef.current(false);
        onResultRef.current(null);

        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('RATE_LIMITED')) {
          markRouteRateLimited();
        }
        onErrorRef.current(
          'Could not calculate a turn-by-turn route here. Compass bearing and straight-line distance remain active.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [map, originLat, originLng, destLat, destLng, travelMode, retryToken]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.remove());
      polylinesRef.current = [];
    };
  }, []);

  return null;
}
