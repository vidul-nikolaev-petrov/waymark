import { useCallback, useEffect, useRef, useState } from 'react';
import type { LatLng } from '../types/location';

export type GeoStatus =
  | 'idle'
  | 'locating'
  | 'ready'
  | 'approximate'
  | 'manual'
  | 'denied'
  | 'unavailable';

export interface GeolocationState {
  position: LatLng | null;
  accuracy: number;
  heading: number | null;
  status: GeoStatus;
  error: string | null;
  approxLabel: string | null;
  isLocating: boolean;
  isWatching: boolean;
  lastUpdatedAt: number | null;
}

export interface RefreshPositionResult {
  lat: number;
  lng: number;
  accuracy: number;
  isApproximate?: boolean;
}

async function fetchApproximateNetworkLocation(): Promise<{
  lat: number;
  lng: number;
  accuracy: number;
  label: string | null;
} | null> {
  try {
    const res = await fetch('/api/locate/approx');
    if (!res.ok) return null;
    const data = (await res.json()) as {
      lat?: number;
      lng?: number;
      accuracy?: number;
      label?: string;
    };
    if (
      typeof data.lat === 'number' &&
      typeof data.lng === 'number' &&
      Number.isFinite(data.lat) &&
      Number.isFinite(data.lng)
    ) {
      return {
        lat: data.lat,
        lng: data.lng,
        accuracy: typeof data.accuracy === 'number' ? data.accuracy : 5000,
        label: data.label || null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function useGeolocation() {
  const [state, setState] = useState<GeolocationState>({
    position: null,
    accuracy: 0,
    heading: null,
    status: 'idle',
    error: null,
    approxLabel: null,
    isLocating: false,
    isWatching: false,
    lastUpdatedAt: null,
  });

  const watchIdRef = useRef<number | null>(null);
  const inFlightRefreshRef = useRef<Promise<RefreshPositionResult | null> | null>(null);

  const handleSuccess = useCallback((pos: GeolocationPosition, watching: boolean) => {
    setState((prev) => ({
      ...prev,
      position: {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
      },
      accuracy: Math.round(pos.coords.accuracy || 0),
      heading:
        typeof pos.coords.heading === 'number' && !Number.isNaN(pos.coords.heading)
          ? pos.coords.heading
          : prev.heading,
      status: 'ready',
      error: null,
      approxLabel: null,
      isLocating: false,
      isWatching: watching,
      lastUpdatedAt: pos.timestamp || Date.now(),
    }));
  }, []);

  const handleError = useCallback((err: GeolocationPositionError) => {
    const denied = err.code === err.PERMISSION_DENIED;
    const timedOut = err.code === err.TIMEOUT;
    setState((prev) => ({
      ...prev,
      status: prev.position ? prev.status : denied ? 'denied' : 'unavailable',
      error: denied
        ? 'Location access was declined in your browser. Allow location permission or use Drop Pin on the map.'
        : timedOut
          ? 'Location request timed out on this device. Retry, check OS location settings, or use Drop Pin.'
          : 'Browser could not obtain a device location. Check OS/browser location settings or use Drop Pin on the map.',
      isLocating: false,
      isWatching: false,
    }));
  }, []);

  const refreshPosition = useCallback((): Promise<RefreshPositionResult | null> => {
    if (inFlightRefreshRef.current) {
      return inFlightRefreshRef.current;
    }

    const run = async (): Promise<RefreshPositionResult | null> => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        const approx = await fetchApproximateNetworkLocation();
        if (approx) {
          setState((prev) => ({
            ...prev,
            position: { lat: approx.lat, lng: approx.lng },
            accuracy: approx.accuracy,
            status: 'approximate',
            error: null,
            approxLabel: approx.label,
            isLocating: false,
            lastUpdatedAt: Date.now(),
          }));
          return { ...approx, isApproximate: true };
        }
        setState((prev) => ({
          ...prev,
          status: 'unavailable',
          isLocating: false,
          error: 'Geolocation is not supported in this browser.',
        }));
        return null;
      }

      setState((prev) => ({
        ...prev,
        status: prev.position ? prev.status : 'locating',
        isLocating: true,
        error: null,
      }));

      const requestFix = (options: PositionOptions) =>
        new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, options);
        });

      try {
        let pos: GeolocationPosition;
        let usedHighAccuracy = false;
        try {
          // Fast coarse/cached fix first so initial load shows current location right away
          pos = await requestFix({
            enableHighAccuracy: false,
            timeout: 3500,
            maximumAge: 60000,
          });
        } catch (err) {
          const geoErr = err as GeolocationPositionError;
          if (geoErr && geoErr.code === geoErr.PERMISSION_DENIED) {
            throw geoErr;
          }
          // Fall back to direct high-accuracy GPS if coarse location failed
          usedHighAccuracy = true;
          pos = await requestFix({
            enableHighAccuracy: true,
            timeout: 5500,
            maximumAge: 10000,
          });
        }

        handleSuccess(pos, watchIdRef.current !== null);

        // Background refinement to high-accuracy GPS if initial fix was coarse
        if (!usedHighAccuracy && (pos.coords.accuracy || 0) > 40) {
          void requestFix({
            enableHighAccuracy: true,
            timeout: 6000,
            maximumAge: 5000,
          })
            .then((refined) => {
              if ((refined.coords.accuracy || Infinity) <= (pos.coords.accuracy || Infinity)) {
                handleSuccess(refined, watchIdRef.current !== null);
              }
            })
            .catch(() => {
              // Keep the coarse fix if high-accuracy GPS isn't available
            });
        }

        return {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy || 0),
          isApproximate: false,
        };
      } catch (err) {
        const geoErr = err as GeolocationPositionError;
        if (!geoErr || geoErr.code !== geoErr.PERMISSION_DENIED) {
          const approx = await fetchApproximateNetworkLocation();
          if (approx) {
            setState((prev) => ({
              ...prev,
              position: { lat: approx.lat, lng: approx.lng },
              accuracy: approx.accuracy,
              status: 'approximate',
              error: null,
              approxLabel: approx.label,
              isLocating: false,
              lastUpdatedAt: Date.now(),
            }));
            return {
              lat: approx.lat,
              lng: approx.lng,
              accuracy: approx.accuracy,
              isApproximate: true,
            };
          }
        }
        handleError(geoErr);
        return null;
      }
    };

    const promise = run().finally(() => {
      if (inFlightRefreshRef.current === promise) {
        inFlightRefreshRef.current = null;
      }
    });
    inFlightRefreshRef.current = promise;
    return promise;
  }, [handleError, handleSuccess]);

  const startWatching = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    if (watchIdRef.current !== null) return;

    const id = navigator.geolocation.watchPosition(
      (pos) => handleSuccess(pos, true),
      (err) => handleError(err),
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 2000,
      }
    );
    watchIdRef.current = id;
    setState((prev) => ({ ...prev, isWatching: true }));
  }, [handleError, handleSuccess]);

  const stopWatching = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setState((prev) => ({ ...prev, isWatching: false }));
  }, []);

  const setManualPosition = useCallback((coords: LatLng) => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setState({
      position: { lat: coords.lat, lng: coords.lng },
      accuracy: 0,
      heading: null,
      status: 'manual',
      error: null,
      approxLabel: null,
      isLocating: false,
      isWatching: false,
      lastUpdatedAt: Date.now(),
    });
  }, []);

  useEffect(() => {
    void refreshPosition();
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [refreshPosition]);

  return {
    ...state,
    refreshPosition,
    startWatching,
    stopWatching,
    setManualPosition,
  };
}
