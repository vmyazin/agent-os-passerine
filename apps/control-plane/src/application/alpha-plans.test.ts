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
