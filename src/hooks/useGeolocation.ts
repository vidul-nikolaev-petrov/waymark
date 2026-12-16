import { useCallback, useEffect, useRef, useState } from 'react';
import type { LatLng } from '../types/location';

export type GeoStatus = 'idle' | 'locating' | 'ready' | 'manual' | 'denied' | 'unavailable';

export interface GeolocationState {
  position: LatLng | null;
  accuracy: number;
  heading: number | null;
  status: GeoStatus;
  error: string | null;
  isLocating: boolean;
  isWatching: boolean;
  lastUpdatedAt: number | null;
}

export function useGeolocation() {
  const [state, setState] = useState<GeolocationState>({
    position: null,
    accuracy: 0,
    heading: null,
    status: 'idle',
    error: null,
    isLocating: false,
    isWatching: false,
    lastUpdatedAt: null,
  });

  const watchIdRef = useRef<number | null>(null);

  const handleSuccess = useCallback((pos: GeolocationPosition, watching: boolean) => {
    setState((prev) => ({
      ...prev,
      position: {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
      },
      accuracy: Math.round(pos.coords.accuracy || 0),
      heading: typeof pos.coords.heading === 'number' && !Number.isNaN(pos.coords.heading) ? pos.coords.heading : prev.heading,
      status: 'ready',
      error: null,
      isLocating: false,
      isWatching: watching,
      lastUpdatedAt: pos.timestamp || Date.now(),
    }));
  }, []);

  const handleError = useCallback((err: GeolocationPositionError) => {
    const denied = err.code === err.PERMISSION_DENIED;
    setState((prev) => ({
      ...prev,
      status: prev.position ? prev.status : denied ? 'denied' : 'unavailable',
      error: denied
        ? 'Location access was declined in your browser. Allow location permission or use Drop Pin on the map.'
        : 'Unable to acquire GPS fix from this device. You can retry or use Drop Pin on the map.',
      isLocating: false,
      isWatching: false,
    }));
  }, []);

  const refreshPosition = useCallback((): Promise<{ lat: number; lng: number; accuracy: number } | null> => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setState((prev) => ({
        ...prev,
        status: 'unavailable',
        isLocating: false,
        error: 'Geolocation is not supported in this browser.',
      }));
      return Promise.resolve(null);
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

    return requestFix({
      enableHighAccuracy: true,
      timeout: 8000,
      maximumAge: 5000,
    })
      .catch((err: GeolocationPositionError) => {
        // Desktop browsers often fail high-accuracy GPS; retry with network/OS location
        if (err && err.code !== err.PERMISSION_DENIED) {
          return requestFix({
            enableHighAccuracy: false,
            timeout: 10000,
            maximumAge: 60000,
          });
        }
        throw err;
      })
      .then((pos) => {
        handleSuccess(pos, watchIdRef.current !== null);
        return {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy || 0),
        };
      })
      .catch((err: GeolocationPositionError) => {
        handleError(err);
        return null;
      });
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
