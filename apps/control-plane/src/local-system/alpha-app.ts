import type { PreviewAsset } from './feature-preview';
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
].join('; ');

export function getAlphaApp(key: string) {
  return listeners.get(key)?.app ?? null;
}

export function startAlphaApp(
  key: string,
  html: string | ReadonlyMap<string, PreviewAsset>,
  parent?: string,
): Promise<App> {
  // Only the configured control plane may embed the app. Host and Origin
  // headers never participate in the decision. Preserve an opaque origin.
  const ancestor =
    parent &&
    /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?$/.test(parent)
      ? parent
      : "'none'";
  const existing = listeners.get(key);
  if (existing) return existing.ready;
  if (listeners.size >= 6)
    throw new ServiceError(
      'app_limit',
      'Stop another app before starting a new one.',
      429,
    );
  const path = '/' + randomBytes(24).toString('hex') + '/';
  // A feature can include module imports. Each listener serves only the
  // immutable files in its own token namespace, even to opaque origins.
  const files = typeof html === 'string' ? null : html;
  const server = createServer((req, res) => {
    const address = server.address();
    res.setHeader('Cache-Control', 'no-store');
    if (
      !address ||
      typeof address === 'string' ||
      req.headers.host !== host + ':' + address.port ||
      !req.url?.startsWith(path) ||
      !['GET', 'HEAD'].includes(req.method ?? '')
    ) {
      res.writeHead(404).end();
      return;
    }
    const name = req.url.slice(path.length).split('?')[0] || 'index.html';
    const file = files?.get(name);
    if (files ? !file : req.url !== path) {
      res.writeHead(404).end();
      return;
    }
    const prefix = 'http://' + host + ':' + address.port + path;
    const csp = files
      ? [
          'sandbox allow-scripts',
          "default-src 'none'",
          "script-src 'unsafe-inline' " + prefix,
          "style-src 'unsafe-inline' " + prefix,
          'img-src data: ' + prefix,
          'font-src data: ' + prefix,
          'connect-src ' + prefix,
          "base-uri 'none'",
          "form-action 'none'",
        ].join('; ')
      : policy;
    if (file && name !== 'index.html')
      res.setHeader('Access-Control-Allow-Origin', '*');
    res.writeHead(200, {
      'Content-Type': file?.type ?? 'text/html; charset=utf-8',
      'Content-Security-Policy': csp + '; frame-ancestors ' + ancestor,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
    res.end(
      req.method === 'HEAD'
        ? undefined
        : typeof html === 'string'
          ? html
          : file?.content,
    );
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
