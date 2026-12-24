import { existsSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export type PackageManager = 'npm' | 'pnpm';

export interface PackageManagerRuntime {
  /** The launcher beside Node, usually a symlink. */
  readonly program: string;
  /** The script that launcher resolves to. */
  readonly entry: string;
  /** Directories a sandbox must let the package manager read. */
  readonly directories: readonly string[];
}

/** Which package manager an approved check starts, if any. */
export function packageManagerFor(command: string): PackageManager | undefined {
  const [program] = command.trim().split(/\s+/, 1);
  return program === 'npm' || program === 'pnpm' ? program : undefined;
}

/**
 * Finds the package manager installed beside this Node. The setup baseline and
 * the Codex sandbox share this lookup, so a command that passes setup can also
 * start during a build.
 */
export async function packageManagerRuntime(
  name: PackageManager,
  nodePath = process.execPath,
): Promise<PackageManagerRuntime | undefined> {
  const program = join(dirname(nodePath), name);
  const entry = await realpath(program).catch(() => undefined);
  if (!entry) return undefined;
  const modules = dirname(dirname(entry));
  // Only expose npm/Corepack installations, never the parent of an arbitrary
  // system-wide executable or user shim.
  if (
    !['corepack', 'npm', 'pnpm'].some((owner) =>
      modules.endsWith('/node_modules/' + owner),
    )
  )
    return undefined;
  const corepack = join(homedir(), '.cache/node/corepack');
  return {
    program,
    entry,
    directories: [modules, ...(existsSync(corepack) ? [corepack] : [])],
  };
}
