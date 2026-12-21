/* global AbortSignal */
import process from 'node:process';
import { Buffer } from 'node:buffer';
import console from 'node:console';
// Explicit opt-in. This sends a synthetic task only, using the CLI account.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { DEFAULT_PUBLICATION_POLICY } from '@agentos/core';
import { runCodexWorker } from '../dist/codex/worker.js';

if (process.env.AGENTOS_LIVE_TESTS !== '1') {
  console.log('Set AGENTOS_LIVE_TESTS=1 to run one Codex subscription task.');
  process.exit(0);
}
const cwd = await mkdtemp(join(tmpdir(), 'passerine-synthetic-'));
const stored = new Map();
try {
  await mkdir(join(cwd, 'repo'));
  await mkdir(join(cwd, 'inputs'));
  await writeFile(join(cwd, 'repo/greeting.txt'), 'old\n');
  await writeFile(
    join(cwd, 'inputs/source-bundle.json'),
    JSON.stringify({
      version: 'source-bundle-v1',
      files: [{ path: 'greeting.txt', mode: '100644', content: 'old\n' }],
    }),
  );
  const result = await runCodexWorker({
    policy: DEFAULT_PUBLICATION_POLICY,
    testCommands: new Set(['test "$(cat greeting.txt)" = hello']),
    bin: process.env.AGENTOS_CODEX_BIN || '',
    cwd,
    signal: AbortSignal.timeout(90000),
    request: {
      runId: 'synthetic',
      stepId: 'implementation',
      agentId: 'worker',
      environmentId: 'local',
      timeoutMs: 90000,
      input: { version: 'implementation-request-v1' },
    },
    instructions: `Change repo/greeting.txt to exactly hello followed by a newline. In repo run the shell check: test "$(cat greeting.txt)" = hello . Report that command without the trailing period in tests with version test-evidence-v1, passed true and exitCode 0 if successful. Return only greeting.txt in files.`,
    executor: {
      async execute(name, input) {
        assert.equal(name, 'artifact_put');
        const bytes = Buffer.from(input.contentBase64, 'base64');
        stored.set(input.artifactId, JSON.parse(bytes.toString()));
        const metadata = {
          projectId: 'synthetic',
          runId: 'synthetic',
          stepId: 'implementation',
          artifactId: input.artifactId,
          version: 1,
          digest: createHash('sha256').update(bytes).digest('hex'),
          key: input.artifactId,
          mediaType: 'application/json',
          sizeBytes: bytes.length,
          retentionClass: 'working',
          createdAt: '2026-12-21T00:00:00Z',
          expiresAt: '2026-12-22T00:00:00Z',
        };
        return {
          content: JSON.stringify({ structuredContent: { metadata } }),
          isError: false,
        };
      },
    },
  });
  assert.deepEqual(stored.get('changes').changes, [
    {
      path: 'greeting.txt',
      operation: 'modify',
      mode: '100644',
      content: 'hello\n',
    },
  ]);
  assert.equal(stored.get('tests').exitCode, 0);
  console.log(
    'Verified the proposed greeting change and both artifact bodies.',
    result.usage,
  );
} finally {
  await rm(cwd, { recursive: true, force: true });
}
