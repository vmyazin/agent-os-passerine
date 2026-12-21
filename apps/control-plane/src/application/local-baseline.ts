import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export type SetupCommand = 'node --test' | 'pnpm test' | 'npm test';
export interface SnapshotFile {
  readonly path: string;
  readonly content: string;
  readonly mode: '100644' | '100755';
}

// Keep the process out of the actual checkout. Environment stripping alone
// cannot stop a test from reading a user's home or writing to another project.
async function launch(cwd: string, command: SetupCommand) {
  const bin = dirname(process.execPath);
  const corepack = join(homedir(), '.cache/node/corepack');
  const program =
    command === 'node --test'
      ? process.execPath
      : join(bin, command === 'npm test' ? 'npm' : 'pnpm');
  const args = [program, command === 'node --test' ? '--test' : 'test'];
  const runtime = [process.execPath];
  if (command !== 'node --test') {
    const installed = await realpath(program);
    const modules = dirname(dirname(installed));
    // Only expose npm/Corepack installations, never the parent of an
    // arbitrary system-wide executable or user shim.
    if (
      !modules.endsWith('/node_modules/corepack') &&
      !modules.endsWith('/node_modules/npm') &&
      !modules.endsWith('/node_modules/pnpm')
    )
      return 'unavailable';
    runtime.push(program, modules);
    if (existsSync(corepack)) runtime.push(corepack);
  }
  const mac = process.platform === 'darwin';
  const launcher = mac ? '/usr/bin/sandbox-exec' : '/usr/bin/bwrap';
  if (!existsSync(launcher)) return 'unavailable';
  const flags = mac
    ? [
        '-D',
        'DIR=' + cwd,
        ...runtime.flatMap((path, index) => [
          '-D',
          'TOOL' + index + '=' + path,
        ]),
        '-p',
        `(version 1)(deny default)(import "system.sb")
    (allow process-fork process-exec sysctl-read file-read-metadata)
    (allow file-read* (subpath "/usr/bin") (subpath "/bin")
      (literal "/dev/urandom") (literal "/dev/random") (literal "/dev/null")
      ${runtime.map((_, index) => `(subpath (param "TOOL${index}"))`).join(' ')})
    (allow file-read* file-write* (subpath (param "DIR")))
    (allow file-write* (literal "/dev/null"))`,
      ]
    : [
        '--unshare-all',
        '--die-with-parent',
        '--new-session',
        '--proc',
        '/proc',
        '--dev',
        '/dev',
        ...[
          '/usr',
          '/bin',
          '/lib',
          '/lib64',
          ...runtime.filter((path) => !path.startsWith('/usr/')),
        ].flatMap((path) => ['--ro-bind-try', path, path]),
        '--bind',
        cwd,
        cwd,
        '--chdir',
        cwd,
        '--',
      ];
  return new Promise<'passed' | 'failed' | 'unavailable' | 'timeout'>(
    (resolve) => {
      const child = spawn(launcher, [...flags, ...args], {
        cwd,
        shell: false,
        stdio: 'ignore',
        detached: true,
        env: {
          NODE_ENV: 'test',
          PATH: bin + ':/usr/bin:/bin',
          HOME: cwd,
          TMPDIR: cwd,
          CI: 'true',
          COREPACK_HOME: corepack,
          COREPACK_ENABLE_NETWORK: '0',
        },
      });
      const timer = setTimeout(() => finish('timeout'), 30000);
      function finish(result: 'passed' | 'failed' | 'unavailable' | 'timeout') {
        clearTimeout(timer);
        if (child.pid !== undefined) {
          try {
            process.kill(-child.pid, 'SIGKILL');
          } catch {
            /* Already exited. */
          }
        }
        resolve(result);
      }
      child.once('error', () => finish('unavailable'));
      child.once('exit', (code) => finish(code === 0 ? 'passed' : 'failed'));
    },
  );
}

/** Files come exclusively from the local snapshot adapter, after its tree,
 * file size, text and path checks. Never accept a client-provided file list. */
export async function runLocalBaseline(
  files: readonly SnapshotFile[],
  command: SetupCommand,
) {
  const cwd = await realpath(
    await mkdtemp(join(tmpdir(), 'passerine-baseline-')),
  );
  try {
    for (const file of files) {
      const target = join(cwd, file.path);
      if (!target.startsWith(cwd + '/')) return 'unavailable';
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, file.content, {
        flag: 'wx',
        mode: file.mode === '100755' ? 0o700 : 0o600,
      });
    }
    return await launch(cwd, command);
  } catch {
    return 'unavailable';
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
