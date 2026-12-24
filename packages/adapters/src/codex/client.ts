import { spawn } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  realpath,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join } from 'node:path';

import {
  packageManagerFor,
  packageManagerRuntime,
} from '../runtime/package-manager.js';

export type CodexStatus =
  'ready' | 'missing' | 'login_required' | 'unavailable';

function clientEnv(name: string): NodeJS.ProcessEnv {
  // The CLI manages sign-in. Never give its process API keys, the database
  // URL, publisher tokens, or the control plane's other environment values.
  const env: NodeJS.ProcessEnv = {};
  for (const key of [
    'PATH',
    'HOME',
    'USER',
    'TMPDIR',
    'CODEX_HOME',
    'LANG',
    'SystemRoot',
  ]) {
    if (key === 'CODEX_HOME' && name !== 'Codex') continue;
    if (process.env[key]) env[key] = process.env[key];
  }
  return env;
}

export function execute(
  bin: string,
  args: string[],
  cwd: string,
  timeout: number,
  signal?: AbortSignal,
  prompt?: string,
  name: 'Codex' | 'Claude Code' = 'Codex',
  tools?: string,
) {
  return new Promise<string>((resolve, reject) => {
    if (signal?.aborted) return reject(new Error(name + ' cancelled'));
    const group = process.platform !== 'win32';
    const env = clientEnv(name);
    if (tools) env.PATH = [tools, env.PATH].filter(Boolean).join(delimiter);
    const child = spawn(bin, args, {
      cwd,
      env,
      detached: group,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let reason: string | undefined;
    let bytes = 0;
    let stdout = '',
      stderr = '';
    function stop(message: string) {
      if (reason) return;
      reason = message;
      if (!child.pid) return;
      try {
        if (group) process.kill(-child.pid, 'SIGKILL');
        else child.kill('SIGKILL');
      } catch {
        /* Already closed. */
      }
    }
    const abort = () => stop(name + ' cancelled');
    const timer = setTimeout(() => stop(name + ' timed out'), timeout);
    signal?.addEventListener('abort', abort, { once: true });
    function cleanup() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
    child.once('error', (error: NodeJS.ErrnoException) => {
      cleanup();
      reject(
        new Error(
          error.code === 'ENOENT'
            ? name + ' CLI missing'
            : name + ' could not start',
        ),
      );
    });
    const collect = (stream: 'stdout' | 'stderr') => (chunk: string) => {
      bytes += Buffer.byteLength(chunk);
      if (bytes > 4 * 1024 * 1024) stop(name + ' output limit exceeded');
      else if (stream === 'stdout') stdout += chunk;
      else stderr += chunk;
    };
    child.stdout.setEncoding('utf8').on('data', collect('stdout'));
    child.stderr.setEncoding('utf8').on('data', collect('stderr'));
    child.stdin.on('error', () => {
      /* The exit status reports early refusal. */
    });
    child.stdin.end(prompt);
    child.once('close', (code) => {
      cleanup();
      if (reason) return reject(new Error(reason));
      const output = stdout + '\n' + stderr;
      // Print mode can return a structured error despite an exit status of
      // zero. Inspect only the outer envelope so valid generated code that
      // mentions a quota never changes the result.
      let structuredError = false;
      if (code === 0 && name === 'Claude Code') {
        try {
          structuredError = JSON.parse(stdout)?.is_error === true;
        } catch {
          /* The role parser rejects malformed data. */
        }
      }
      if (code === 0 && !structuredError)
        return resolve(name === 'Codex' ? output : stdout);
      if (
        /usage.limit|hit your .*limit|quota|rate.limit|insufficient credits|429\b/i.test(
          output,
        )
      )
        return reject(
          new Error(
            name + ' subscription limit reached. Check usage before retrying.',
          ),
        );
      if (
        /not logged in|unauthorized|authentication required|sign in|401\b/i.test(
          output,
        )
      )
        return reject(
          new Error(
            name === 'Codex'
              ? 'Codex requires ChatGPT sign-in. Run codex login on the worker.'
              : 'Claude Code requires a Claude subscription sign-in on the worker.',
          ),
        );
      if (
        /overloaded|service unavailable|connection refused|ECONNRESET|50[0234]\b/i.test(
          output,
        )
      )
        return reject(
          new Error(
            name +
              ' service unavailable. Retry later. No API fallback was used.',
          ),
        );
      if (name === 'Claude Code')
        return reject(
          new Error(
            'Claude Code CLI failed. Check the installed version and sign-in.',
          ),
        );
      if (/failed to load AGENTS\.md instructions/i.test(output))
        return reject(
          new Error(
            'Codex could not read workspace instructions. Check the worker’s project root before retrying.',
          ),
        );
      if (/sandbox-exec|sandbox helper|operation not permitted/i.test(output))
        return reject(
          new Error(
            'Codex sandbox failed. Check local CLI and filesystem permissions.',
          ),
        );
      if (/invalid schema|invalid_json_schema/i.test(output))
        return reject(
          new Error('Codex rejected the role schema. Check CLI compatibility.'),
        );
      reject(
        new Error(
          'Codex CLI failed. Check the installed CLI version, permissions and login.',
        ),
      );
    });
  });
}

export async function codexStatus(
  bin: string,
  signal?: AbortSignal,
): Promise<CodexStatus> {
  try {
    if (!isAbsolute(bin)) return 'missing';
    const output = await execute(
      bin,
      ['login', 'status'],
      tmpdir(),
      5000,
      signal,
    );
    return /^Logged in using ChatGPT\s*$/im.test(output)
      ? 'ready'
      : 'login_required';
  } catch (error) {
    signal?.throwIfAborted();
    const message = error instanceof Error ? error.message : '';
    if (message === 'Codex CLI missing') return 'missing';
    return message.includes('sign-in') ? 'login_required' : 'unavailable';
  }
}

const quote = (path: string) => "'" + path.replaceAll("'", "'\\''") + "'";

/**
 * Makes npm or pnpm available for approved checks. The launchers beside Node
 * are symlinks, which the macOS sandbox refuses to follow, so wrappers call
 * the resolved scripts. The first returned path holds the wrappers. The sandbox
 * must be able to read them all.
 */
async function installPackageManagers(
  directory: string,
  commands: Iterable<string>,
): Promise<string[]> {
  if (process.platform === 'win32') return [];
  await mkdir(directory);
  const wrappers = await realpath(directory);
  // The host path can hold directories behind symlinks, including a macOS
  // default. The sandbox denies those, and a package manager looking there for
  // sh stops with EPERM instead of trying the next one. Use the setup
  // baseline's search path for it and its scripts.
  const search = [wrappers, dirname(process.execPath), '/usr/bin', '/bin'];
  const reads = new Set<string>();
  for (const command of commands) {
    const name = packageManagerFor(command);
    const runtime = name && (await packageManagerRuntime(name));
    if (!runtime) continue;
    await writeFile(
      join(wrappers, name),
      [
        '#!/bin/sh',
        'export PATH=' + quote(search.join(delimiter)),
        `exec ${quote(process.execPath)} ${quote(runtime.entry)} "$@"`,
        '',
      ].join('\n'),
      { mode: 0o700 },
    );
    reads.add(wrappers);
    for (const path of runtime.directories) reads.add(path);
  }
  return [...reads];
}

export interface CodexInvocation {
  readonly cwd: string;
  readonly signal: AbortSignal;
  readonly timeoutMs: number;
  readonly prompt: string;
  readonly writable: boolean;
  readonly schema: object;
  /** Approved checks this session may run inside its sandbox. */
  readonly commands?: Iterable<string>;
}

export async function invokeCodex(bin: string, request: CodexInvocation) {
  const status = await codexStatus(bin, request.signal);
  if (status !== 'ready')
    throw new Error(
      status === 'login_required'
        ? 'Codex requires a ChatGPT subscription login. Run codex login on the worker.'
        : 'Codex CLI unavailable. Check AGENTOS_CODEX_BIN on the worker.',
    );
  const scratch = await mkdtemp(join(tmpdir(), 'passerine-codex-'));
  try {
    const schema = join(scratch, 'schema.json'),
      result = join(scratch, 'result.json');
    await writeFile(schema, JSON.stringify(request.schema), { mode: 0o600 });
    // macOS seatbelt denies the user's symlink when the sandbox starts
    // its filesystem helper. Allow the resolved CLI and Node binaries
    // without granting read access to their parent directories.
    const executable = await realpath(bin);
    const toolReads = await installPackageManagers(
      join(scratch, 'bin'),
      request.commands ?? [],
    );
    const runtimeFiles = new Set([executable, process.execPath, ...toolReads]);
    // On macOS Node opens this system file before it can run node --test.
    if (process.platform === 'darwin')
      runtimeFiles.add('/System/Library/OpenSSL/openssl.cnf');
    const reads = [...runtimeFiles].map(
      (path) => JSON.stringify(path) + '="read"',
    );
    const permissions = `permissions={passerine={filesystem={${reads.join(',')},":minimal"="read",":workspace_roots"={"."="read","repo"="${request.writable ? 'write' : 'read'}"}},network={enabled=false}}}`;
    const output = await execute(
      executable,
      [
        'exec',
        '--ignore-user-config',
        '--ignore-rules',
        '--strict-config',
        '--ephemeral',
        '--skip-git-repo-check',
        '--disable',
        'apps',
        '--disable',
        'plugins',
        '--disable',
        'multi_agent',
        '--disable',
        'hooks',
        '--disable',
        'shell_snapshot',
        '-c',
        'allow_login_shell=false',
        // The disposable session may sit inside the host Git checkout. Limit
        // discovery to this directory so Codex never needs the host's AGENTS.md
        // or skills. The pinned project is unpacked separately under repo/.
        '-c',
        'project_root_markers=[]',
        '-c',
        'forced_login_method="chatgpt"',
        '-c',
        'model_provider="openai"',
        '-c',
        'approval_policy="never"',
        '-c',
        'web_search="disabled"',
        '-c',
        permissions,
        '-c',
        'default_permissions="passerine"',
        '--json',
        '--output-schema',
        schema,
        '--output-last-message',
        result,
        '-',
      ],
      request.cwd,
      request.timeoutMs,
      request.signal,
      request.prompt,
      'Codex',
      toolReads[0],
    );
    let inputTokens = 0,
      outputTokens = 0;
    for (const line of output.split('\n')) {
      try {
        const event = JSON.parse(line);
        if (
          event.type === 'turn.completed' &&
          Number.isSafeInteger(event.usage?.input_tokens) &&
          Number.isSafeInteger(event.usage?.output_tokens)
        ) {
          inputTokens += event.usage.input_tokens;
          outputTokens += event.usage.output_tokens;
        }
      } catch {
        /* Ignore CLI diagnostics. Never persist raw output. */
      }
    }
    const value = await readFile(result, 'utf8').catch(() => '');
    if (!value || Buffer.byteLength(value) > 1024 * 1024)
      throw new Error('Missing or oversized Codex result');
    try {
      return {
        data: JSON.parse(value) as unknown,
        usage: { inputTokens, outputTokens },
      };
    } catch {
      throw new Error('Invalid Codex result JSON');
    }
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
