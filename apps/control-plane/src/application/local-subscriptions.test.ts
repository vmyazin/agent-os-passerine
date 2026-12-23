import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claudeSubscriptionBin } from '@agentos/adapters';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POST } from '../../app/api/settings/claude-credits/route';
import { authConfigFromEnv, issueSession, SESSION_COOKIE } from '../auth/auth';
import {
  claudeConnectionStatus,
  confirmLocalClaudeCredits,
  subscriptionEnvironment,
} from './local-subscriptions';

const local = {
  NODE_ENV: 'development',
  AGENTOS_PUBLIC_URL: 'http://localhost:3394',
  AGENTOS_LOCAL_SUBSCRIPTIONS: '1',
};
let home: string;
beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'subscription-')));
  await mkdir(join(home, '.local/bin'), { recursive: true });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(home, { recursive: true, force: true });
});

it.each([
  { NODE_ENV: 'production' },
  { AGENTOS_LOCAL_SUBSCRIPTIONS: '0' },
  { AGENTOS_PUBLIC_URL: 'https://localhost.example.org' },
  { AGENTOS_PUBLIC_URL: 'http://0.0.0.0:3000' },
])('keeps discovery and local confirmation off for %o', async (override) => {
  const env = { ...local, HOME: home, ...override };
  expect(subscriptionEnvironment(env)).toBe(env);
  expect(await confirmLocalClaudeCredits(env)).toBe(false);
});

it('detects a new installation on recheck, ignores PATH and respects worker overrides', async () => {
  const env = { ...local, HOME: home, PATH: home };
  await writeFile(join(home, 'codex'), '', { mode: 0o700 });
  const settings = subscriptionEnvironment(env);
  expect(settings.AGENTOS_CODEX_BIN).not.toBe(join(home, 'codex'));
  const executable = join(home, '.local/bin/codex');
  await writeFile(executable, '', { mode: 0o700 });
  expect(settings.AGENTOS_CODEX_BIN).toBe(executable);
  expect(
    subscriptionEnvironment({ ...env, AGENTOS_CODEX_BIN: '/explicit/codex' })
      .AGENTOS_CODEX_BIN,
  ).toBe('/explicit/codex');
});

it('requires a same-origin session, explicit confirmation and a supported Claude login before enabling the worker', async () => {
  const bin = join(home, '.local/bin/claude');
  for (const [key, value] of Object.entries({
    ...local,
    HOME: home,
    AGENTOS_CLAUDE_BIN: bin,
    AGENTOS_CLAUDE_USAGE_CREDITS_DISABLED: '',
  }))
    vi.stubEnv(key, value);
  const config = authConfigFromEnv(process.env);
  const cookie =
    SESSION_COOKIE +
    '=' +
    issueSession(config, config.allowedLogin, new Date());
  const submit = async (
    body: object,
    session = cookie,
    origin = config.publicUrl,
  ) =>
    POST(
      new Request(config.publicUrl + '/api/settings/claude-credits', {
        method: 'POST',
        headers: { cookie: session, origin },
        body: JSON.stringify(body),
      }),
    );
  const worker = subscriptionEnvironment(process.env);
  const consent = { paidCreditsDisabled: true };
  expect((await submit(consent, '')).status).toBe(401);
  expect((await submit(consent, cookie, 'https://other.example')).status).toBe(
    403,
  );
  expect((await submit({ paidCreditsDisabled: false })).status).toBe(422);
  expect((await submit({ ...consent, bin: '/tmp/other' })).status).toBe(422);
  await writeFile(bin, '#!/bin/sh\necho \'{"loggedIn":false}\'\n', {
    mode: 0o700,
  });
  expect(await claudeConnectionStatus(worker)).toBe('login_required');
  expect((await submit(consent)).status).toBe(409);
  expect(claudeSubscriptionBin(worker)).toBeUndefined();
  await writeFile(
    bin,
    '#!/bin/sh\necho \'{"loggedIn":true,"authMethod":"claude.ai","apiProvider":"firstParty","subscriptionType":"pro"}\'\n',
  );
  expect(await claudeConnectionStatus(worker)).toBe('credit_check_required');
  expect((await submit(consent)).status).toBe(200);
  expect(await claudeConnectionStatus(worker)).toBe('ready');
  expect(claudeSubscriptionBin(worker)).toBe(bin);
  expect(claudeSubscriptionBin(subscriptionEnvironment(process.env))).toBe(bin);
  expect(
    claudeSubscriptionBin(
      subscriptionEnvironment({
        ...process.env,
        AGENTOS_CLAUDE_BIN: bin + '-other',
      }),
    ),
  ).toBeUndefined();
  expect(process.env.AGENTOS_CLAUDE_USAGE_CREDITS_DISABLED).toBe('');
});
