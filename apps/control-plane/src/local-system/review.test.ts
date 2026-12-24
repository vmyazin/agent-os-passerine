import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { it, expect } from 'vitest';
import type { DomainRepository } from '@agentos/core';
import type { RunProjection } from '../application/control-plane-service';
import { buildLocalSetupConfig } from '../application/local-setup-config';
import { revisionHtml, reviewRequest } from './review';

it('reads the verified Git blob even after the branch moves, allows external files and refuses symlinks and separate scripts', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'review-')));
  try {
    const path = join(root, 'repo');
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        [
          '-C',
          path,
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
    execFileSync('git', ['init', '--quiet', '-b', 'main', path]);
    const file = join(path, 'index.html');
    const commit = () => {
      git('add', 'index.html');
      git('commit', '-qm', 'Update');
      return git('rev-parse', 'HEAD');
    };
    const original = '<p>Delivered</p>\n';
    writeFileSync(file, original);
    const first = commit();
    writeFileSync(file, '<script src="bundle.js"></script>');
    const second = commit();
    rmSync(file);
    symlinkSync('elsewhere', file);
    const last = commit();
    rmSync(file);
    const external =
      '<link rel="stylesheet" href="https://cdn.example.invalid/lib.css"><script src="https://cdn.example.invalid/lib.js"></script><p>Works</p>\n';
    writeFileSync(file, external);
    const hosted = commit();
    git('replace', first, second);
    const config = buildLocalSetupConfig({
      name: 'review',
      localPath: path,
      defaultBranch: 'main',
      modelId: 'codex/chatgpt',
      command: 'node --test',
      workflowMicrodollars: 1000000,
      dailyMicrodollars: 5000000,
    });
    const repo = {
      getRun: async () => ({ configRevisionId: 'revision' }),
      getConfigRevision: async () => ({ projectId: 'project', config }),
    } as unknown as DomainRepository;
    const read = (
      sha: string,
      workspace = root,
      url = pathToFileURL(path).href,
    ) =>
      revisionHtml(
        repo,
        {
          id: 'run',
          projectId: 'project',
          outcome: { publishedCommitSha: sha, localRepositoryUrl: url },
        } as RunProjection,
        sha,
        workspace,
      );
    await expect(read(first)).resolves.toBe(original);
    await expect(read(hosted)).resolves.toBe(external);
    await expect(read(second)).rejects.toMatchObject({
      code: 'page_needs_files',
    });
    await expect(read(last)).rejects.toThrow();
    await expect(read(first, join(root, 'outside'))).rejects.toThrow();
    await expect(read(first, root, pathToFileURL(root).href)).rejects.toThrow();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
it('never lets the browser select a file, external URL or unbounded replay', () => {
  const input = { runId: 'run', sha: 'f'.repeat(40) };
  for (const extra of [
    { path: 'index.html' },
    { url: 'http://localhost' },
    { viewport: 'mobile', actions: Array(21).fill({ key: 'Enter' }) },
    { actions: [{ x: 0, y: 0 }] },
    { viewport: 'desktop', actions: [{ key: 'Control+O' }] },
  ])
    expect(reviewRequest.safeParse({ ...input, ...extra }).success).toBe(false);
});
