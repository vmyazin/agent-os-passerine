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
  claude = false,
) {
  const bin = join(root, 'fake-cli');
  await writeFile(
    bin,
    claude
      ? `#!/usr/bin/env node
 const fs=require('node:fs'), args=process.argv;
 if (JSON.stringify(args.slice(2))===JSON.stringify(['--safe-mode','--setting-sources','','auth','status'])) {
    console.log(JSON.stringify({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',subscriptionType:'max'}));
    process.exit(0);
 }
 if(fs.existsSync('repo')||fs.existsSync('inputs')||!args.includes('--tools')||args[args.indexOf('--tools')+1]!==''||
    !args.includes('--restricted')||!args.includes('--strict-mcp-config')||!args.includes('mcp__*')||
    !args.includes('--safe-mode')||!args.includes('--no-session-persistence')||!args.includes('--disable-slash-commands'))process.exit(1);
 const prompt=fs.readFileSync(0,'utf8');
 if(!prompt.includes('a.txt')||!prompt.includes('old')||prompt.includes('bearer-secret')||args.join(' ').includes('a.txt'))process.exit(2);
 ${script}
 console.error('diagnostics that must not be parsed as JSON');
 console.log(JSON.stringify({type:'result',subtype:'success',is_error:false,result:JSON.stringify({result:${JSON.stringify(result)}}),usage:{input_tokens:10, output_tokens:3}}));`
      : `#!/usr/bin/env node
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
    [claude ? 'claude' : 'codex']: {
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
    model: claude ? 'claude-default' : 'codex-default',
    modelProvider: claude ? 'claude-code' : 'codex',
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

it.each([false, true])(
  'shows why the agent stopped without secrets, paths or hidden text (Claude: %s)',
  async (claude) => {
    const task = await fixture(
      {
        blocked:
          'pnpm test failed:\n\n\u202epnpm: command\u0007 not found. ghp_\u200b' +
          'a1'.repeat(15) +
          ' ' +
          'x'.repeat(900),
      },
      '',
      undefined,
      claude,
    );
    const error: Error = await task.collect().then(
      () => expect.fail('expected a failure'),
      (e) => e,
    );
    expect(error.message).toContain(
      'could not complete the requested step. It reported: pnpm test failed: pnpm: command not found. [REDACTED] xxx',
    );
    expect(error.message).toMatch(/x…$/);
    expect(error.message.length).toBeLessThan(700);
    expect(task.stored.size).toBe(0);
  },
);
it('says so when the agent gives no reason', async () => {
  const task = await fixture({ blocked: ' \n' });
  await expect(task.collect()).rejects.toThrow('It gave no reason.');
});
it('reports session files by their short path', async () => {
  const task = await fixture(
    { blocked: 'placeholder' },
    `fs.writeFileSync(process.argv[process.argv.indexOf('--output-last-message')+1],JSON.stringify({result:{blocked:'Cannot read '+process.cwd()+'/repo/a.txt'}}));
 process.exit(0);`,
  );
  await expect(task.collect()).rejects.toThrow('Cannot read repo/a.txt');
});

it('rejects evidence for a command outside the project allowlist', async () => {
  const task = await fixture(
    { files: ['a.txt'], tests: { ...evidence, command: 'other' } },
    edit,
  );
  await expect(task.collect()).rejects.toThrow('outside the approved list');
  expect(task.stored.size).toBe(0);
});

const proposal = {
  version: 'change-set-v1',
  changes: [
    { operation: 'modify', path: 'a.txt', mode: '100644', content: 'updated' },
  ],
};
it('accepts a tool-free Claude proposal and only requests verification', async () => {
  const task = await fixture(
    { proposal, command: 'node --test' },
    '',
    undefined,
    true,
  );
  expect(await task.collect()).toMatchObject({
    version: 'implementation-output-v1',
  });
  expect(task.stored.get('changes')).toEqual(proposal);
  expect(task.stored.get('tests')).toEqual({
    version: 'test-request-v1',
    command: 'node --test',
  });
});
it('forwards read-only role output from Claude Code', async () => {
  const plan = { version: 'implementation-plan-v1', steps: ['edit'] };
  const task = await fixture({ plan }, '', 'plan-request-v1', true);
  expect(await task.collect()).toMatchObject({ version: 'plan-output-v1' });
  expect(task.stored.get('plan')).toEqual(plan);
});
it.each([
  [{ proposal, command: 'other' }, '', 'outside the approved list'],
  [
    { proposal, command: 'node --test', tests: evidence },
    '',
    'invalid role result',
  ],
  [
    {
      proposal: {
        ...proposal,
        changes: [...proposal.changes, ...proposal.changes],
      },
      command: 'node --test',
    },
    '',
    'invalid or protected',
  ],
  [
    {
      proposal: {
        ...proposal,
        changes: [
          {
            operation: 'add',
            path: 'custom.txt',
            mode: '100644',
            content: 'new',
          },
        ],
      },
      command: 'node --test',
    },
    '',
    'policy denied',
  ],
  [
    {
      proposal: {
        ...proposal,
        changes: [
          {
            operation: 'add',
            path: 'test/acceptance/fake.js',
            mode: '100644',
            content: 'new',
          },
        ],
      },
      command: 'node --test',
    },
    '',
    'invalid or protected',
  ],
  [
    { proposal, command: 'node --test' },
    'console.error("quota secret");process.exit(1)',
    'subscription limit',
  ],
  [
    { proposal, command: 'node --test' },
    'console.error("503 secret");process.exit(1)',
    'service unavailable',
  ],
])(
  'rejects unsafe or failed Claude execution %# without fallback or upload',
  async (result, script, error) => {
    const task = await fixture(result, script, undefined, true);
    await expect(task.collect()).rejects.toThrow(error);
    expect(task.stored.size).toBe(0);
  },
);
