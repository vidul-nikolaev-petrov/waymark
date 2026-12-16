export interface ReverseGeocodeResult {
  formattedAddress: string;
  shortLabel: string;
  placeId: string | null;
}

const geocodeCache = new Map<string, ReverseGeocodeResult>();
const inFlightGeocode = new Map<string, Promise<ReverseGeocodeResult>>();

export async function reverseGeocode(lat: number, lng: number): Promise<ReverseGeocodeResult> {
  const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = geocodeCache.get(key);
  if (cached) {
    return cached;
  }

  const existing = inFlightGeocode.get(key);
  if (existing) {
    return existing;
  }

  const requestPromise = (async (): Promise<ReverseGeocodeResult> => {
    try {
      const res = await fetch(
        `/api/geocode/reverse?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`
      );

      if (res.status === 429) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        return { formattedAddress: '', shortLabel: '', placeId: null };
      }

      const data = (await res.json()) as {
        formattedAddress?: string;
        shortLabel?: string;
        placeId?: string | null;
        error?: string;
      };

      if (data?.error === 'RESOURCE_EXHAUSTED') {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        return { formattedAddress: '', shortLabel: '', placeId: null };
      }

      if (!res.ok) {
        return { formattedAddress: '', shortLabel: '', placeId: null };
      }

      const result: ReverseGeocodeResult = {
        formattedAddress: data.formattedAddress ?? '',
        shortLabel: data.shortLabel ?? '',
        placeId: data.placeId ?? null,
      };

      if (result.formattedAddress || result.shortLabel) {
        if (geocodeCache.size >= 50) {
          const oldest = geocodeCache.keys().next().value;
          if (oldest) geocodeCache.delete(oldest);
        }
        geocodeCache.set(key, result);
      }

      return result;
    } catch {
      return { formattedAddress: '', shortLabel: '', placeId: null };
    } finally {
      inFlightGeocode.delete(key);
    }
  })();

  inFlightGeocode.set(key, requestPromise);
  return requestPromise;
}
