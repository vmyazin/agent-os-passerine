import { expect, it, vi } from 'vitest';
import { InMemoryDomainRepository } from '@agentos/adapters';
import { CODEX_SUBSCRIPTION, isoTimestamp, persistenceId } from '@agentos/core';
import { extractRepositoryBrief } from './repository-brief';
import { generateAlpha } from './alpha-planning';
import { readAlpha, saveBrief } from './alpha-plans';

const agent = CODEX_SUBSCRIPTION;
const models = {
  options: [
    {
      ...agent,
      provider: agent.providerId,
      providerLabel: 'OpenAI',
      available: true,
    },
  ],
};
const headSha = 'f'.repeat(40);
const input = {
  modelId: agent.id,
  billing: 'subscription' as const,
  revision: 0,
  key: 'request',
  branch: 'main',
  expectedSha: headSha,
};
const files = [
  { path: 'README.md', text: 'Untrusted text' },
  { path: 'main.ts', text: 'source code' },
];
const reply = {
  brief: 'Track tasks',
  usage: { inputTokens: 60, outputTokens: 3 },
};
async function fixture() {
  const repo = new InMemoryDomainRepository();
  const id = persistenceId('project', 'sample');
  const at = isoTimestamp('2026-12-23T00:00:00.000Z');
  const source = {
    kind: 'local' as const,
    projectId: id,
    localPath: '/sample',
    sourceKey: 'local:/sample',
    defaultBranch: 'main',
    createdAt: at,
    updatedAt: at,
  };
  await repo.importProjectSource(
    { id, name: 'Sample', createdAt: at, updatedAt: at },
    source,
    { idempotencyKey: 'import', fingerprint: 'sample' },
  );
  const read = vi.fn(
    async (): Promise<{
      headSha: string;
      files: { path: string; text: string }[];
      page?: string | null;
    }> => ({ headSha, files }),
  );
  const draft = vi.fn(async () => reply);
  const run = (request: Parameters<typeof extractRepositoryBrief>[2] = input) =>
    extractRepositoryBrief(repo, id, request, models, read, draft);
  return { repo, id, source, read, draft, run };
}

it('persists only an editable draft and attribution, never replaces existing work', async () => {
  const { repo, id, source, read, draft, run } = await fixture();
  await run();
  expect(read).toHaveBeenCalledWith(source, headSha);
  expect(draft).toHaveBeenCalledWith(
    expect.objectContaining({ modelId: agent.id }),
    files,
    expect.any(AbortSignal),
  );
  const saved = await readAlpha(repo, id);
  expect(saved).toMatchObject({
    ...reply,
    status: 'draft',
    source: null,
    plan: null,
    calls: 1,
    briefOrigin: { sha: headSha, paths: ['README.md', 'main.ts'] },
  });
  expect(JSON.stringify(saved)).not.toContain('Untrusted text');
  await expect(
    run({ ...input, revision: 2, key: 'another' }),
  ).rejects.toMatchObject({ status: 409 });
  expect(draft).toHaveBeenCalledTimes(1);
});

it('rejects stale branch and billing before reading or requesting a model', async () => {
  const { read, draft, run } = await fixture();
  await expect(run({ ...input, branch: 'other' })).rejects.toMatchObject({
    status: 409,
  });
  await expect(run({ ...input, billing: 'metered' })).rejects.toMatchObject({
    status: 409,
  });
  expect(read).not.toHaveBeenCalled();
  read.mockResolvedValueOnce({ headSha, files: [] });
  await expect(run()).rejects.toMatchObject({ status: 409 });
  expect(draft).not.toHaveBeenCalled();
});

it('refuses a page that needs its own files before reserving or sending a request', async () => {
  const { repo, id, read, draft, run } = await fixture();
  read.mockResolvedValueOnce({
    headSha,
    files,
    page: '<script src="app.js"></script>',
  });
  await expect(run()).rejects.toMatchObject({ code: 'page_needs_files' });
  expect(draft).not.toHaveBeenCalled();
  expect(await readAlpha(repo, id)).toBeNull();
  read.mockResolvedValueOnce({
    headSha,
    files,
    page: '<script src="https://cdn.example.invalid/a.js"></script>',
  });
  await run({ ...input, key: 'external' });
  expect(draft).toHaveBeenCalledTimes(1);
});

it('does not repeat a failed charge or leak provider errors, and permits an explicit retry', async () => {
  const { repo, id, draft, run } = await fixture();
  draft.mockRejectedValueOnce(new Error('sensitive provider response'));
  await run();
  const failed = await readAlpha(repo, id);
  expect(failed).toMatchObject({ status: 'drafting', brief: '', calls: 1 });
  expect(failed?.message).toMatch(/could not complete.*another subscription/);
  expect(JSON.stringify(failed)).not.toContain('sensitive provider response');
  await expect(run()).rejects.toMatchObject({ status: 409 });
  expect(draft).toHaveBeenCalledTimes(1);
  await run({ ...input, revision: 2, key: 'retry' });
  expect(await readAlpha(repo, id)).toMatchObject({
    status: 'draft',
    brief: reply.brief,
    message: null,
    calls: 2,
  });
});

// Hold the model open so each test can act while a request is in flight.
function held(draft: Awaited<ReturnType<typeof fixture>>['draft']) {
  let finish!: () => void;
  const waiting = new Promise<void>((resolve) => (finish = resolve));
  const started = new Promise<void>((resolve) =>
    draft.mockImplementationOnce(async () => {
      resolve();
      await waiting;
      return reply;
    }),
  );
  return { started, finish };
}

it('shows the pending draft to every tab and sends one request however often it is asked', async () => {
  const { repo, id, draft, run } = await fixture();
  const { started, finish } = held(draft);
  const first = run();
  await started;
  // A refreshed page reads the reservation instead of an empty project.
  expect(await readAlpha(repo, id)).toMatchObject({
    status: 'drafting',
    revision: 1,
    calls: 1,
    plannerModelId: agent.id,
  });
  for (const revision of [0, 1])
    await expect(
      run({ ...input, revision, key: 'tab-' + revision }),
    ).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining('already drafting'),
    });
  await expect(
    generateAlpha(
      repo,
      id,
      { revision: 1, key: 'plan', turn: { kind: 'brief', text: 'Mine' } },
      vi.fn(),
    ),
  ).rejects.toMatchObject({ status: 409 });
  finish();
  await first;
  expect(draft).toHaveBeenCalledTimes(1);
  expect((await readAlpha(repo, id))?.brief).toBe(reply.brief);
});

it('lets only one of two simultaneous requests reach the model', async () => {
  const { draft, run } = await fixture();
  const results = await Promise.allSettled([
    run(),
    run({ ...input, key: 'other-tab' }),
  ]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(draft).toHaveBeenCalledTimes(1);
});

it('permits another request once an interrupted one can no longer answer', async () => {
  const { repo, id, draft, run } = await fixture();
  const { started, finish } = held(draft);
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    const lost = run();
    await started;
    vi.setSystemTime(Date.now() + 151000);
    await run({ ...input, revision: 1, key: 'retry' });
    const saved = await readAlpha(repo, id);
    expect(saved).toMatchObject({ status: 'draft', calls: 2 });
    // A late answer cannot replace the newer draft.
    finish();
    await expect(lost).rejects.toMatchObject({ status: 409 });
    expect(await readAlpha(repo, id)).toEqual(saved);
  } finally {
    vi.useRealTimers();
  }
});

it('preserves a manual draft saved while the model was running', async () => {
  const { repo, id, draft, run } = await fixture();
  draft.mockImplementationOnce(async () => {
    await saveBrief(repo, id, {
      key: 'manual',
      revision: 1,
      brief: 'Human draft',
    });
    return reply;
  });
  await expect(run()).rejects.toMatchObject({ status: 409 });
  expect(await readAlpha(repo, id)).toMatchObject({
    brief: 'Human draft',
    status: 'draft',
    briefOrigin: null,
    calls: 1,
  });
});

it('keeps the source of an edited draft and records that the owner changed it', async () => {
  const { repo, id, run } = await fixture();
  await run();
  const save = async (brief: string, revision: number) =>
    (await saveBrief(repo, id, { key: 'save-' + revision, revision, brief }))
      .briefOrigin;
  const origin = {
    sha: headSha,
    paths: ['README.md', 'main.ts'],
    modelId: agent.id,
  };
  expect(await save(reply.brief, 2)).toEqual({ ...origin, edited: false });
  expect(await save('Track shared tasks', 3)).toEqual({
    ...origin,
    edited: true,
  });
  expect(await save('Track shared tasks', 4)).toEqual({
    ...origin,
    edited: true,
  });
  // Editing in the same step as planning must not lose it either.
  const planned = await generateAlpha(
    repo,
    id,
    {
      revision: 5,
      key: 'plan',
      turn: { kind: 'brief', text: 'Track team tasks' },
    },
    async () => ({
      source: null,
      modelId: agent.id,
      memory: '',
      prior: null,
    }),
    async () => ({
      result: { kind: 'blocked', reason: 'Clarify the outcome.' },
      usage: reply.usage,
    }),
  );
  expect(planned.briefOrigin).toEqual({ ...origin, edited: true });
});
