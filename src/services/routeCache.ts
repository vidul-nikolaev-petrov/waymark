import {
  calculateHaversineMeters,
  type ActiveRouteSummary,
  type LatLng,
  type TravelModeOption,
} from '../types/location';

const ROUTE_CACHE_STORAGE_KEY = 'waymark_route_cache_v1';
const ROUTE_CACHE_TTL_MS = 15 * 60 * 1000;
const ROUTE_CACHE_MAX_ENTRIES = 25;
const ORIGIN_REUSE_METERS = 30;
const DEST_MATCH_METERS = 2;
const RATE_LIMIT_COOLDOWN_MS = 30 * 1000;

export interface RouteBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface CachedRouteEntry {
  key: string;
  origin: LatLng;
  destination: LatLng;
  travelMode: TravelModeOption;
  paths: LatLng[][];
  viewport: RouteBounds | null;
  summary: ActiveRouteSummary;
  cachedAt: number;
}

const memoryCache = new Map<string, CachedRouteEntry>();
let storageHydrated = false;
let rateLimitedUntil = 0;

function hydrateFromSessionStorage(): void {
  if (storageHydrated) return;
  storageHydrated = true;
  if (typeof window === 'undefined') return;
  try {
    const raw = window.sessionStorage.getItem(ROUTE_CACHE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as CachedRouteEntry[];
    if (!Array.isArray(parsed)) return;
    const now = Date.now();
    for (const item of parsed) {
      if (
        item &&
        typeof item.key === 'string' &&
        typeof item.cachedAt === 'number' &&
        now - item.cachedAt < ROUTE_CACHE_TTL_MS &&
        Array.isArray(item.paths) &&
        item.summary
      ) {
        memoryCache.set(item.key, item);
      }
    }
  } catch {
    // Ignore storage parse errors
  }
}

function persistToSessionStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Array.from(memoryCache.values())
      .sort((a, b) => b.cachedAt - a.cachedAt)
      .slice(0, ROUTE_CACHE_MAX_ENTRIES);
    window.sessionStorage.setItem(ROUTE_CACHE_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors
  }
}

export function buildRouteCacheKey(
  origin: LatLng,
  destination: LatLng,
  travelMode: TravelModeOption
): string {
  return `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}->${destination.lat.toFixed(5)},${destination.lng.toFixed(5)}:${travelMode}`;
}

export function getCachedRoute(
  origin: LatLng,
  destination: LatLng,
  travelMode: TravelModeOption
): CachedRouteEntry | null {
  hydrateFromSessionStorage();
  const now = Date.now();
  const exactKey = buildRouteCacheKey(origin, destination, travelMode);
  const exact = memoryCache.get(exactKey);

  if (exact) {
    if (now - exact.cachedAt < ROUTE_CACHE_TTL_MS) {
      return exact;
    }
    memoryCache.delete(exactKey);
    persistToSessionStorage();
  }

  // Fallback: reuse a fresh route if GPS drifted only slightly (< 30 m)
  for (const [key, entry] of memoryCache.entries()) {
    if (now - entry.cachedAt >= ROUTE_CACHE_TTL_MS) {
      memoryCache.delete(key);
      continue;
    }
    if (entry.travelMode !== travelMode) continue;
    const destDelta = calculateHaversineMeters(entry.destination, destination);
    if (destDelta > DEST_MATCH_METERS) continue;
    const originDelta = calculateHaversineMeters(entry.origin, origin);
    if (originDelta <= ORIGIN_REUSE_METERS) {
      return entry;
    }
  }

  return null;
}

export function setCachedRoute(entry: Omit<CachedRouteEntry, 'key' | 'cachedAt'>): CachedRouteEntry {
  hydrateFromSessionStorage();
  const key = buildRouteCacheKey(entry.origin, entry.destination, entry.travelMode);
  const fullEntry: CachedRouteEntry = {
    ...entry,
    key,
    cachedAt: Date.now(),
  };

  if (memoryCache.has(key)) {
    memoryCache.delete(key);
  }
  memoryCache.set(key, fullEntry);

  while (memoryCache.size > ROUTE_CACHE_MAX_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (!oldestKey) break;
    memoryCache.delete(oldestKey);
  }

  persistToSessionStorage();
  return fullEntry;
}

export function markRouteRateLimited(): void {
  rateLimitedUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
}

export function isRouteRateLimited(): boolean {
  return Date.now() < rateLimitedUntil;
}

export function clearRouteRateLimit(): void {
  rateLimitedUntil = 0;
}
