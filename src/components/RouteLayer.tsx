/// <reference types="google.maps" />
import { useEffect, useRef } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  buildRouteCacheKey,
  clearRouteRateLimit,
  getCachedRoute,
  isRouteRateLimited,
  markRouteRateLimited,
  setCachedRoute,
} from '../services/routeCache';
import type { ActiveRouteSummary, LatLng, RouteStepSummary, TravelModeOption } from '../types/location';

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

interface RouteLayerProps {
  origin: LatLng | null;
  destination: LatLng | null;
  travelMode: TravelModeOption;
  isLiveTracking?: boolean;
  retryToken: number;
  onRouteLoading: (loading: boolean) => void;
  onRouteResult: (summary: ActiveRouteSummary | null) => void;
  onRouteError: (error: string | null) => void;
}

function stripHtml(html: string | undefined): string {
  if (!html) return '';
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function RouteLayer({
  origin,
  destination,
  travelMode,
  isLiveTracking = false,
  retryToken,
  onRouteLoading,
  onRouteResult,
  onRouteError,
}: RouteLayerProps) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const lastRetryTokenRef = useRef(retryToken);
  const lockedOriginRef = useRef<{ destKey: string; origin: LatLng } | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);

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
    if (
      originLat === null ||
      originLng === null ||
      destLat === null ||
      destLng === null
    ) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;
      lockedOriginRef.current = null;
      inFlightRef.current = null;
      onLoadingRef.current(false);
      onResultRef.current(null);
      onErrorRef.current(null);
      return;
    }

    if (!routesLib || !map) {
      polylinesRef.current.forEach((p) => p.setMap(null));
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
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    if (!isManualRetry) {
      const cached = getCachedRoute(originPt, destPt, travelMode);
      if (cached) {
        polylinesRef.current.forEach((p) => p.setMap(null));
        const restoredPolylines = cached.paths.map(
          (path) =>
            new google.maps.Polyline({
              path,
              strokeColor: '#0F766E',
              strokeOpacity: 0.92,
              strokeWeight: 6,
              map,
            })
        );
        polylinesRef.current = restoredPolylines;
        if (cached.viewport) {
          map.fitBounds(cached.viewport, 72);
        }
        lastFetchedKeyRef.current = cacheKey;
        onErrorRef.current(null);
        onLoadingRef.current(false);
        onResultRef.current(cached.summary);
        return;
      }
    } else {
      clearRouteRateLimit();
    }

    if (isRouteRateLimited()) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = cacheKey;
      onLoadingRef.current(false);
      onResultRef.current(null);
      onErrorRef.current(
        'Route requests are temporarily rate-limited. Compass bearing and straight-line distance remain active.'
      );
      return;
    }

    let cancelled = false;
    const reusesInFlight = inFlightRef.current?.key === requestKey;
    let activePromise: ComputeRoutesPromise;

    if (reusesInFlight && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: originLat, lng: originLng },
        destination: { lat: destLat, lng: destLng },
        travelMode,
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    onErrorRef.current(null);
    onLoadingRef.current(true);

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = cacheKey;
        onLoadingRef.current(false);

        if (!routes || routes.length === 0) {
          onResultRef.current(null);
          onErrorRef.current('No road or pedestrian route found between these coordinates. Use compass bearing below.');
          return;
        }

        const primaryRoute = routes[0];
        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#0F766E',
            strokeOpacity: 0.92,
            strokeWeight: 6,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        const viewportLiteral = primaryRoute.viewport ? primaryRoute.viewport.toJSON() : null;
        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport, 72);
        }

        const rawLegs = primaryRoute.legs as Array<{
          steps?: Array<{
            instructions?: string;
            navigationInstruction?: { instructions?: string };
            localizedValues?: {
              distance?: { text?: string };
              staticDuration?: { text?: string };
            };
            distanceMeters?: number;
          }>;
        }> | undefined;

        const steps: RouteStepSummary[] = [];
        const rawSteps = rawLegs?.[0]?.steps ?? [];
        for (const st of rawSteps) {
          const text = stripHtml(st.navigationInstruction?.instructions || st.instructions);
          if (!text) continue;
          const distText =
            st.localizedValues?.distance?.text ||
            (typeof st.distanceMeters === 'number' ? `${Math.round(st.distanceMeters)} m` : '');
          const durText = st.localizedValues?.staticDuration?.text || '';
          steps.push({
            instruction: text,
            distanceText: distText,
            durationText: durText,
          });
        }

        const summary: ActiveRouteSummary = {
          distanceMeters: primaryRoute.distanceMeters ?? 0,
          durationMillis: primaryRoute.durationMillis ?? 0,
          travelMode,
          steps,
        };

        const paths: LatLng[][] = newPolylines.map((polyline: google.maps.Polyline) =>
          polyline
            .getPath()
            .getArray()
            .map((pt) => ({ lat: pt.lat(), lng: pt.lng() }))
        );

        setCachedRoute({
          origin: originPt,
          destination: destPt,
          travelMode,
          paths,
          viewport: viewportLiteral,
          summary,
        });

        onResultRef.current(summary);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        // Keep lastFetchedKeyRef latched so failed inputs never auto-retry
        lastFetchedKeyRef.current = cacheKey;
        onLoadingRef.current(false);
        onResultRef.current(null);

        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('429') ||
          msg.toLowerCase().includes('quota')
        ) {
          markRouteRateLimited();
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        onErrorRef.current(
          'Could not calculate a turn-by-turn route here. Compass bearing and straight-line distance remain active.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originLat, originLng, destLat, destLng, travelMode, retryToken]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}
