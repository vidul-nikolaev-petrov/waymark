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
  const totalMinutes = Math.max(1, Math.round(millis / 60000));
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours} hr ${mins} min` : `${hours} hr`;
}
