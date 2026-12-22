import { expect, it } from 'vitest';
import { InMemoryDomainRepository } from '@agentos/adapters';
import { isoTimestamp, persistenceId } from '@agentos/core';
import { readAlpha, saveBrief } from './alpha-plans';

async function fixture() {
  const repo = new InMemoryDomainRepository();
  const at = isoTimestamp('2026-12-22T00:00:00.000Z');
  const id = persistenceId('project', 'alpha');
  await repo.createProject({
    id,
    name: 'Test project',
    createdAt: at,
    updatedAt: at,
  });
  return { repo, id };
}
it('keeps one authoritative draft across racing edits, restarts and key replays', async () => {
  const { repo, id } = await fixture();
  const save = (brief: string, key: string) =>
    saveBrief(repo, id, { revision: 0, key, brief });
  const results = await Promise.allSettled([
    save('Invoice', 'a'),
    save('Estimate', 'b'),
  ]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  const current = await readAlpha(repo, id);
  expect(current?.revision).toBe(1);
  const key = current?.brief === 'Invoice' ? 'a' : 'b';
  expect(await save(current!.brief, key)).toEqual(current);
  await expect(save('Something else', key)).rejects.toMatchObject({
    status: 409,
  });
  await expect(save('Something else', 'c')).rejects.toMatchObject({
    status: 409,
  });
  expect(await readAlpha(repo, id)).toEqual(current);
});

import { generateAlpha, answerAlpha } from './alpha-planning';
import { vi } from 'vitest';
const source = {
  configId: 'x',
  sha: 'a'.repeat(40),
  branch: 'main',
  memoryRevision: 0,
  memory: '',
  command: 'node --test' as const,
  modelId: 'codex/chatgpt' as const,
  perTaskMicrodollars: 1,
  dailyMicrodollars: 10,
  available: 3,
  parentRunId: null,
  parentBranch: null,
};
it('reserves one call, surfaces one decision and fences stale answers', async () => {
  const { repo, id } = await fixture();
  const planner = vi.fn(async () => ({
    result: {
      kind: 'question' as const,
      question: { question: 'Tax?', impact: 'Totals', suggestion: 'None' },
    },
    usage: { inputTokens: 10, outputTokens: 1 },
  }));
  const context = async () => ({ source, html: '', prior: null });
  await saveBrief(repo, id, { revision: 0, key: 'start', brief: 'Invoice' });
  expect(planner).not.toHaveBeenCalled();
  const generate = () =>
    generateAlpha(repo, id, { revision: 1, key: 'gen' }, context, planner);
  const question = await generate();
  await generate();
  expect(planner).toHaveBeenCalledTimes(1);
  expect(await repo.listPendingAlphaDecisions()).toEqual([
    { projectId: id, message: 'Tax?', revision: question.revision },
  ]);
  await answerAlpha(repo, id, {
    revision: question.revision,
    key: 'reply',
    answer: 'no',
  });
  await expect(
    answerAlpha(repo, id, {
      revision: question.revision,
      key: 'stale',
      answer: 'yes',
    }),
  ).rejects.toMatchObject({ status: 409 });
  expect(await repo.listPendingAlphaDecisions()).toEqual([]);
  const failed = await generateAlpha(
    repo,
    id,
    { revision: question.revision + 1, key: 'retry' },
    context,
    async () => {
      throw new Error('quota: private diagnostic');
    },
  );
  expect(failed.message).toContain('quota');
  expect(failed.message).not.toContain('diagnostic');
  expect(failed.status).toBe('draft');
  expect(failed.calls).toBe(2);
});
