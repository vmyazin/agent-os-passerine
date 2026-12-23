import { expect, it } from 'vitest';
import { writeFile, mkdtemp, rm, realpath, symlink } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { alphaCheckout } from './alpha-checkout.js';
it('reads exactly the published tree and rejects moved branches and symlinks', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'alpha-checkout-')));
  const localPath = join(root, 'project');
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: localPath,
      encoding: 'utf8',
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' },
    }).trim();
  try {
    execFileSync('git', ['init', '-q', '-b', 'main', '--template=', localPath]);
    const commit = () => {
      git('add', '.');
      git(
        '-c',
        'user.name=Trial',
        '-c',
        'user.email=trial@example.invalid',
        'commit',
        '-qm',
        'seed',
      );
      return git('rev-parse', 'HEAD');
    };
    await writeFile(join(localPath, 'index.html'), 'Published');
    const args = {
      projectId: 'demo',
      root,
      localPath,
      branch: 'main',
      sha: commit(),
    };
    await writeFile(join(localPath, 'index.html'), 'Uncommitted');
    expect((await alphaCheckout(args)).html).toBe('Published');
    await symlink('../outside', join(localPath, 'link'));
    const sha = commit();
    await expect(alphaCheckout(args)).rejects.toThrow('moved');
    await expect(alphaCheckout({ ...args, sha })).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
