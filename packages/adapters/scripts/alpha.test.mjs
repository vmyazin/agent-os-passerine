import { it } from 'vitest';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync, copyFileSync, chmodSync } from 'node:fs';
import process from 'node:process';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { NeonDomainRepository } from '../src/persistence/neon-repository.ts';
import * as schema from '../src/persistence/schema.ts';
import { alphaBrowser } from './alpha-browser.mjs';

const root = process.env.PASSERINE_TRIAL_DIR;
const secret = () => randomBytes(32).toString('hex');
const keys = () => JSON.stringify([{ keyId: 'local-key', secret: secret() }]);
it.skipIf(!root)(
  'delivers and independently verifies alpha journeys from browser briefs',
  async () => {
    const client = postgres({
      host: root,
      user: 'trial',
      database: 'postgres',
    });
    try {
      for (const file of readdirSync('../../drizzle')
        .filter((n) => n.endsWith('.sql'))
        .sort()) {
        for (const statement of readFileSync(
          join('../../drizzle', file),
          'utf8',
        ).split('--> statement-breakpoint'))
          if (statement.trim()) await client.unsafe(statement);
      }
      const repo = new NeonDomainRepository(drizzle(client, { schema }));
      const fake = join(root, 'fixture.mjs');
      copyFileSync('scripts/trial-cli.mjs', fake);
      copyFileSync(
        'scripts/trial-alpha-fixture.mjs',
        join(root, 'trial-alpha-fixture.mjs'),
      );
      chmodSync(fake, 0o700);
      const claude = join(root, 'claude.mjs');
      copyFileSync('scripts/trial-claude.mjs', claude);
      chmodSync(claude, 0o700);
      const env = {
        AGENTOS_CLAUDE_BIN: claude,
        AGENTOS_CLAUDE_USAGE_CREDITS_DISABLED: 'true',
        AGENTOS_LOCAL_STATE_DIR: root,
        AGENTOS_LOCAL_WORKSPACES_ROOT: root,
        AGENTOS_CODEX_BIN: fake,
        AGENTOS_RUNTIME_OWNERSHIP_SECRET: secret(),
        AGENTOS_RUNTIME_HANDLE_KEY: randomBytes(32).toString('base64url'),
        AGENTOS_TRUSTED_TEST_COMMANDS_JSON: JSON.stringify({
          'node --test': { executable: 'node', arguments: ['--test'] },
        }),
        AGENTOS_VERIFICATION_REGISTRY_HOSTS_JSON: '["registry.npmjs.org"]',
        ARTIFACT_CAPABILITY_KEYS_JSON: keys(),
        GITHUB_PUBLICATION_KEYS_JSON: keys(),
        AGENTOS_TEST_REPORT_KEYS_JSON: keys(),
      };
      await alphaBrowser({ root, env, repo });
    } finally {
      await client.end();
    }
  },
  240000,
);
