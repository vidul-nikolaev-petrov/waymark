export interface LatLng {
  lat: number;
  lng: number;
}

export interface SavedLocation {
  id: string;
  ownerId: string;
  title: string;
  address: string;
  notes: string;
  tags: string[];
  lat: number;
  lng: number;
  accuracy: number;
  isPinned: boolean;
  createdAt: number;
  updatedAt: number;
}

export type TravelModeOption = 'WALKING' | 'DRIVING' | 'BICYCLING' | 'TRANSIT';

export interface RouteStepSummary {
  instruction: string;
  distanceText: string;
  durationText: string;
}

export interface ActiveRouteSummary {
  distanceMeters: number;
  durationMillis: number;
  travelMode: TravelModeOption;
  steps: RouteStepSummary[];
  paths?: LatLng[][];
}

// Synchronized directly with firebase-blueprint.json constraints
export const LOCATION_LIMITS = {
  TITLE_MIN: 1,
  TITLE_MAX: 120,
  ADDRESS_MAX: 300,
  NOTES_MAX: 2000,
  TAGS_MAX_COUNT: 10,
  TAG_MIN: 1,
  TAG_MAX: 32,
  OWNER_PATTERN: /^[a-zA-Z0-9_\-]+$/,
} as const;

export const SUGGESTED_TAGS = [
  'Parking',
  'Trailhead',
  'Transit',
  'Hotel',
  'Meetup',
  'Cafe',
  'Viewpoint',
  'Errand',
] as const;

export function sanitizeLocationInput(input: {
  title: string;
  address?: string;
  notes?: string;
  tags?: string[];
  lat: number;
  lng: number;
  accuracy?: number;
}) {
  const cleanTitle = input.title.trim().slice(0, LOCATION_LIMITS.TITLE_MAX) || 'Saved Spot';
  const cleanAddress = (input.address ?? '').trim().slice(0, LOCATION_LIMITS.ADDRESS_MAX);
  const cleanNotes = (input.notes ?? '').trim().slice(0, LOCATION_LIMITS.NOTES_MAX);

  const uniqueTags: string[] = [];
  for (const raw of input.tags ?? []) {
    const t = raw.trim().slice(0, LOCATION_LIMITS.TAG_MAX);
    if (t.length >= LOCATION_LIMITS.TAG_MIN && !uniqueTags.includes(t)) {
      uniqueTags.push(t);
    }
    if (uniqueTags.length >= LOCATION_LIMITS.TAGS_MAX_COUNT) break;
  }

  const lat = Math.max(-90, Math.min(90, Number(input.lat) || 0));
  const lng = Math.max(-180, Math.min(180, Number(input.lng) || 0));
  const accuracy = Math.max(0, Math.min(1000000, Math.round(Number(input.accuracy) || 0)));

  return {
    title: cleanTitle,
    address: cleanAddress,
    notes: cleanNotes,
    tags: uniqueTags,
    lat,
    lng,
    accuracy,
  };
}

export function formatCoordinates(lat: number, lng: number): string {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lngDir = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(5)}° ${latDir}, ${Math.abs(lng).toFixed(5)}° ${lngDir}`;
}

export function calculateHaversineMeters(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function calculateBearingDegrees(from: LatLng, to: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function bearingToCardinal(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

export function formatDistance(meters: number, unit: 'metric' | 'imperial' = 'metric'): string {
  if (unit === 'imperial') {
    const feet = meters * 3.28084;
    if (feet < 1000) return `${Math.round(feet)} ft`;
    const miles = meters / 1609.344;
    return `${miles.toFixed(miles < 10 ? 2 : 1)} mi`;
  }
  if (meters < 1000) return `${Math.round(meters)} m`;
  const km = meters / 1000;
  return `${km.toFixed(km < 10 ? 2 : 1)} km`;
}

export function formatDuration(millis: number): string {
  if (millis <= 0) return '0 min';
  const totalMinutes = Math.max(1, Math.round(millis / 60000));
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours} hr ${mins} min` : `${hours} hr`;
}

export function estimateLiveRouteProgress(
  summary: ActiveRouteSummary,
  currentPosition: LatLng | null
): { distanceMeters: number; durationMillis: number } {
  if (!currentPosition || !summary.paths || summary.paths.length === 0) {
    return {
      distanceMeters: summary.distanceMeters,
      durationMillis: summary.durationMillis,
    };
  }

  const cosLat = Math.cos((currentPosition.lat * Math.PI) / 180);
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * cosLat;

  const toLocal = (pt: LatLng) => ({
    x: (pt.lng - currentPosition.lng) * metersPerDegLng,
    y: (pt.lat - currentPosition.lat) * metersPerDegLat,
  });

  const segments: Array<{
    ax: number;
    ay: number;
    bx: number;
    by: number;
    length: number;
  }> = [];

  let totalPolylineMeters = 0;

  for (const polyline of summary.paths) {
    if (polyline.length < 2) continue;
    for (let i = 0; i < polyline.length - 1; i++) {
      const a = toLocal(polyline[i]);
      const b = toLocal(polyline[i + 1]);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (length <= 0) continue;
      segments.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, length });
      totalPolylineMeters += length;
    }
  }

  if (segments.length === 0 || totalPolylineMeters <= 0) {
    return {
      distanceMeters: summary.distanceMeters,
      durationMillis: summary.durationMillis,
    };
  }

  const suffixMeters = new Array<number>(segments.length).fill(0);
  for (let i = segments.length - 2; i >= 0; i--) {
    suffixMeters[i] = suffixMeters[i + 1] + segments[i + 1].length;
  }

  let bestDistToRoute = Infinity;
  let bestRemainingPolylineMeters = totalPolylineMeters;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const dx = seg.bx - seg.ax;
    const dy = seg.by - seg.ay;
    const lenSq = dx * dx + dy * dy;
    const t = Math.max(0, Math.min(1, -(seg.ax * dx + seg.ay * dy) / lenSq));
    const cx = seg.ax + t * dx;
    const cy = seg.ay + t * dy;
    const dist = Math.hypot(cx, cy);

    if (dist < bestDistToRoute) {
      bestDistToRoute = dist;
      bestRemainingPolylineMeters = (1 - t) * seg.length + suffixMeters[i];
    }
  }

  const scale = summary.distanceMeters > 0 ? summary.distanceMeters / totalPolylineMeters : 1;
  const scaledRemaining = bestRemainingPolylineMeters * scale;
  const offRouteExtra = bestDistToRoute > 15 ? bestDistToRoute - 15 : 0;
  const liveDistanceMeters = Math.max(0, Math.round(scaledRemaining + offRouteExtra));

  const liveDurationMillis =
    summary.distanceMeters > 0
      ? Math.max(0, Math.round(summary.durationMillis * (liveDistanceMeters / summary.distanceMeters)))
      : summary.durationMillis;

  return {
    distanceMeters: liveDistanceMeters,
    durationMillis: liveDurationMillis,
  };
}
