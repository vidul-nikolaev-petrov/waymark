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

  const apiKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) {
    res.status(503).json({ error: 'MISSING_API_KEY', message: 'Google Maps API key is not configured.' });
    return;
  }

  try {
    const url = new URL('https://geocode.googleapis.com/v4/geocode/location');
    url.searchParams.append('location.latitude', String(latRaw));
    url.searchParams.append('location.longitude', String(lngRaw));
    url.searchParams.append('languageCode', 'en');

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'results.placeId,results.formattedAddress,results.addressComponents,results.types',
        'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
      },
    });

    const payload = (await response.json()) as {
      results?: Array<{
        placeId?: string;
        formattedAddress?: string;
        addressComponents?: Array<{
          longText?: string;
          shortText?: string;
          types?: string[];
        }>;
      }>;
      error?: {
        code?: number;
        status?: string;
        message?: string;
      };
    };

    if (response.status === 429 || payload?.error?.status === 'RESOURCE_EXHAUSTED') {
      res.status(429).json({
        error: 'RESOURCE_EXHAUSTED',
        message: payload?.error?.message || 'Google Maps Platform quota exceeded.',
      });
      return;
    }

    if (!response.ok) {
      res.status(response.status).json({
        error: payload?.error?.status || 'GEOCODE_ERROR',
        message: payload?.error?.message || 'Reverse geocoding request failed.',
      });
      return;
    }

    const first = payload.results?.[0];
    const formattedAddress = first?.formattedAddress || '';
    let shortLabel = '';

    if (first?.addressComponents && first.addressComponents.length > 0) {
      const route = first.addressComponents.find((c) => c.types?.includes('route'))?.shortText;
      const streetNumber = first.addressComponents.find((c) => c.types?.includes('street_number'))?.shortText;
      const neighborhood = first.addressComponents.find(
        (c) => c.types?.includes('neighborhood') || c.types?.includes('sublocality')
      )?.longText;
      const locality = first.addressComponents.find((c) => c.types?.includes('locality'))?.longText;

      if (route && streetNumber) {
        shortLabel = `${streetNumber} ${route}`;
      } else if (route) {
        shortLabel = route;
      } else if (neighborhood) {
        shortLabel = neighborhood;
      } else if (locality) {
        shortLabel = locality;
      }
    }

    if (!shortLabel && formattedAddress) {
      shortLabel = formattedAddress.split(',')[0]?.trim() || '';
    }

    res.json({
      formattedAddress,
      shortLabel,
      placeId: first?.placeId || null,
    });
  } catch (err) {
    console.error('Reverse geocode proxy error:', err);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Failed to reach reverse geocoding service.' });
  }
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
