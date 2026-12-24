import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { InMemoryDomainRepository } from '@agentos/adapters';
import { CODEX_SUBSCRIPTION, isoTimestamp, persistenceId } from '@agentos/core';
import { ControlPlaneService } from './control-plane-service';
import { planningOptions, planningProfile } from './alpha-agent';
import { generateAlpha } from './alpha-planning';
import { alphaContext, startingPage } from './alpha-source';
import { readAlpha, saveBrief } from './alpha-plans';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

// An imported project with no configuration. Planning uses only the brief, but
// the committed page still decides whether a request is worth sending.
async function imported(html: string) {
  const path = realpathSync(mkdtempSync(join(tmpdir(), 'alpha-page-')));
  roots.push(path);
  const git = (...args: string[]) =>
    execFileSync('git', [
      '-C',
      path,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ]);
  execFileSync('git', ['init', '--quiet', '-b', 'main', path]);
  writeFileSync(join(path, 'index.html'), html);
  git('add', '.');
  git('commit', '-qm', 'Page');
  // Only the commit counts.
  writeFileSync(join(path, 'index.html'), '<p>Uncommitted</p>');
  const repo = new InMemoryDomainRepository();
  const id = persistenceId('project', 'page');
  const at = isoTimestamp('2026-12-24T00:00:00.000Z');
  await repo.importProjectSource(
    { id, name: 'Page', createdAt: at, updatedAt: at },
    {
      kind: 'local',
      projectId: id,
      localPath: path,
      sourceKey: 'local:' + path,
      defaultBranch: 'main',
      createdAt: at,
      updatedAt: at,
    },
    { idempotencyKey: 'import', fingerprint: 'page' },
  );
  const service = new ControlPlaneService(
    repo,
    () => isoTimestamp(new Date().toISOString()),
    (kind, key) => persistenceId(kind, kind + '-' + key),
  );
  const models = {
    selectedId: CODEX_SUBSCRIPTION.id,
    options: [
      {
        ...CODEX_SUBSCRIPTION,
        provider: CODEX_SUBSCRIPTION.providerId,
        providerLabel: 'OpenAI',
        available: true,
      },
    ],
  };
  vi.spyOn(service, 'getRunModelSettings').mockResolvedValue(models);
  const request = planningOptions(models, planningProfile(), 0, {}).agents[0]!
    .request;
  await saveBrief(repo, id, { revision: 0, key: 'draft', brief: 'Tasks' });
  const planner = vi.fn(async () => ({
    result: { kind: 'blocked' as const, reason: 'Synthetic stop.' },
    usage: { inputTokens: 1, outputTokens: 1 },
  }));
  const generate = () =>
    generateAlpha(
      repo,
      id,
      { revision: 1, key: 'generate' },
      (current) => alphaContext(repo, service, id, current, request),
      planner,
    );
  return { repo, id, planner, generate };
}

it('refuses a page that needs its own script before a planning request', async () => {
  const { repo, id, planner, generate } = await imported(
    '<script src="app.js"></script>',
  );
  await expect(generate()).rejects.toMatchObject({ code: 'page_needs_files' });
  expect(planner).not.toHaveBeenCalled();
  expect(await readAlpha(repo, id)).toMatchObject({
    status: 'draft',
    calls: 0,
  });
});

it('plans a page that loads files from other hosts', async () => {
  const html = '<script src="https://cdn.example.invalid/a.js"></script>\n';
  const { repo, id, planner, generate } = await imported(html);
  expect(await startingPage(repo, id, null)).toBe(html);
  await generate();
  expect(planner).toHaveBeenCalledTimes(1);
});
