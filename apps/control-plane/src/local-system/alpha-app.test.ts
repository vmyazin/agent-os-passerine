import { afterEach, expect, it, vi } from 'vitest';
import { request } from 'node:http';
import { startAlphaApp, stopAlphaApp, getAlphaApp } from './alpha-app';

const first = 'run-a',
  second = 'run-b';
const html = '<button>Rent Sony</button>';
afterEach(async () => {
  await Promise.all([stopAlphaApp(first), stopAlphaApp(second)]);
});

it('serves only the pinned document and isolates it from the control plane', async () => {
  const { url } = await startAlphaApp(first, html);
  const address = new URL(url);
  expect(address.hostname).toBe('127.0.0.1');
  expect(address.port).toBeTruthy();
  expect(address.pathname.length).toBeGreaterThan(25);
  const response = await fetch(url);
  expect(await response.text()).toBe(html);
  expect(response.headers.get('content-security-policy')).toContain(
    'sandbox allow-scripts;',
  );
  expect(response.headers.get('content-security-policy')).toContain(
    "default-src 'none'",
  );
  expect(response.headers.get('cache-control')).toBe('no-store');
  for (const path of ['/', '/.git/config', '/index.html', '/api/alpha'])
    expect((await fetch(new URL(path, url))).status).toBe(404);
  expect((await fetch(url, { method: 'POST' })).ok).toBe(false);
  const status = await new Promise<number | undefined>((resolve, reject) => {
    request(url, { headers: { Host: 'another.invalid' } }, (r) => {
      r.resume();
      resolve(r.statusCode);
    })
      .on('error', reject)
      .end();
  });
  expect(status).toBe(404);
});
it('deduplicates concurrent starts, keeps apps separate and closes only the selected listener', async () => {
  const [a, b, c] = await Promise.all([
    startAlphaApp(first, html),
    startAlphaApp(first, html),
    startAlphaApp(second, 'Other app'),
  ]);
  expect(a).toEqual(b);
  expect(getAlphaApp(first)).toEqual(a);
  expect(new URL(a.url).port).not.toBe(new URL(c.url).port);
  await stopAlphaApp(first);
  expect(getAlphaApp(first)).toBeNull();
  await expect(fetch(a.url)).rejects.toThrow();
  expect(await (await fetch(c.url)).text()).toBe('Other app');
});

it('retires a listener after thirty minutes and issues a new address on restart', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  try {
    const app = await startAlphaApp(first, html);
    await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
    expect(getAlphaApp(first)).toBeNull();
    expect((await startAlphaApp(first, html)).url).not.toEqual(app.url);
  } finally {
    vi.useRealTimers();
  }
});
