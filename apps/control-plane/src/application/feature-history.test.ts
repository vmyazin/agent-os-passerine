import { randomUUID } from 'node:crypto';
import { it, expect } from 'vitest';
import { InMemoryDomainRepository } from '@agentos/adapters';
import {
  evidenceKey,
  isoTimestamp,
  persistenceId,
  type AlphaRecord,
} from '@agentos/core';
import { alphaChange, emptyAlpha, readAlpha } from './alpha-plans';
import { declineAlpha, freshAlpha, reviseAlpha } from './alpha-revisions';
import {
  lastVerified,
  workingRevision,
  type FeatureRevision,
} from './feature-history';

function revision(
  id: string,
  parent?: FeatureRevision,
  alpha = false,
): FeatureRevision {
  return {
    id,
    title: id,
    sha: id.repeat(40),
    alpha,
    currentConfig: true,
    parentId: parent?.id,
    parentSha: parent?.sha,
    updatedAt: isoTimestamp('2026-12-23T00:00:00.000Z'),
  };
}
it('keeps a verified counter ahead of a standalone heading and advances through its completed descendants', () => {
  const failed = revision('a', undefined, true);
  const counter = revision('b', failed, true);
  const heading = revision('c');
  const both = revision('d', counter);
  const next = revision('e', both);
  const history = [heading, counter, failed];
  expect(workingRevision(history, counter)).toEqual(counter);
  expect(workingRevision([next, both, ...history], counter)).toEqual(next);
  expect(
    workingRevision([{ ...both, parentSha: failed.sha }, ...history], counter),
  ).toEqual(counter);
  expect(
    workingRevision([{ ...both, currentConfig: false }, ...history], counter),
  ).toEqual(counter);
});
it('ignores unverified plan tasks and previous configurations, using the newest ordinary delivery without an anchor', () => {
  const standalone = revision('a');
  const old = { ...revision('c'), currentConfig: false };
  const pending = revision('d', undefined, true);
  expect(workingRevision([pending, old, standalone])).toEqual(standalone);
  expect(workingRevision([pending, old])).toBeUndefined();
});

async function delivered() {
  const repo = new InMemoryDomainRepository();
  const id = persistenceId('project', 'history');
  const at = isoTimestamp('2026-12-23T00:00:00.000Z');
  await repo.createProject({ id, name: 'H', createdAt: at, updatedAt: at });
  const set = async (
    change: (record: AlphaRecord | null) => Partial<AlphaRecord>,
  ) => {
    const current = await readAlpha(repo, id);
    return (
      await alphaChange(
        repo,
        id,
        'test',
        { key: randomUUID(), revision: current?.revision ?? 0 },
        () => ({ ...(current ?? emptyAlpha('Counter')), ...change(current) }),
      )
    ).record;
  };
  // Record a delivery the way verification does, with separate evidence.
  const verify = async (runId: string, sha: string) => {
    const approvedId = randomUUID();
    const evidenceId = randomUUID();
    await repo.saveProjectDocument(
      id,
      evidenceKey(approvedId, sha, evidenceId),
      0,
      {
        id: evidenceId,
        previous: null,
        proposalId: approvedId,
        runId,
        sha,
        baseline: 'passed',
        checks: [],
        recordedAt: at,
        operator: null,
      },
    );
    await set(() => ({ status: 'proposal' }));
    await set(() => ({
      status: 'running',
      approvedId,
      backlogId: 'backlog-' + runId,
    }));
    await set(() => ({
      status: 'ready',
      finalRunId: runId,
      finalSha: sha,
      evidenceId,
    }));
  };
  const act = async <T>(
    action: (input: { key: string; revision: number }) => Promise<T>,
  ) =>
    action({
      key: randomUUID(),
      revision: (await readAlpha(repo, id))!.revision,
    });
  const revise = () =>
    act((input) => reviseAlpha(repo, id, { ...input, reason: 'Rename' }));
  const decline = () => act((input) => declineAlpha(repo, id, input));
  const verified = async () =>
    lastVerified(repo, id, await readAlpha(repo, id));
  return { repo, id, set, verify, act, revise, decline, verified };
}
const first = { id: 'run-a', sha: 'a'.repeat(40) };
const second = { id: 'run-b', sha: 'b'.repeat(40) };

it('keeps the accepted app as the base while a scope change is pending and after it is declined', async () => {
  const { set, verify, revise, decline, verified } = await delivered();
  expect(await verified()).toBeUndefined();
  await verify(first.id, first.sha);
  await set(() => ({ status: 'accepted' }));
  expect(await verified()).toEqual(first);
  for (let round = 0; round < 2; round++) {
    await revise();
    expect(await verified()).toEqual(first);
    await decline();
    expect(await verified()).toEqual(first);
  }
});

it('moves to a replacement only after it is verified and falls back when it fails', async () => {
  const { set, verify, revise, verified } = await delivered();
  await verify(first.id, first.sha);
  await revise();
  await set(() => ({
    status: 'running',
    approvedId: randomUUID(),
    backlogId: 'backlog-replacement',
  }));
  expect(await verified()).toEqual(first);
  await set(() => ({ status: 'failed', message: 'Checks failed' }));
  expect(await verified()).toEqual(first);
  await revise();
  await verify(second.id, second.sha);
  expect(await verified()).toEqual(second);
});

it('never returns to a delivery whose branch or evidence was withdrawn', async () => {
  const { set, verify, revise, decline, verified } = await delivered();
  await verify(first.id, first.sha);
  await set(() => ({ status: 'failed', message: 'Branch moved' }));
  expect(await verified()).toBeUndefined();
  await revise();
  await decline();
  expect(await verified()).toBeUndefined();
});

it('starts over at a fresh brief and tolerates unreadable history', async () => {
  const { repo, id, verify, act, revise, verified } = await delivered();
  await verify(first.id, first.sha);
  const change = await revise();
  expect(
    await lastVerified(repo, id, { ...change.record, replaces: randomUUID() }),
  ).toBeUndefined();
  await act((input) =>
    freshAlpha(repo, id, { ...input, brief: 'Another idea' }),
  );
  expect(await verified()).toBeUndefined();
});
