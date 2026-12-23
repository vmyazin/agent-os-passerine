import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it, expect } from 'vitest';
import { featureFiles, featureChanges } from './feature-preview';

it('pins the counter and heading assets without exposing symlinks, tests, or private settings', async () => {
  const root = mkdtempSync(join(tmpdir(), 'feature-preview-'));
  try {
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        [
          '-C',
          root,
          '-c',
          'user.name=Test',
          '-c',
          'user.email=test@example.invalid',
          '-c',
          'commit.gpgsign=false',
          ...args,
        ],
        { encoding: 'utf8' },
      ).trim();
    git('init', '-q', '-b', 'main');
    const file = (path: string, content: string) =>
      writeFileSync(join(root, path), content);
    mkdirSync(join(root, 'src'));
    mkdirSync(join(root, 'test'));
    file(
      'src/heading.mjs',
      'import manifest from "../package.json" with {type:"json"};',
    );
    file(
      'package.json',
      JSON.stringify({
        name: 'counter-demo',
        scripts: { start: 'never run' },
        secret: 'not public',
      }),
    );
    file('test/hidden.js', 'blocked');
    file('.env', 'blocked');
    symlinkSync('.env', join(root, 'hidden.js'));
    git('add', '.');
    git('commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD');
    await expect(featureFiles(root, base)).rejects.toThrow(
      'no root index.html',
    );
    file(
      'index.html',
      '<output aria-label="Total">0</output><script type="module" src="src/heading.mjs"></script>',
    );
    git('add', '.');
    git('commit', '-qm', 'feature');
    const sha = git('rev-parse', 'HEAD');
    file('index.html', 'not published');
    expect(await featureChanges(root, sha)).toEqual(['Added · index.html']);
    const files = await featureFiles(root, sha);
    expect([...files.keys()].sort()).toEqual([
      'index.html',
      'package.json',
      'src/heading.mjs',
    ]);
    expect(Buffer.from(files.get('index.html')!.content).toString()).toContain(
      'Total',
    );
    expect(
      JSON.parse(Buffer.from(files.get('package.json')!.content).toString()),
    ).toEqual({ name: 'counter-demo' });
    await expect(featureFiles(root, 'main')).rejects.toThrow(
      'Invalid feature revision',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
