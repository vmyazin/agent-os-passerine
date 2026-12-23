import { mkdtemp, writeFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { codexStatus, invokeCodex } from './client.js';

let cwd: string, bin: string;
beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'codex-client-test-'));
  bin = join(cwd, 'cli');
  vi.stubEnv('TMPDIR', cwd);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(cwd, { recursive: true, force: true });
});

async function cli(body: string, login = 'Logged in using ChatGPT') {
  await writeFile(
    bin,
    `#!/usr/bin/env node
 if (process.argv[2]==='login'){console.error(${JSON.stringify(login)});process.exit(0)}
 const fs=require('node:fs');
 const args=process.argv;
 const result=args[args.indexOf('--output-last-message')+1];
 ${body}`,
    { mode: 0o700 },
  );
}
function run(signal = new AbortController().signal, timeoutMs = 5000) {
  return invokeCodex(bin, {
    cwd,
    prompt: 'synthetic',
    schema: { type: 'object' },
    writable: true,
    signal,
    timeoutMs,
  });
}

it('fails closed for missing binaries, API key logins and unknown identities', async () => {
  expect(await codexStatus(bin)).toBe('missing');
  expect(await codexStatus('codex')).toBe('missing');
  for (const login of ['Logged in using an API key', 'unexpected status']) {
    await cli('process.exit(1)', login);
    await expect(run()).rejects.toThrow('ChatGPT subscription login');
  }
});
it('uses stdin, a restricted profile and an environment without parent credentials', async () => {
  for (const key of [
    'OPENAI_API_KEY',
    'CODEX_API_KEY',
    'DATABASE_URL',
    'GITHUB_TOKEN',
  ])
    vi.stubEnv(key, 'secret-value');
  await cli(`
 if(JSON.stringify(process.env).includes('secret-value')||fs.readFileSync(0,'utf8')!=='synthetic'||args.includes('synthetic'))process.exit(1);
 if(!args.includes('project_root_markers=[]')||args[args.indexOf('project_root_markers=[]')-1]!=='-c') process.exit(3);
 if(args.some(a=>a.includes('"/System/Library/OpenSSL/openssl.cnf"="read"'))!==(process.platform==='darwin'))process.exit(4);
 if(!args.includes('forced_login_method="chatgpt"')||!args.includes('--ignore-user-config')||!args.some(a=>a.includes('"repo"="write"')&&a.includes('network={enabled=false}')))process.exit(2);
 fs.writeFileSync(result,'{"done":true}');
 console.log('{"type":"turn.completed","usage":{"input_tokens":32,"output_tokens":8}}');`);
  expect(await run()).toEqual({
    data: { done: true },
    usage: { inputTokens: 32, outputTokens: 8 },
  });
  expect(await readdir(cwd)).toEqual(['cli']);
});
it.each([
  [
    'console.error("failed to load AGENTS.md instructions: Operation not permitted secret");process.exit(1)',
    'workspace instructions',
  ],
  ['console.error("429 quota secret");process.exit(1)', 'subscription limit'],
  ['console.error("unauthorized secret");process.exit(1)', 'ChatGPT sign-in'],
  [
    'console.error("sandbox helper failed secret");process.exit(1)',
    'sandbox failed',
  ],
  ['fs.writeFileSync(result,"incomplete")', 'Invalid Codex result JSON'],
  ['process.exit(0)', 'Missing or oversized'],
  ['console.log("x".repeat(5*1024*1024))', 'output limit'],
])('sanitizes a CLI failure (%s)', async (body, message) => {
  await cli(body);
  await expect(run()).rejects.toThrow(message);
  expect(await readdir(cwd)).toEqual(['cli']);
});
it('terminates stalled children on timeout and abort', async () => {
  await cli('setInterval(()=>{},10000)');
  await expect(run(undefined, 50)).rejects.toThrow('timed out');
  const controller = new AbortController();
  setTimeout(() => controller.abort(new Error('Codex cancelled')), 250);
  await expect(run(controller.signal)).rejects.toThrow('Codex cancelled');
  expect(await readdir(cwd)).toEqual(['cli']);
});
