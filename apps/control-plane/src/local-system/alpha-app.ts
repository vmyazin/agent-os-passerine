import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { ServiceError } from '../application/control-plane-service';

type App = { url: string; expiresAt: number };
type Listener = {
  server: Server;
  app: App | null;
  ready: Promise<App>;
  timer?: NodeJS.Timeout;
};

// Next reloads the route in development. Retain the handles so Stop app
// can still reach a listener started before a module reload.
const runtime = globalThis as typeof globalThis & {
  passerineAlphaApps?: Map<string, Listener>;
};
const listeners = (runtime.passerineAlphaApps ??= new Map<string, Listener>());
const lifetime = 30 * 60 * 1000;
const host = '127.0.0.1';
const policy = [
  'sandbox allow-scripts',
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data:',
  'font-src data:',
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

export function getAlphaApp(key: string) {
  return listeners.get(key)?.app ?? null;
}

export function startAlphaApp(key: string, html: string): Promise<App> {
  const existing = listeners.get(key);
  if (existing) return existing.ready;
  if (listeners.size >= 6)
    throw new ServiceError(
      'app_limit',
      'Stop another app before starting a new one.',
      429,
    );
  const path = '/' + randomBytes(24).toString('hex');
  // Only a self-contained Git blob is served. Never pass request paths to
  // the filesystem, proxy requests or execute the repository on the host.
  const server = createServer((req, res) => {
    const address = server.address();
    res.setHeader('Cache-Control', 'no-store');
    if (
      !address ||
      typeof address === 'string' ||
      req.headers.host !== host + ':' + address.port ||
      req.url !== path ||
      !['GET', 'HEAD'].includes(req.method ?? '')
    ) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': policy,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
    res.end(req.method === 'HEAD' ? undefined : html);
  });
  const ready = new Promise<App>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, () => {
      const address = server.address();
      if (!address || typeof address === 'string')
        return reject(new Error('Missing app port'));
      const app = {
        url: 'http://' + host + ':' + address.port + path,
        expiresAt: Date.now() + lifetime,
      };
      listener.app = app;
      listener.timer = setTimeout(() => {
        void stopAlphaApp(key);
      }, lifetime).unref();
      server.unref();
      resolve(app);
    });
  }).catch(() => {
    listeners.delete(key);
    server.close();
    throw new ServiceError(
      'app_unavailable',
      'Could not open a local port. Try again.',
      503,
    );
  });
  const listener: Listener = { server, ready, app: null };
  listeners.set(key, listener);
  return ready;
}

export async function stopAlphaApp(key: string) {
  const listener = listeners.get(key);
  if (!listener) return;
  await listener.ready;
  if (listeners.get(key) !== listener) return;
  listeners.delete(key);
  clearTimeout(listener.timer);
  await new Promise<void>((resolve) => {
    listener.server.close(() => resolve());
    listener.server.closeAllConnections();
  });
}
