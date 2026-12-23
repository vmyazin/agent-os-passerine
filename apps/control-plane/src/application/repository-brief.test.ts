import { expect, it, vi } from 'vitest';
import { InMemoryDomainRepository } from '@agentos/adapters';
import { CODEX_SUBSCRIPTION, isoTimestamp, persistenceId } from '@agentos/core';
import { extractRepositoryBrief } from './repository-brief';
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
  const read = vi.fn(async () => ({ headSha, files }));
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
    run({ ...input, revision: 1, key: 'another' }),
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

it('does not repeat a failed charge or leak provider errors, and permits an explicit retry', async () => {
  const { repo, id, draft, run } = await fixture();
  draft.mockRejectedValueOnce(new Error('sensitive provider response'));
  await expect(run()).rejects.not.toThrow('sensitive provider response');
  await expect(run()).rejects.toMatchObject({ status: 409 });
  expect(draft).toHaveBeenCalledTimes(1);
  expect(await readAlpha(repo, id)).toBeNull();
  await run({ ...input, key: 'retry' });
  expect((await readAlpha(repo, id))?.brief).toBe(reply.brief);
});

it('preserves a manual draft saved while the model was running', async () => {
  const { repo, id, draft, run } = await fixture();
  draft.mockImplementationOnce(async () => {
    await saveBrief(repo, id, {
      key: 'manual',
      revision: 0,
      brief: 'Human draft',
    });
    return reply;
  });
  await expect(run()).rejects.toMatchObject({ status: 409 });
  expect((await readAlpha(repo, id))?.brief).toBe('Human draft');
});
