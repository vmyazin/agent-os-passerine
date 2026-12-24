import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { packageManagerFor, packageManagerRuntime } from './package-manager.js';

let root: string;
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'package-manager-')));
  await mkdir(join(root, 'bin'));
});
afterEach(() => rm(root, { recursive: true, force: true }));

async function install(target: string) {
  const entry = join(root, target);
  await mkdir(join(entry, '..'), { recursive: true });
  await writeFile(entry, '');
  await symlink(entry, join(root, 'bin/pnpm'));
  return entry;
}
const find = () => packageManagerRuntime('pnpm', join(root, 'bin/node'));

it('recognizes only commands that start npm or pnpm', () => {
  expect(packageManagerFor('pnpm test')).toBe('pnpm');
  expect(packageManagerFor(' npm run check')).toBe('npm');
  for (const command of ['node --test', 'pnpmx test', './npm test', ''])
    expect(packageManagerFor(command)).toBeUndefined();
});
it('exposes the owning installation and nothing around it', async () => {
  const entry = await install('lib/node_modules/corepack/dist/pnpm.js');
  const found = await find();
  expect(found).toMatchObject({ program: join(root, 'bin/pnpm'), entry });
  expect(found?.directories[0]).toBe(join(root, 'lib/node_modules/corepack'));
  expect(found?.directories.slice(1).every((d) => /corepack$/.test(d))).toBe(
    true,
  );
});
it('ignores a missing launcher and one outside a known installation', async () => {
  expect(await find()).toBeUndefined();
  await install('private/tools/pnpm.js');
  expect(await find()).toBeUndefined();
});
