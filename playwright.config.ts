import { defineConfig } from '@playwright/test';

const e2eBaseUrl = 'http://127.0.0.1:3107';

export default defineConfig({
  // The suites share a memory store. Run setup last so it cannot alter the
  // initial project count asserted by the empty workspace tests.
  workers: 1,
  use: { baseURL: e2eBaseUrl },
  testDir: './tests/e2e',
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  webServer: {
    env: {
      // The seed stores immutable test bodies here. Each memory server starts with a fresh manifest.
      AGENTOS_LOCAL_STATE_DIR:
        process.cwd() + '/.turbo/e2e-state-' + process.pid,
      AGENTOS_LOCAL_WORKSPACES_ROOT: process.cwd() + '/.turbo/e2e-workspaces',
      AGENTOS_TRUSTED_TEST_COMMANDS_JSON: JSON.stringify({
        'node --test': { executable: 'node', arguments: ['--test'] },
      }),
      ANTHROPIC_API_KEY: 'test-placeholder',
      KIMI_API_KEY: 'test-placeholder',
      AGENTOS_CODEX_BIN: '',
      AGENTOS_CLAUDE_BIN: '',
      DATABASE_URL: '',
    },
    command:
      'mkdir -p .turbo/e2e-workspaces && AGENTOS_E2E_SEED=enabled AGENTOS_REPOSITORY=memory AGENTOS_PUBLIC_URL=http://127.0.0.1:3107 GITHUB_CLIENT_ID=e2e GITHUB_CLIENT_SECRET=e2e GITHUB_ALLOWED_LOGIN=test-operator AGENTOS_SESSION_SECRET=0123456789abcdef0123456789abcdef pnpm --filter @agentos/control-plane dev --hostname 127.0.0.1 --port 3107',
    reuseExistingServer: false,
    url: e2eBaseUrl,
  },
});
