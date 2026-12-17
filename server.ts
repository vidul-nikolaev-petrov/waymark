import express from 'express';
import { isIP } from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (
    normalized === '::1' ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    normalized.startsWith('fe80:')
  ) {
    return true;
  }
  const parts = normalized.split('.').map(Number);
  if (parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    const [a, b] = parts;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }
  return false;
}

function extractPublicClientIp(req: express.Request): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  const candidates: string[] = [];
  if (typeof forwarded === 'string') {
    for (const part of forwarded.split(',')) {
      candidates.push(part.trim());
    }
  } else if (Array.isArray(forwarded)) {
    for (const entry of forwarded) {
      for (const part of entry.split(',')) {
        candidates.push(part.trim());
      }
    }
  }
  if (req.socket?.remoteAddress) {
    candidates.push(req.socket.remoteAddress.trim());
  }

  for (const raw of candidates) {
    const cleaned = raw.startsWith('::ffff:') ? raw.slice(7) : raw;
    if (isIP(cleaned) !== 0 && !isPrivateOrReservedIp(cleaned)) {
      return cleaned;
    }
  }
  return null;
}

app.get('/api/locate/approx', async (req, res) => {
  const clientIp = extractPublicClientIp(req);
  if (!clientIp) {
    res.status(503).json({
      error: 'NO_PUBLIC_IP',
      message: 'Approximate network location is unavailable on a local address.',
    });
    return;
  }

  try {
    const primaryResp = await fetch(
      `https://ipwho.is/${encodeURIComponent(clientIp)}?fields=success,latitude,longitude,city,country`,
      { signal: AbortSignal.timeout(3500) }
    );
    if (primaryResp.ok) {
      const data = (await primaryResp.json()) as {
        success?: boolean;
        latitude?: number;
        longitude?: number;
        city?: string;
        country?: string;
      };
      if (
        data.success &&
        typeof data.latitude === 'number' &&
        typeof data.longitude === 'number' &&
        Number.isFinite(data.latitude) &&
        Number.isFinite(data.longitude) &&
        data.latitude >= -90 &&
        data.latitude <= 90 &&
        data.longitude >= -180 &&
        data.longitude <= 180
      ) {
        res.json({
          lat: data.latitude,
          lng: data.longitude,
          accuracy: 5000,
          label: [data.city, data.country].filter(Boolean).join(', '),
          source: 'ip',
        });
        return;
      }
    }
  } catch {
    // Fall through to secondary lookup
  }

  try {
    const secondaryResp = await fetch(
      `https://ipapi.co/${encodeURIComponent(clientIp)}/json/`,
      { signal: AbortSignal.timeout(3500) }
    );
    if (secondaryResp.ok) {
      const data = (await secondaryResp.json()) as {
        latitude?: number;
        longitude?: number;
        city?: string;
        country_name?: string;
      };
      if (
        typeof data.latitude === 'number' &&
        typeof data.longitude === 'number' &&
        Number.isFinite(data.latitude) &&
        Number.isFinite(data.longitude) &&
        data.latitude >= -90 &&
        data.latitude <= 90 &&
        data.longitude >= -180 &&
        data.longitude <= 180
      ) {
        res.json({
          lat: data.latitude,
          lng: data.longitude,
          accuracy: 5000,
          label: [data.city, data.country_name].filter(Boolean).join(', '),
          source: 'ip',
        });
        return;
      }
    }
  } catch {
    // Fall through to unavailable response
  }

  res.status(503).json({
    error: 'APPROX_LOCATE_FAILED',
    message: 'Approximate network location lookup failed.',
  });
});

interface CachedGeocodeEntry {
  formattedAddress: string;
  shortLabel: string;
  placeId: string | null;
}

const reverseGeocodeCache = new Map<string, CachedGeocodeEntry>();

app.get('/api/geocode/reverse', async (req, res) => {
  const latRaw = Number(req.query.lat);
  const lngRaw = Number(req.query.lng);

  if (
    !Number.isFinite(latRaw) ||
    !Number.isFinite(lngRaw) ||
    latRaw < -90 ||
    latRaw > 90 ||
    lngRaw < -180 ||
    lngRaw > 180
  ) {
    res.status(400).json({ error: 'INVALID_COORDINATES', message: 'Valid lat and lng query parameters are required.' });
    return;
  }

  const cacheKey = `${latRaw.toFixed(4)},${lngRaw.toFixed(4)}`;
  const cached = reverseGeocodeCache.get(cacheKey);
  if (cached) {
    res.json(cached);
    return;
  }

  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('lat', String(latRaw));
    url.searchParams.set('lon', String(lngRaw));
    url.searchParams.set('zoom', '18');
    url.searchParams.set('addressdetails', '1');

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'User-Agent': 'Waymark/1.0 (https://github.com/waymark-app)',
        'Accept-Language': 'en',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(5000),
    });

    if (response.status === 429) {
      res.status(429).json({
        error: 'RATE_LIMITED',
        message: 'Address lookup is temporarily busy. Please try again in a moment.',
      });
      return;
    }

    if (!response.ok) {
      res.status(response.status).json({
        error: 'GEOCODE_ERROR',
        message: 'Reverse geocoding request failed.',
      });
      return;
    }

    const payload = (await response.json()) as {
      place_id?: number | string;
      name?: string;
      display_name?: string;
      address?: {
        house_number?: string;
        road?: string;
        pedestrian?: string;
        footway?: string;
        path?: string;
        neighbourhood?: string;
        suburb?: string;
        city?: string;
        town?: string;
        village?: string;
        municipality?: string;
        amenity?: string;
        tourism?: string;
        leisure?: string;
      };
    };

    const formattedAddress = payload.display_name || '';
    const addr = payload.address;
    let shortLabel = payload.name?.trim() || '';

    if (!shortLabel && addr) {
      const street = addr.road || addr.pedestrian || addr.footway || addr.path;
      if (street && addr.house_number) {
        shortLabel = `${addr.house_number} ${street}`;
      } else if (street) {
        shortLabel = street;
      } else {
        shortLabel =
          addr.amenity ||
          addr.tourism ||
          addr.leisure ||
          addr.neighbourhood ||
          addr.suburb ||
          addr.city ||
          addr.town ||
          addr.village ||
          addr.municipality ||
          '';
      }
    }

    if (!shortLabel && formattedAddress) {
      shortLabel = formattedAddress.split(',')[0]?.trim() || '';
    }

    const result: CachedGeocodeEntry = {
      formattedAddress,
      shortLabel,
      placeId: payload.place_id !== undefined ? String(payload.place_id) : null,
    };

    if (reverseGeocodeCache.size >= 200) {
      const oldestKey = reverseGeocodeCache.keys().next().value;
      if (oldestKey) reverseGeocodeCache.delete(oldestKey);
    }
    reverseGeocodeCache.set(cacheKey, result);

    res.json(result);
  } catch (err) {
    console.error('Reverse geocode proxy error:', err);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Failed to reach reverse geocoding service.' });
  }
});

interface OsrmStep {
  distance?: number;
  duration?: number;
  name?: string;
  maneuver?: {
    type?: string;
    modifier?: string;
    exit?: number;
  };
}

interface OsrmResponse {
  code?: string;
  routes?: Array<{
    distance?: number;
    duration?: number;
    geometry?: {
      type?: string;
      coordinates?: Array<[number, number]>;
    };
    legs?: Array<{
      steps?: OsrmStep[];
    }>;
  }>;
}

function formatOsrmStepDistance(meters: number | undefined): string {
  if (typeof meters !== 'number' || !Number.isFinite(meters) || meters <= 0) return '';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatOsrmStepDuration(seconds: number | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return '';
  const mins = Math.round(seconds / 60);
  if (mins < 1) return `${Math.max(1, Math.round(seconds))} sec`;
  return `${mins} min`;
}

function formatOsrmInstruction(step: OsrmStep): string {
  const type = step.maneuver?.type || '';
  const modifier = (step.maneuver?.modifier || '').replace(/_/g, ' ');
  const name = step.name?.trim() || '';
  const onto = name ? ` onto ${name}` : '';

  switch (type) {
    case 'depart':
      return `Head${modifier ? ` ${modifier}` : ''}${name ? ` on ${name}` : ''}`.trim();
    case 'arrive':
      return 'Arrive at your saved spot';
    case 'turn':
    case 'end of road':
    case 'fork':
      return `${modifier ? `Turn ${modifier}` : 'Turn'}${onto}`.trim();
    case 'new name':
    case 'continue':
      return `Continue${modifier && modifier !== 'straight' ? ` ${modifier}` : ''}${onto}`.trim();
    case 'merge':
      return `Merge${modifier ? ` ${modifier}` : ''}${onto}`.trim();
    case 'on ramp':
    case 'off ramp':
      return `Take the ramp${modifier ? ` ${modifier}` : ''}${onto}`.trim();
    case 'roundabout':
    case 'rotary': {
      const exitNum = step.maneuver?.exit;
      return `At roundabout, take${exitNum ? ` exit ${exitNum}` : ' the exit'}${onto}`.trim();
    }
    default:
      if (name) return `Continue on ${name}`;
      return modifier ? `Keep ${modifier}` : 'Continue straight';
  }
}

interface ValhallaManeuver {
  instruction?: string;
  length?: number;
  time?: number;
}

interface ValhallaLeg {
  shape?: string;
  maneuvers?: ValhallaManeuver[];
  summary?: {
    length?: number;
    time?: number;
    min_lat?: number;
    min_lon?: number;
    max_lat?: number;
    max_lon?: number;
  };
}

interface ValhallaResponse {
  trip?: {
    legs?: ValhallaLeg[];
    summary?: {
      length?: number;
      time?: number;
      min_lat?: number;
      min_lon?: number;
      max_lat?: number;
      max_lon?: number;
    };
  };
}

function decodePolyline6(encoded: string): Array<{ lat: number; lng: number }> {
  const coords: Array<{ lat: number; lng: number }> = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    coords.push({ lat: lat / 1e6, lng: lng / 1e6 });
  }

  return coords;
}

function computeBoundsFromPath(path: Array<{ lat: number; lng: number }>) {
  let south = Infinity;
  let north = -Infinity;
  let west = Infinity;
  let east = -Infinity;
  for (const pt of path) {
    if (pt.lat < south) south = pt.lat;
    if (pt.lat > north) north = pt.lat;
    if (pt.lng < west) west = pt.lng;
    if (pt.lng > east) east = pt.lng;
  }
  return Number.isFinite(south) &&
    Number.isFinite(north) &&
    Number.isFinite(west) &&
    Number.isFinite(east)
    ? { south, west, north, east }
    : null;
}

app.get('/api/route', async (req, res) => {
  const originLat = Number(req.query.originLat);
  const originLng = Number(req.query.originLng);
  const destLat = Number(req.query.destLat);
  const destLng = Number(req.query.destLng);
  const modeRaw = String(req.query.mode || 'WALKING').toUpperCase();
  const travelMode =
    modeRaw === 'DRIVING' || modeRaw === 'BICYCLING' || modeRaw === 'TRANSIT'
      ? modeRaw
      : 'WALKING';

  const coords = [originLat, originLng, destLat, destLng];
  if (
    coords.some((n) => !Number.isFinite(n)) ||
    originLat < -90 ||
    originLat > 90 ||
    destLat < -90 ||
    destLat > 90 ||
    originLng < -180 ||
    originLng > 180 ||
    destLng < -180 ||
    destLng > 180
  ) {
    res.status(400).json({ error: 'INVALID_COORDINATES', message: 'Valid origin and destination coordinates are required.' });
    return;
  }

  // 1. Primary: Valhalla with true shortest-distance costing
  const valhallaAttempts: Array<{ costing: string; useShortestOption: boolean }> =
    travelMode === 'WALKING'
      ? [{ costing: 'pedestrian', useShortestOption: true }]
      : travelMode === 'BICYCLING'
        ? [{ costing: 'bicycle', useShortestOption: true }]
        : travelMode === 'TRANSIT'
          ? [
              { costing: 'multimodal', useShortestOption: false },
              { costing: 'auto', useShortestOption: true },
            ]
          : [{ costing: 'auto', useShortestOption: true }];

  for (const attempt of valhallaAttempts) {
    try {
      const body: Record<string, unknown> = {
        locations: [
          { lat: originLat, lon: originLng },
          { lat: destLat, lon: destLng },
        ],
        costing: attempt.costing,
        units: 'kilometers',
        language: 'en-US',
      };
      if (attempt.useShortestOption) {
        body.costing_options = {
          [attempt.costing]: { shortest: true },
        };
      }

      const upstream = await fetch('https://valhalla1.openstreetmap.de/route', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Waymark/1.0 (https://github.com/waymark-app)',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(7000),
      });

      if (upstream.status === 429) {
        res.status(429).json({ error: 'RATE_LIMITED', message: 'Routing service is temporarily busy.' });
        return;
      }

      if (!upstream.ok) {
        continue;
      }

      const data = (await upstream.json()) as ValhallaResponse;
      const legs = data.trip?.legs;
      if (!Array.isArray(legs) || legs.length === 0) {
        continue;
      }

      const combinedPath: Array<{ lat: number; lng: number }> = [];
      const steps: Array<{ instruction: string; distanceText: string; durationText: string }> = [];

      for (const leg of legs) {
        if (leg.shape) {
          const decoded = decodePolyline6(leg.shape);
          for (const pt of decoded) {
            combinedPath.push(pt);
          }
        }
        for (const maneuver of leg.maneuvers ?? []) {
          const instruction = maneuver.instruction?.trim();
          if (!instruction) continue;
          const meters = typeof maneuver.length === 'number' ? maneuver.length * 1000 : undefined;
          steps.push({
            instruction,
            distanceText: formatOsrmStepDistance(meters),
            durationText: formatOsrmStepDuration(maneuver.time),
          });
        }
      }

      if (combinedPath.length === 0) {
        continue;
      }

      const summary = data.trip?.summary;
      const distanceMeters = Math.round((summary?.length ?? 0) * 1000);
      const durationSeconds = summary?.time ?? 0;

      const viewport =
        summary &&
        typeof summary.min_lat === 'number' &&
        typeof summary.min_lon === 'number' &&
        typeof summary.max_lat === 'number' &&
        typeof summary.max_lon === 'number'
          ? {
              south: summary.min_lat,
              west: summary.min_lon,
              north: summary.max_lat,
              east: summary.max_lon,
            }
          : computeBoundsFromPath(combinedPath);

      res.json({
        paths: [combinedPath],
        viewport,
        summary: {
          distanceMeters,
          durationMillis: Math.round(durationSeconds * 1000),
          travelMode,
          steps,
        },
      });
      return;
    } catch {
      // Fall through to next attempt or OSRM fallback
    }
  }

  // 2. Fallback: OSRM requesting alternatives and picking the shortest distance
  const profileMap: Record<string, { baseUrl: string; profile: string }> = {
    WALKING: { baseUrl: 'https://routing.openstreetmap.de/routed-foot/route/v1', profile: 'foot' },
    BICYCLING: { baseUrl: 'https://routing.openstreetmap.de/routed-bike/route/v1', profile: 'bike' },
    DRIVING: { baseUrl: 'https://routing.openstreetmap.de/routed-car/route/v1', profile: 'driving' },
    TRANSIT: { baseUrl: 'https://routing.openstreetmap.de/routed-car/route/v1', profile: 'driving' },
  };

  const selected = profileMap[travelMode];
  const coordSegment = `${originLng},${originLat};${destLng},${destLat}`;
  const query = 'overview=full&geometries=geojson&steps=true&alternatives=3';

  const candidates: Array<{ url: string; fallbackFromDriving: boolean }> = [
    { url: `${selected.baseUrl}/${selected.profile}/${coordSegment}?${query}`, fallbackFromDriving: false },
    {
      url: `https://router.project-osrm.org/route/v1/driving/${coordSegment}?${query}`,
      fallbackFromDriving: travelMode === 'WALKING' || travelMode === 'BICYCLING',
    },
  ];

  for (const candidate of candidates) {
    try {
      const upstream = await fetch(candidate.url, {
        headers: {
          'User-Agent': 'Waymark/1.0 (https://github.com/waymark-app)',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(7000),
      });

      if (upstream.status === 429) {
        res.status(429).json({ error: 'RATE_LIMITED', message: 'Routing service is temporarily busy.' });
        return;
      }

      if (!upstream.ok) {
        continue;
      }

      const data = (await upstream.json()) as OsrmResponse;
      const validRoutes = (data.routes ?? []).filter(
        (r) => Array.isArray(r.geometry?.coordinates) && r.geometry.coordinates.length > 0
      );

      if (data.code !== 'Ok' || validRoutes.length === 0) {
        continue;
      }

      const route = validRoutes.reduce((shortest, current) => {
        const curDist = typeof current.distance === 'number' ? current.distance : Infinity;
        const bestDist = typeof shortest.distance === 'number' ? shortest.distance : Infinity;
        return curDist < bestDist ? current : shortest;
      });

      const rawCoords = route.geometry!.coordinates!;
      const path = rawCoords.map(([lng, lat]) => ({ lat, lng }));
      const viewport = computeBoundsFromPath(path);

      const distanceMeters = Math.round(route.distance ?? 0);
      let durationSeconds = route.duration ?? 0;
      if (candidate.fallbackFromDriving && distanceMeters > 0) {
        const speedMps = travelMode === 'WALKING' ? 1.35 : 4.2;
        durationSeconds = distanceMeters / speedMps;
      }

      const rawSteps = route.legs?.[0]?.steps ?? [];
      const steps = rawSteps
        .map((st) => ({
          instruction: formatOsrmInstruction(st),
          distanceText: formatOsrmStepDistance(st.distance),
          durationText: formatOsrmStepDuration(st.duration),
        }))
        .filter((s) => s.instruction.length > 0);

      res.json({
        paths: [path],
        viewport,
        summary: {
          distanceMeters,
          durationMillis: Math.round(durationSeconds * 1000),
          travelMode,
          steps,
        },
      });
      return;
    } catch {
      // Try next candidate
    }
  }

  res.status(502).json({
    error: 'ROUTE_UNAVAILABLE',
    message: 'Could not calculate a route from the routing service.',
  });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Waymark server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
