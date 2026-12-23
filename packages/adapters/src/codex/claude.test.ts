import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { claudeStatus, claudeSubscriptionBin, invokeClaude } from './claude.js';

let cwd: string, bin: string;
beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'claude-client-test-'));
  bin = join(cwd, 'cli');
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(cwd, { recursive: true, force: true });
});

const login = {
  loggedIn: true,
  authMethod: 'claude.ai',
  apiProvider: 'firstParty',
  subscriptionType: 'pro',
};

async function install(
  account: object,
  output = 'invalid output secret-value',
) {
  await writeFile(
    bin,
    `#!/usr/bin/env node
  const args=process.argv;
  if(JSON.stringify(process.env).includes('secret-value')||!args.includes('--safe-mode')||args[args.indexOf('--setting-sources')+1]!=='')process.exit(1);
  if(JSON.stringify(args.slice(2))===JSON.stringify(['--safe-mode','--setting-sources','','auth','status'])){
    console.log(JSON.stringify(${JSON.stringify(account)}));
    process.exit(0);
  }
  console.log(${JSON.stringify(output)});
  `,
    { mode: 0o700 },
  );
}
it('requires explicit confirmation that account credits are disabled and an absolute CLI path', async () => {
  expect(claudeSubscriptionBin({ AGENTOS_CLAUDE_BIN: bin })).toBeUndefined();
  expect(
    claudeSubscriptionBin({
      AGENTOS_CLAUDE_BIN: bin,
      AGENTOS_CLAUDE_USAGE_CREDITS_DISABLED: 'true',
    }),
  ).toBe(bin);
  expect(await claudeStatus('claude')).toBe('missing');
  expect(await claudeStatus(bin)).toBe('missing');
});
it.each([
  { loggedIn: false },
  { apiProvider: 'bedrock' },
  { authMethod: 'api_key' },
  { authMethod: 'oauth_token' },
  { apiKeySource: 'ANTHROPIC_API_KEY' },
  { subscriptionType: 'enterprise' },
  { subscriptionType: null },
])('rejects unsupported sign-in %#', async (override) => {
  await install({ ...login, ...override });
  expect(await claudeStatus(bin)).toBe('login_required');
});
it('drops parent credentials and rejects malformed output without leaking diagnostics', async () => {
  for (const key of [
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_AUTH_TOKEN',
    'CLAUDE_CODE_OAUTH_TOKEN',
    'DATABASE_URL',
    'GITHUB_TOKEN',
    'CODEX_HOME',
  ])
    vi.stubEnv(key, 'secret-value');
  await install(login);
  expect(await claudeStatus(bin)).toBe('ready');
  await expect(
    invokeClaude(bin, {
      prompt: 'task',
      signal: new AbortController().signal,
      timeoutMs: 3000,
    }),
  ).rejects.toThrow(
    /^Claude Code returned an invalid role response. Check CLI compatibility\.$/,
  );
});

it('maps structured quota failures without echoing the provider message', async () => {
  await install(
    login,
    JSON.stringify({ is_error: true, result: 'usage_limit secret-value' }),
  );
  await expect(
    invokeClaude(bin, {
      prompt: 'task',
      signal: new AbortController().signal,
      timeoutMs: 3000,
    }),
  ).rejects.toThrow(
    /^Claude Code subscription limit reached. Check usage before retrying.$/,
  );
});
