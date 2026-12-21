import { mkdtemp, writeFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_PUBLICATION_POLICY } from '@agentos/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createKimiLocalAccessStore } from '../kimi/access.js';
import { createKimiRuntimeProvider } from '../kimi/provider.js';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'codex-worker-test-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const evidence = {
  version: 'test-evidence-v1',
  passed: true,
  command: 'node --test',
  exitCode: 0,
};
const edit = "fs.writeFileSync('repo/a.txt','updated')";
async function fixture(
  result: unknown,
  script = '',
  version = 'implementation-request-v1',
) {
  const bin = join(root, 'fake-cli');
  await writeFile(
    bin,
    `#!/usr/bin/env node
 if(process.argv[2]==='login'){console.error('Logged in using ChatGPT');process.exit(0)}
 const fs=require('node:fs');
 if(!process.argv.includes('--output-schema')||fs.readFileSync(0,'utf8').includes('bearer-secret'))process.exit(1);
 if(fs.readFileSync('repo/a.txt','utf8')!=='old')process.exit(2);
 if(process.argv.some(a=>a.includes('"repo"="write"'))!==${version === 'implementation-request-v1'})process.exit(3);
 ${script}
 fs.writeFileSync(process.argv[process.argv.indexOf('--output-last-message')+1],JSON.stringify({result:${JSON.stringify(result)}}));
 console.log('{"type":"turn.completed","usage":{"input_tokens":10,"output_tokens":3}}');`,
    { mode: 0o700 },
  );
  const access = createKimiLocalAccessStore();
  const stored = new Map<string, unknown>();
  const send = vi.fn(async () => {
    throw new Error('unexpected fallback');
  });
  const provider = createKimiRuntimeProvider({
    codex: {
      bin,
      policy: {
        ...DEFAULT_PUBLICATION_POLICY,
        protectedPaths: [
          ...DEFAULT_PUBLICATION_POLICY.protectedPaths,
          'custom.txt',
        ],
      },
      testCommands: new Set(['node --test']),
    },
    sandboxRoot: join(root, 'sessions'),
    ownershipSecret: 'x'.repeat(32),
    transport: { send },
    resolveFile: access.resolveFile,
    artifactMcp: {
      url: 'http://localhost/mcp',
      resolveCredential: access.resolveCredential,
      fetchImpl: async (_url, init) => {
        expect(new Headers(init?.headers).get('authorization')).toBe(
          'Bearer bearer-secret',
        );
        const { artifactId, contentBase64 } = JSON.parse(String(init?.body))
          .params.arguments;
        const bytes = Buffer.from(contentBase64, 'base64');
        stored.set(artifactId, JSON.parse(bytes.toString()));
        const metadata = {
          artifactId,
          projectId: 'project',
          runId: 'run',
          stepId: 'step',
          version: 1,
          digest: 'a'.repeat(64),
          key: artifactId,
          mediaType: 'application/json',
          sizeBytes: bytes.length,
          retentionClass: 'working',
          createdAt: '2026-12-21T00:00:00Z',
          expiresAt: '2026-12-22T00:00:00Z',
        };
        return Response.json({ result: { structuredContent: { metadata } } });
      },
    },
  });
  await provider.syncAgent({
    id: 'worker',
    model: 'codex-default',
    modelProvider: 'codex',
    tools: [],
    mcps: [],
  });
  await provider.syncEnvironment({
    id: 'local',
    runtime: 'self_hosted',
    variables: {},
  });
  const handle = await provider.start({
    agentId: 'worker',
    environmentId: 'local',
    runId: 'run',
    stepId: 'step',
    input: { version },
    ...access.stage({
      files: [
        {
          mountPath: '/workspace/inputs/source-bundle.json',
          bytes: Buffer.from(
            JSON.stringify({
              version: 'source-bundle-v1',
              files: [{ path: 'a.txt', content: 'old', mode: '100644' }],
            }),
          ),
        },
      ],
      credentials: [{ token: 'bearer-secret' }],
    }),
  });
  return {
    stored,
    async collect() {
      try {
        const output = await provider.collectOutput(handle);
        expect(await provider.usage(handle)).toMatchObject({
          inputTokens: 10,
          outputTokens: 3,
        });
        return output.data;
      } finally {
        await provider.cleanup(handle);
        expect(send).not.toHaveBeenCalled();
        await expect(
          stat(join(root, 'sessions', handle.id)),
        ).rejects.toMatchObject({ code: 'ENOENT' });
      }
    },
  };
}

it('collects actual edits to the pinned source through the process runtime and scoped artifact writer', async () => {
  const task = await fixture({ files: ['a.txt'], tests: evidence }, edit);
  expect(await task.collect()).toMatchObject({
    version: 'implementation-output-v1',
    changeSet: { artifactId: 'changes' },
    testEvidence: { artifactId: 'tests' },
  });
  expect(task.stored.get('changes')).toMatchObject({
    changes: [{ operation: 'modify', path: 'a.txt', content: 'updated' }],
  });
  expect(task.stored.get('tests')).toEqual(evidence);
});
it.each([
  ['plan', { plan: { version: 'implementation-plan-v1', steps: ['edit'] } }],
  [
    'review',
    {
      review: {
        version: 'review-result-v1',
        decision: 'approved',
        findings: [],
      },
    },
  ],
  [
    'specification',
    {
      specification: {
        version: 'feature-spec-v1',
        title: 'test',
        requirements: ['task'],
      },
      dod: {
        version: 'definition-of-done-v2',
        criteria: [
          { id: 'one', description: 'works', verifier: 'test-report' },
        ],
        acceptanceTests: [
          {
            path: 'test/acceptance/one.test.mjs',
            mode: '100644',
            content: 'import "node:test";',
          },
        ],
      },
    },
  ],
] as const)('keeps %s read only', async (role, result) => {
  const task = await fixture(result, '', role + '-request-v1');
  expect(await task.collect()).toMatchObject({ version: role + '-output-v1' });
  expect(Object.fromEntries(task.stored)).toEqual(result);
});
it.each([
  ['a.txt', '', 'unchanged'],
  ['custom.txt', "fs.writeFileSync('repo/custom.txt','data')", 'policy denied'],
  ['../elsewhere', '', 'path'],
  ['test/acceptance/one.test.mjs', '', 'protected'],
  ['.codex/config.toml', '', 'protected'],
  ['link', "fs.symlinkSync('a.txt','repo/link')", 'Unsafe'],
  ['a.txt', 'console.error("429 quota");process.exit(1)', 'subscription limit'],
  ['a.txt', 'process.exit(1)', 'CLI failed'],
])('rejects %s (%s) without any fallback', async (path, script, message) => {
  const task = await fixture({ files: [path], tests: evidence }, script);
  await expect(task.collect()).rejects.toThrow(message);
  expect(task.stored.size).toBe(0);
});
it('refuses failed evidence before any upload', async () => {
  const task = await fixture(
    { files: ['a.txt'], tests: { ...evidence, passed: false } },
    edit,
  );
  await expect(task.collect()).rejects.toThrow('invalid role result');
  expect(task.stored.size).toBe(0);
});

it('rejects evidence for a command outside the project allowlist', async () => {
  const task = await fixture(
    { files: ['a.txt'], tests: { ...evidence, command: 'other' } },
    edit,
  );
  await expect(task.collect()).rejects.toThrow('outside the approved list');
  expect(task.stored.size).toBe(0);
});
