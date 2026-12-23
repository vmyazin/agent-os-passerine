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

it('only permits the exact local control plane to embed an opaque app', async () => {
  for (const [key, parent, expected] of [
    [first, 'http://127.0.0.1:3406', 'http://127.0.0.1:3406'],
    [second, 'https://localhost.example.org', "'none'"],
  ] as const) {
    const { url } = await startAlphaApp(key, html, parent);
    const csp = (await fetch(url)).headers.get('content-security-policy');
    expect(csp).toContain('frame-ancestors ' + expected);
    expect(csp).toContain('sandbox allow-scripts;');
    expect(csp).not.toContain('allow-same-origin');
  }
});

it('loads a feature module and its manifest only under the opaque preview URL', async () => {
  const { url } = await startAlphaApp(
    first,
    new Map([
      [
        'index.html',
        {
          type: 'text/html',
          content: Buffer.from(
            '<script type="module" src="src/heading.mjs"></script>',
          ),
        },
      ],
      [
        'src/heading.mjs',
        { type: 'text/javascript', content: Buffer.from('export default 2;') },
      ],
      [
        'package.json',
        {
          type: 'application/json',
          content: Buffer.from('{"name":"counter-demo"}'),
        },
      ],
    ]),
    'http://127.0.0.1:3406',
  );
  const page = await fetch(url);
  expect(page.headers.get('content-security-policy')).toContain(
    'connect-src ' + url,
  );
  expect(page.headers.get('content-security-policy')).not.toContain(
    'allow-same-origin',
  );
  const moduleResponse = await fetch(url + 'src/heading.mjs?v=1');
  expect(moduleResponse.headers.get('content-type')).toContain(
    'text/javascript',
  );
  expect(moduleResponse.headers.get('access-control-allow-origin')).toBe('*');
  expect(await (await fetch(url + 'package.json')).json()).toEqual({
    name: 'counter-demo',
  });
  for (const path of [
    '../package.json',
    '%2e%2e/src/heading.mjs',
    'src/unknown.mjs',
    '.env',
    'test/heading.mjs',
  ])
    expect((await fetch(url + path)).status).toBe(404);
});
