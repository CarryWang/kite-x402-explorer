import { MAX_PAYMENT_SIGNATURE_BYTES, MAX_REQUEST_BODY_BYTES, requestPublic } from './outbound.js';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { INITIAL_SERVICES } from '../src/services/sample-services.js';
import { buildDemoChallenge, findDemoEndpoint } from '../src/lib/demo-challenge.js';
import { parseAndValidateManifest } from '../src/services/manifest-loader.js';
import { buildMockSettlement } from './mock-settlement.js';
import { OfficialRegistry } from './official-registry.js';
import { parseServerConfig } from './config.js';
import { probeRegisteredService } from './service-probe.js';
import { createOperationalMetrics } from './operational-metrics.js';
import { createRequestRateLimiter } from './rate-limit.js';
import { apiContentPolicy, browserSecurityHeaders } from './browser-security.js';

dotenv.config();

const app = express();
const port = Number(process.env.PORT || 3001);
const config = parseServerConfig(process.env);
const { registrySource, registryCommit, allowedOrigins } = config;
const metrics = createOperationalMetrics();

app.disable('x-powered-by');
app.use(browserSecurityHeaders);
app.use('/api', apiContentPolicy);
app.use('/api', cors({
  origin: config.corsAllowedOrigins,
  methods: ['GET', 'HEAD', 'POST'],
  allowedHeaders: ['Accept', 'Content-Type', 'Payment-Signature'],
  exposedHeaders: ['Payment-Required', 'Payment-Response', 'Retry-After'],
}));
app.get('/api/metrics', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(metrics.snapshot());
});
app.use('/api', metrics.track);

app.use('/api/proxy', createRequestRateLimiter({ peerLimit: 120, processLimit: 600 }));
app.use('/api/probe', createRequestRateLimiter({ peerLimit: 600, processLimit: 3000 }));

app.use('/api/proxy', (req: Request, res: Response, next: NextFunction) => {
  if (!['GET', 'HEAD', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, HEAD, POST');
    res.status(405).json({error: 'Unsupported proxy method'});
    return;
  }
  if (req.method === 'POST' && !req.is('application/json')) {
    res.status(415).json({error: 'Proxy POST requires JSON'});
    return;
  }
  if (req.method !== 'POST' && (req.headers['transfer-encoding'] || Number(req.headers['content-length'] ?? 0) > 0)) {
    res.status(400).json({error: 'Proxy GET and HEAD cannot have a body'});
    return;
  }
  next();
});
app.use(express.json({limit: MAX_REQUEST_BODY_BYTES}));
app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (typeof error === 'object' && error !== null && 'status' in error) {
    if (error.status === 413) {
      res.status(413).json({error: 'Request body too large'});
      return;
    }
    if (error.status === 400 && error instanceof SyntaxError && 'body' in error) {
      res.status(400).json({error: 'Invalid JSON request body'});
      return;
    }
  }
  next(error);
});

const officialRegistry = new OfficialRegistry({commit: registryCommit});
app.use('/api/mock-x402', (_req, res, next) => {
  if (registrySource === 'official') {res.status(409).json({error:'The demo payment simulator is disabled for the official directory'});return;}
  next();
});

app.get('/api/health', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    status: 'online',
    service: 'kite-x402-explorer-proxy',
    version: '0.2.0',
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/ready', (_req, res) => {
  if (registrySource === 'official') void officialRegistry.get();
  const ready = registrySource === 'demo' || officialRegistry.isReady();
  res.setHeader('Cache-Control', 'no-store');
  res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'not_ready',
    registrySource,
  });
});

// List all registered services
app.get('/api/services', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (registrySource === 'official') {
    const snapshot = await officialRegistry.get();
    res.status(snapshot.registry.commit ? 200 : 503).json({count:snapshot.services.length,...snapshot});
    return;
  }
  res.json({
    count: INITIAL_SERVICES.length,
    services: INITIAL_SERVICES,
    registry: {source: 'demo', commit: null, fetchedAt: null, stale: false},
  });
});

// Validate manifest endpoint
app.post('/api/validate-manifest', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const body = req.body;
  const rawYaml =
    typeof body === 'object' && body !== null && !Array.isArray(body) &&
    Object.prototype.hasOwnProperty.call(body, 'yaml')
      ? (body as Record<string, unknown>).yaml
      : undefined;
  if (!rawYaml || typeof rawYaml !== 'string') {
    res.status(400).json({ valid: false, error: 'Missing "yaml" field in request body' });
    return;
  }
  const result = parseAndValidateManifest(rawYaml);
  res.json(result);
});

// Dedicated health probe endpoint for service monitoring
app.get('/api/probe/:serviceName', async (req: Request, res: Response) => {
  const serviceName = Array.isArray(req.params.serviceName)
    ? req.params.serviceName[0] ?? '' : req.params.serviceName;
  res.setHeader('Cache-Control', 'no-store');
  const {status, result} = await probeRegisteredService(serviceName, config, () => officialRegistry.get());
  res.status(status).json(result);
});

// Local mock x402 simulator endpoint for end-to-end sandbox testing
app.all(['/api/mock-x402/:serviceName', '/api/mock-x402/:serviceName/*'], (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const { serviceName } = req.params;
  const srv = INITIAL_SERVICES.find((s) => s.name === serviceName);
  if (!srv) {
    res.status(404).json({error: 'Unknown demo service'});
    return;
  }
  const isTestnet = srv.network === 'eip155:2368';

  // Health checks (/healthz) on x402 services are free and not monetized.
  // Only the exact /healthz path is free; unlisted or listed paths ending in /healthz must not bypass pricing or 404.
  const pathParam = req.params[0] || '';
  if (pathParam === 'healthz') {
    res.json({
      status: 'ok',
      service: srv.name,
      network: srv.network,
      asset: isTestnet
        ? '0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A'
        : '0x7aB6f3ed87C42eF0aDb67Ed95090f8bF5240149e',
      facilitator: 'https://facilitator.pieverse.io/v2',
      timestamp: new Date().toISOString(),
    });
    return;
  }

  // Only listed endpoints are priced; the challenge asks for that endpoint's price_usd.
  const endpoint = findDemoEndpoint(srv, req.method, pathParam);
  if (!endpoint) {
    res.status(404).json({error: `No ${req.method} /${pathParam} endpoint is listed for ${srv.name}`});
    return;
  }

  const paymentSignature = req.headers['payment-signature'];
  if (
    Array.isArray(paymentSignature) ||
    (typeof paymentSignature === 'string' && Buffer.byteLength(paymentSignature, 'utf8') > MAX_PAYMENT_SIGNATURE_BYTES)
  ) {
    res.status(400).json({ error: 'Invalid payment signature header' });
    return;
  }

  // If no non-empty payment signature is supplied, answer with HTTP 402 + PAYMENT-REQUIRED header
  if (typeof paymentSignature !== 'string' || paymentSignature.trim().length === 0) {
    const challenge = buildDemoChallenge(srv, endpoint);

    const base64Challenge = Buffer.from(JSON.stringify(challenge)).toString('base64');
    res.setHeader('PAYMENT-REQUIRED', base64Challenge);
    res.setHeader('payment-required', base64Challenge);
    res.status(402).json({
      error: 'Payment Required',
      message: `Simulated authorization required for ${srv.display_name}. No on-chain settlement occurs.`,
    });
    return;
  }

  // Local simulator: accept the demo signature without claiming a chain settlement.
  res.status(200).json({
    success: true,
    data: {
      message: `Request fulfilled successfully for ${srv.display_name}!`,
      service: srv.name,
      network: srv.network,
      timestamp: new Date().toISOString(),
      upstream: srv.upstream.name,
    },
    settlement: buildMockSettlement(),
  });
});

// Full CORS Proxy Relay endpoint for real external targets
app.all('/api/proxy', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const rawUrl = req.query.url;
  if (rawUrl === undefined) {
    res.status(400).json({ error: 'Missing ?url query parameter' });
    return;
  }
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    res.status(400).json({ error: 'Invalid ?url query parameter' });
    return;
  }
  const targetUrl = rawUrl.trim();

  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };

    const sig = req.headers['payment-signature'];
    if (sig) {
      if (Array.isArray(sig) || Buffer.byteLength(sig, 'utf8') > MAX_PAYMENT_SIGNATURE_BYTES) {
        res.status(400).json({error: 'Invalid payment signature header'});
        return;
      }
      headers['PAYMENT-SIGNATURE'] = sig;
    }

    const hasBody = !['GET', 'HEAD'].includes(req.method);
    const upstream = await requestPublic(targetUrl, {allowedOrigins, method:req.method,
      headers:{...headers, ...(hasBody ? {'Content-Type':'application/json'} : {})},
      ...(hasBody ? {body:JSON.stringify(req.body)} : {})});
    for (const [name,value] of Object.entries(upstream.headers)) res.setHeader(name,value);
    res.status(upstream.status).send(upstream.body);
  } catch (err) {
    res.status(502).json({ error: 'Failed to proxy request', details: err instanceof Error ? err.message : 'Outbound request failed' });
  }
});

// Production static file serving
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distPath = path.resolve(__dirname, '../dist');

if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (req: Request, res: Response, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

export const server = app.listen(port, () => {
  console.log(`[Kite x402 Proxy & Simulator] Listening on http://localhost:${port}`);
});
