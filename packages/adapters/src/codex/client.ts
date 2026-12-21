import { spawn } from 'node:child_process';
import { mkdtemp, realpath, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';

export type CodexStatus =
  'ready' | 'missing' | 'login_required' | 'unavailable';

function clientEnv(): NodeJS.ProcessEnv {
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
    if (process.env[key]) env[key] = process.env[key];
  }
  return env;
}

function execute(
  bin: string,
  args: string[],
  cwd: string,
  timeout: number,
  signal?: AbortSignal,
  prompt?: string,
) {
  return new Promise<string>((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Codex cancelled'));
    const group = process.platform !== 'win32';
    const child = spawn(bin, args, {
      cwd,
      env: clientEnv(),
      detached: group,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let reason: string | undefined;
    let bytes = 0;
    let output = '';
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
    const abort = () => stop('Codex cancelled');
    const timer = setTimeout(() => stop('Codex timed out'), timeout);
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
            ? 'Codex CLI missing'
            : 'Codex could not start',
        ),
      );
    });
    const collect = (chunk: string) => {
      bytes += Buffer.byteLength(chunk);
      if (bytes > 4 * 1024 * 1024) stop('Codex output limit exceeded');
      else output += chunk;
    };
    for (const stream of [child.stdout, child.stderr])
      stream.setEncoding('utf8').on('data', collect);
    child.stdin.on('error', () => {
      /* The exit status reports early refusal. */
    });
    child.stdin.end(prompt);
    child.once('close', (code) => {
      cleanup();
      if (reason) return reject(new Error(reason));
      if (code === 0) return resolve(output);
      if (
        /usage limit|quota|rate.limit|insufficient credits|429\b/i.test(output)
      )
        return reject(
          new Error(
            'Codex subscription limit reached. Check usage before retrying.',
          ),
        );
      if (
        /not logged in|unauthorized|authentication required|sign in|401\b/i.test(
          output,
        )
      )
        return reject(
          new Error(
            'Codex requires ChatGPT sign-in. Run codex login on the worker.',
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

export interface CodexInvocation {
  readonly cwd: string;
  readonly signal: AbortSignal;
  readonly timeoutMs: number;
  readonly prompt: string;
  readonly writable: boolean;
  readonly schema: object;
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
    const permissions = `permissions={passerine={filesystem={${JSON.stringify(executable)}="read",${JSON.stringify(process.execPath)}="read",":minimal"="read",":workspace_roots"={"."="read","repo"="${request.writable ? 'write' : 'read'}"}},network={enabled=false}}}`;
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
