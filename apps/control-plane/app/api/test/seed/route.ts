import {
  demoEnabled,
  reviewSample,
} from '../../../../src/local-system/review-sample';
import {
  alphaChange,
  emptyAlpha,
  readAlpha,
} from '../../../../src/application/alpha-plans';
import { NextResponse } from 'next/server';
import { isoTimestamp, persistenceId } from '@agentos/core';

import { repositoryFromEnv } from '../../../../src/persistence/repository-factory';
import { approvalArtifactStoreFromEnv } from '../../../../src/application/runtime';
import { requireApiAuthentication } from '../../../../src/http/authenticated';

export async function POST(request: Request): Promise<Response> {
  if (
    process.env.NODE_ENV === 'production' ||
    process.env.AGENTOS_E2E_SEED !== 'enabled'
  ) {
    return NextResponse.json(
      { error: { code: 'not_found', message: 'not found' } },
      { status: 404 },
    );
  }
  requireApiAuthentication(request);
  const repository = repositoryFromEnv();
  const at = isoTimestamp('2026-08-17T12:00:00.000Z');
  const projectId = persistenceId('project', 'e2e-project');
  const runId = persistenceId('run', 'e2e-run');
  if (!(await repository.getProject(projectId)))
    await repository.createProject({
      id: projectId,
      name: 'E2E Project',
      createdAt: at,
      updatedAt: at,
    });
  if (!(await repository.getRun(runId)))
    await repository.createRun({
      id: runId,
      projectId,
      pipeline: 'feature',
      status: 'waiting',
      input: {
        title: 'Approval inbox monitoring',
        provenance: {
          repositorySha: 'a'.repeat(40),
          configDigest: 'cfg',
          modelDigest: 'model',
          promptDigest: 'prompt',
          environmentDigest: 'env',
          policyDigest: 'policy',
        },
      },
      createdAt: at,
      updatedAt: at,
    });
  const approvalId = persistenceId('approval', 'e2e-approval');
  if (!(await repository.getApproval(approvalId)))
    await repository.createApproval({
      id: approvalId,
      runId,
      scope: 'Merge pull request #42',
      fingerprint: 'scope_hash_42',
      status: 'pending',
      createdAt: at,
      // The approval must be consumable against the server's real clock, so
      // its expiry is relative; a fixed future date is a calendar time bomb.
      expiresAt: isoTimestamp(
        new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      ),
    });
  // A spec/DoD approval with its artifacts, so the inbox demo shows the
  // decision the operator actually makes: the frozen acceptance tests that
  // will gate the run. Without the artifact bodies the summary degrades to a
  // bare approval and the acceptance block never renders.
  const specRunId = persistenceId('run', 'e2e-spec-run');
  const specApprovalId = persistenceId('approval', 'e2e-spec-approval');
  if (!(await repository.getRun(specRunId)))
    await repository.createRun({
      id: specRunId,
      projectId,
      pipeline: 'feature',
      status: 'waiting',
      input: {
        title: 'Deep-copy the todo store',
        provenance: {
          repositorySha: 'b'.repeat(40),
          configDigest: 'cfg',
          modelDigest: 'model',
          promptDigest: 'prompt',
          environmentDigest: 'env',
          policyDigest: 'policy',
        },
      },
      createdAt: at,
      updatedAt: at,
    });
  const artifacts = approvalArtifactStoreFromEnv();
  if (artifacts !== undefined) {
    const scope = {
      projectId,
      runId: specRunId,
      stepId: 'specification',
    } as const;
    const existing = await artifacts.list({ scope, limit: 10 });
    const put = async (artifactId: string, body: unknown) => {
      if (existing.items.some((item) => item.artifactId === artifactId)) return;
      await artifacts.put({
        scope,
        artifactId,
        version: 1,
        bytes: new TextEncoder().encode(JSON.stringify(body)),
        mediaType: 'application/json',
        retentionClass: 'working',
      });
    };
    await put('specification', {
      version: 'feature-spec-v1',
      title: 'Deep-copy the todo store',
      requirements: [
        'add(title) returns a todo the caller can mutate without changing the store',
        'list() returns copies, not the stored objects',
      ],
    });
    await put('dod', {
      version: 'definition-of-done-v2',
      criteria: [
        {
          id: 'list-deep-copy',
          description:
            'Mutating a todo returned by list() does not change the store',
          verifier: 'test-report',
        },
      ],
      acceptanceTests: [
        {
          path: 'test/acceptance/list-deep-copy.test.mjs',
          mode: '100644',
          content: [
            "import test from 'node:test';",
            "import assert from 'node:assert/strict';",
            "import { createTodoStore } from '../../src/todo-store.mjs';",
            '',
            "test('mutating a todo returned by list() does not change the store', () => {",
            '  const store = createTodoStore();',
            "  store.add('write the spec');",
            "  store.list()[0].title = 'mutated';",
            "  assert.equal(store.list()[0].title, 'write the spec');",
            '});',
            '',
          ].join('\n'),
        },
      ],
    });
  }
  if (!(await repository.getApproval(specApprovalId)))
    await repository.createApproval({
      id: specApprovalId,
      runId: specRunId,
      scope: 'feature-spec-and-dod',
      fingerprint: 'scope_hash_spec_dod',
      status: 'pending',
      createdAt: at,
      expiresAt: isoTimestamp(
        new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      ),
    });
  // A chained pair, so the run page's "Builds on" section has something to
  // show: a succeeded run that recorded where it published, and a run
  // started on top of it.
  const chainBaseId = persistenceId('run', 'e2e-chain-base');
  const chainedId = persistenceId('run', 'e2e-chain-next');
  const basePublication = {
    publishedBranch: 'agentos/run-e2e-chain-base-1f4a9c22',
    publishedCommitSha: 'd4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f607',
  };
  if (!(await repository.getRun(chainBaseId)))
    await repository.createRun({
      id: chainBaseId,
      projectId,
      pipeline: 'feature',
      status: 'succeeded',
      input: { title: 'Add the todo store', description: 'The first feature.' },
      output: {
        status: 'succeeded',
        localBranch: basePublication.publishedBranch,
        localRepositoryUrl: 'file:///workspaces/todo-app-02',
        ...basePublication,
      },
      createdAt: at,
      updatedAt: at,
      completedAt: at,
    });
  if (!(await repository.getRun(chainedId)))
    await repository.createRun({
      id: chainedId,
      projectId,
      pipeline: 'feature',
      // Waiting on its spec/DoD approval: the state a backlog spends most of
      // its life in, and the one the page has to name properly.
      status: 'waiting',
      input: {
        title: 'List todos by due date',
        description: 'Builds on the todo store.',
        chain: {
          baseRunId: 'e2e-chain-base',
          baseBranch: basePublication.publishedBranch,
          baseCommitSha: basePublication.publishedCommitSha,
        },
      },
      createdAt: at,
      updatedAt: at,
    });
  // A run that succeeded without recording where it published: a draft-PR
  // publisher that reported no commit. Nothing can chain onto it, and the
  // run page has to say so rather than hiding the action.
  const unpublishedId = persistenceId('run', 'e2e-unpublished');
  if (!(await repository.getRun(unpublishedId)))
    await repository.createRun({
      id: unpublishedId,
      projectId,
      pipeline: 'feature',
      status: 'succeeded',
      input: {
        title: 'Rename the status route',
        description: 'Published as a draft PR with no commit reported.',
      },
      output: {
        status: 'succeeded',
        draftPullRequestUrl: 'https://github.test/pr/42',
      },
      createdAt: at,
      updatedAt: at,
      completedAt: at,
    });

  // A backlog mid-flight: one item published, one running, two waiting.
  const backlogId = persistenceId('backlog', 'e2e-backlog');
  if (!(await repository.getBacklog(backlogId))) {
    await repository.createBacklog({
      id: backlogId,
      projectId,
      title: 'Todo app, end to end',
      status: 'active',
      createdAt: at,
      updatedAt: at,
    });
    const items = [
      ['Add the todo store', 'succeeded', 'e2e-chain-base'],
      ['List todos by due date', 'running', 'e2e-chain-next'],
      ['Filter completed todos', 'pending', undefined],
      ['Persist to disk', 'pending', undefined],
    ] as const;
    for (const [index, [title, status, runId]] of items.entries()) {
      await repository.createBacklogItemIdempotently({
        id: persistenceId(
          'backlogItem',
          `e2e-backlog-item-${String(index + 1)}`,
        ),
        backlogId,
        ordinal: index + 1,
        title,
        description: `${title}.`,
        status,
        ...(runId === undefined ? {} : { runId }),
        createdAt: at,
        updatedAt: at,
      });
    }
  }
  // Opt in so the normal fixture keeps its single project. Creation order and
  // updated order differ, and two share a day, so the list order is checkable.
  if (new URL(request.url).searchParams.get('projects') === '1') {
    const samples = [
      ['recipe-box', 'Recipe box', '2026-08-18T12:00Z', '2026-11-12T10:00Z'],
      ['trail-map', 'Trail map', '2026-08-19T12:00Z', '2026-12-22T09:00Z'],
      [
        'reading-list',
        'Reading list',
        '2026-08-20T12:00Z',
        '2026-09-30T10:00Z',
      ],
      ['focus-timer', 'Focus timer', '2026-08-21T12:00Z', '2026-12-22T16:00Z'],
    ] as const;
    for (const [slug, name, createdAt, updatedAt] of samples) {
      const id = persistenceId('project', `e2e-${slug}`);
      if (!(await repository.getProject(id)))
        await repository.createProject({
          id,
          name,
          createdAt: isoTimestamp(new Date(createdAt).toISOString()),
          updatedAt: isoTimestamp(new Date(updatedAt).toISOString()),
        });
    }
  }
  // Opt in so the additional failed run doesn't change dashboard counts
  // in the normal scaffold fixture.
  if (new URL(request.url).searchParams.get('recovery') === '1') {
    const failedId = persistenceId('run', 'e2e-failed-export');
    const queueId = persistenceId('backlog', 'e2e-recovery');
    const task = {
      title: 'Export completed todos',
      description: 'Download a CSV with one row for each completed todo.',
    };
    if (!(await repository.getRun(failedId)))
      await repository.createRun({
        id: failedId,
        projectId,
        pipeline: 'feature',
        status: 'failed',
        input: task,
        createdAt: at,
        updatedAt: at,
        completedAt: at,
      });
    if (!(await repository.getBacklog(queueId))) {
      await repository.createBacklog({
        id: queueId,
        projectId,
        title: 'CSV export',
        status: 'paused',
        pausedReason: 'item_run_failed',
        createdAt: at,
        updatedAt: at,
      });
      await repository.createBacklogItemIdempotently({
        ...task,
        id: persistenceId('backlogItem', 'e2e-recovery-item'),
        backlogId: queueId,
        ordinal: 1,
        runId: failedId,
        attempts: [failedId],
        status: 'failed',
        createdAt: at,
        updatedAt: at,
      });
    }
  }
  if (
    demoEnabled() &&
    new URL(request.url).searchParams.get('review') === '1'
  ) {
    for (const current of [false, true]) {
      const sample = reviewSample(current);
      const id = persistenceId('run', sample.id);
      const date = isoTimestamp(
        new Date(Date.now() - (current ? 0 : 86400000)).toISOString(),
      );
      const branch = 'agentos/' + sample.id;
      const previous = reviewSample(false);
      if (!(await repository.getRun(id)))
        await repository.createRun({
          id,
          projectId,
          pipeline: 'feature',
          status: 'succeeded',
          input: {
            title: current
              ? 'Show progress toward five sessions'
              : 'Log a focus session',
            description:
              'Select Add a session and check that the count increases.',
            ...(current
              ? {
                  chain: {
                    baseRunId: previous.id,
                    baseBranch: 'agentos/' + previous.id,
                    baseCommitSha: previous.sha,
                  },
                }
              : {}),
          },
          output: {
            status: 'succeeded',
            publishedBranch: branch,
            publishedCommitSha: sample.sha,
          },
          createdAt: date,
          updatedAt: date,
          completedAt: date,
        });
    }
  }
  if (
    demoEnabled() &&
    new URL(request.url).searchParams.get('question') === '1'
  ) {
    const previous = await readAlpha(repository, projectId);
    if (!previous || previous.status === 'discarded')
      await alphaChange(
        repository,
        projectId,
        'sample',
        {
          revision: previous?.revision ?? 0,
          key: 'question-' + (previous?.revision ?? 0),
        },
        () => ({
          ...emptyAlpha(
            'Make a quick puzzle game with a different combination of rules each round.',
          ),
          status: 'question',
          answers: [
            { question: 'What wins the round?', answer: 'Reach 100 points.' },
          ],
          question: {
            question: 'How should players earn 100 points?',
            impact:
              'The scoring rule sets the pace of each round and shapes which moves players can make.',
            options: [
              {
                title: 'Clear groups of tiles',
                answer:
                  'Tap matching tiles to clear them. Larger groups earn more points.',
              },
              {
                title: 'Build a path',
                answer:
                  'Connect tiles from edge to edge and earn a bonus for every bend.',
              },
              {
                title: 'Race the clock',
                answer:
                  'Catch moving targets before they disappear and chain hits for extra points.',
              },
            ],
          },
        }),
      );
  }
  const messageId = persistenceId('inboxMessage', 'e2e-message');
  if (!(await repository.getInboxMessage(messageId)))
    await repository.createInboxMessage({
      id: messageId,
      runId,
      status: 'pending',
      body: {
        question: 'Which deployment window should we use?',
        options: ['Tuesday morning', 'Thursday afternoon', 'Saturday evening'],
      },
      createdAt: at,
    });
  return NextResponse.json({ ok: true });
}
