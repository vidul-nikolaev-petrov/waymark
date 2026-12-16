import express from 'express';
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
