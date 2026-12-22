import { join } from 'node:path';
import {
  readFileSync,
  writeFileSync,
  readdirSync,
  copyFileSync,
  chmodSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import process from 'node:process';
import console from 'node:console';
import { setTimeout as delay } from 'node:timers/promises';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { it, expect, vi } from 'vitest';
import { canonicalConfigHash, canonicalConfigJson } from '@agentos/core';
import { revisionHtml } from '../../../apps/control-plane/src/local-system/review.ts';
import {
  requestChange,
  saveMemory,
} from '../../../apps/control-plane/src/application/supervision.ts';
import { ControlPlaneService } from '../../../apps/control-plane/src/application/control-plane-service.ts';
import { buildLocalSetupConfig } from '../../../apps/control-plane/src/application/local-setup-config.ts';
import { NeonDomainRepository } from '../src/persistence/neon-repository.ts';
import * as schema from '../src/persistence/schema.ts';
import { createPostgresWorkflowCheckpointStoreForTest } from '../src/trigger/postgres-checkpoint-store.ts';
import { createPostgresPublicationStoreForTest } from '../src/github/postgres-store.ts';
import { initializeLocalRepository } from '../src/local-git/initialize.ts';
import { createLocalSourceSnapshotIngestor } from '../src/local-git/source-snapshot.ts';
import { createDomainArtifactManifestStore } from '../src/artifacts/manifest.ts';
import { createFilesystemArtifactStorage } from '../src/artifacts/filesystem.ts';
import { createLocalDirectFeatureWorkflowFromEnv } from '../src/local-direct/composition.ts';
import { createLocalDirectDispatcher } from '../src/local-direct/dispatcher.ts';
import { waitForLocalApproval } from '../src/local-direct/project-scheduler.ts';

// Only replace the Neon HTTP client. The SQL stores run against a real,
// private PostgreSQL cluster and retain their state across dispatcher restarts.
const driver = vi.hoisted(() => ({ calls: 0 }));
vi.mock('../src/persistence/neon-repository.ts', async (original) => ({
  ...(await original()),
  createNeonDomainRepositoryFromEnv: () => driver.repo,
}));
vi.mock('../src/trigger/postgres-checkpoint-store.ts', async (original) => ({
  ...(await original()),
  createNeonWorkflowCheckpointStore: () =>
    createPostgresWorkflowCheckpointStoreForTest(driver.sql),
}));
vi.mock('../src/github/postgres-store.ts', async (original) => ({
  ...(await original()),
  createNeonPublicationStore: () =>
    createPostgresPublicationStoreForTest(driver.sql),
}));
vi.mock('../src/codex/client.ts', async (original) => {
  const client = await original();
  return {
    ...client,
    invokeCodex: async (...args) => {
      if (++driver.calls > 6 && process.env.PASSERINE_TRIAL_BIN)
        throw new Error('Live call limit reached');
      const response = await client.invokeCodex(...args);
      console.log('Worker usage', JSON.stringify(response.usage));
      return response;
    },
  };
});
const root = process.env.PASSERINE_TRIAL_DIR;
const live = process.env.PASSERINE_TRIAL_BIN;
const now = () => new Date().toISOString();
const id = (kind, key) =>
  kind + '_' + createHash('sha256').update(key).digest('hex').slice(0, 32);
const git = (dir, ...args) =>
  execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
const secret = () => randomBytes(32).toString('hex');
const keys = () => JSON.stringify([{ keyId: 'local-key', secret: secret() }]);
const labels = ['Orchid', 'Cedar', 'Maple'];
it.skipIf(!root)(
  process.env.PASSERINE_SUPERVISION === '1'
    ? 'reviews, switches workers and compares a new delivery from Home'
    : 'delivers six tasks and recovers a held project',
  async () => {
    const client = postgres({
      host: root,
      user: 'trial',
      database: 'postgres',
      max: 10,
    });
    let dispatch;
    const start = Date.now();
    try {
      for (const file of readdirSync('../../drizzle')
        .filter((n) => n.endsWith('.sql'))
        .sort()) {
        for (const statement of readFileSync(
          join('../../drizzle', file),
          'utf8',
        ).split('--> statement-breakpoint'))
          if (statement.trim()) await client.unsafe(statement);
      }
      const repo = (driver.repo = new NeonDomainRepository(
        drizzle(client, { schema }),
      ));
      driver.sql = { execute: (sql, args) => client.unsafe(sql, [...args]) };
      const fake = join(root, 'fixture.mjs');
      copyFileSync('scripts/trial-cli.mjs', fake);
      chmodSync(fake, 0o700);
      const env = {
        AGENTOS_LOCAL_STATE_DIR: root,
        AGENTOS_LOCAL_WORKSPACES_ROOT: root,
        AGENTOS_CODEX_BIN: live || fake,
        AGENTOS_RUNTIME_OWNERSHIP_SECRET: secret(),
        AGENTOS_RUNTIME_HANDLE_KEY: randomBytes(32).toString('base64url'),
        AGENTOS_TRUSTED_TEST_COMMANDS_JSON: JSON.stringify({
          'node --test': { executable: 'node', arguments: ['--test'] },
        }),
        AGENTOS_VERIFICATION_REGISTRY_HOSTS_JSON: '["registry.npmjs.org"]',
        ARTIFACT_CAPABILITY_KEYS_JSON: keys(),
        GITHUB_PUBLICATION_KEYS_JSON: keys(),
        AGENTOS_TEST_REPORT_KEYS_JSON: keys(),
        DATABASE_URL: 'local-socket',
      };
      const projects = [];
      const service = new ControlPlaneService(
        repo,
        now,
        id,
        { requestStart: async () => {} },
        { resolve: async (c) => git(c.project.localPath, 'rev-parse', 'main') },
        undefined,
        [],
        undefined,
        undefined,
        undefined,
        env,
      );
      const artifacts = createFilesystemArtifactStorage({
        root: join(root, 'artifacts'),
        manifest: createDomainArtifactManifestStore(repo),
      }).store;
      for (const name of labels) {
        const { localPath: path } = await initializeLocalRepository({
          workspacesRoot: root,
          name: name.toLowerCase(),
        });
        writeFileSync(
          join(path, 'index.html'),
          '<html><head><meta name="viewport" content="width=device-width"><style>body{font:20px system-ui;padding:30px}h1{height:70px;margin:0}button{background:navy;color:white;padding:16px}</style></head><body><h1>Ready</h1><button onclick="this.textContent=Number(this.textContent)+1">0</button></body></html>',
        );
        writeFileSync(
          join(path, 'test/page.test.mjs'),
          `import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';const html=readFileSync('index.html','utf8');assert.ok(html.includes('<button'));assert.ok(html.includes('onclick='));`,
        );
        git(path, 'add', '.');
        git(path, 'commit', '-qm', 'Seed counter');
        const head = git(path, 'rev-parse', 'HEAD');
        const config = buildLocalSetupConfig({
          name,
          localPath: path,
          defaultBranch: 'main',
          command: 'node --test',
          modelId: 'codex/chatgpt',
          workflowMicrodollars: 10000000,
          dailyMicrodollars: 30000000,
        });
        expect(config.pipelines.feature.steps.map((s) => s.id).sort()).toEqual([
          'implementation',
          'specification',
          'verification',
        ]);
        const applied = await service.applyConfiguration('setup-' + name, {
          canonicalConfig: canonicalConfigJson(config),
          digest: canonicalConfigHash(config),
          expectedRepositorySha: head,
          expectedDigest: null,
          expectedRevision: null,
        });
        const projectId = applied.projectId;
        const q = await service.createBacklog(name, {
          projectId,
          paused: true,
          title: name + ' counter',
          items: [
            {
              title: 'Name the counter',
              description:
                'In index.html replace Ready with ' +
                name +
                ' counter. Preserve everything else.',
            },
            {
              title: 'Color the button',
              description:
                'In index.html change background:navy to background:coral. Preserve everything else.',
            },
          ],
        });
        const options = {
          modelId: 'codex/chatgpt',
          command: 'node --test',
          configId: (await repo.getLatestConfigRevision(projectId)).id,
          memoryRevision: 0,
          perTaskMicrodollars: 10000000,
          expiresAt: new Date(Date.now() + 3600000).toISOString(),
          checks: q.items.map((item, i) => ({
            itemId: item.id,
            path: 'index.html',
            contains: i ? 'background:coral' : name + ' counter',
          })),
        };
        await service.grantMilestone(q.id, q.revision, options);
        await service.setBacklogStatus(q.id, 'active');
        projects.push({ projectId, path, head, name, q, options });
      }
      const read = async (p) => (await service.listBacklogs(p.projectId))[0];
      const held = projects[0];
      const ingestor = createLocalSourceSnapshotIngestor({
        artifacts,
        workspacesRoot: root,
        resolveBinding: async (runId) => {
          const run = await repo.getRun(runId);
          const p = projects.find((x) => x.projectId === run.projectId);
          return {
            projectId: p.projectId,
            runId,
            localPath: p.path,
            baseBranch: run.input.chain?.baseBranch ?? 'main',
            repositorySha: run.input.chain?.baseCommitSha ?? p.head,
          };
        },
      });
      const state = { held: false, stopping: false, errors: [] };
      const newWorker = async () => {
        const handler = await createLocalDirectFeatureWorkflowFromEnv(env);
        return createLocalDirectDispatcher({
          maxConcurrentProjects: 2,
          handler: {
            async run(payload, execution) {
              const run = await repo.getRun(payload.runId);
              try {
                if (
                  run.projectId === held.projectId &&
                  !(await repo.getProjectDocument(
                    held.projectId,
                    'trial-decision',
                  ))
                ) {
                  await waitForLocalApproval(
                    (signal) =>
                      new Promise((resolve) => {
                        state.held = true;
                        signal.addEventListener('abort', resolve, {
                          once: true,
                        });
                      }),
                  );
                  return;
                }
                await ingestor.ensure(run.id);
                const outcome = await handler.run(payload, execution);
                if (outcome.status !== 'succeeded')
                  throw new Error(
                    JSON.stringify((await repo.getRun(run.id)).error).slice(
                      0,
                      480,
                    ),
                  );
              } catch (e) {
                if (
                  state.stopping &&
                  String(e).includes('cancelled during approval')
                )
                  return;
                if (
                  !live &&
                  run.projectId === held.projectId &&
                  driver.calls === 5 &&
                  (await repo.getRun(run.id)).status === 'failed'
                )
                  return;
                state.errors.push(e);
                console.error('Task failed', run.id, String(e).slice(0, 420));
                throw e;
              }
            },
          },
        });
      };
      dispatch = await newWorker();
      const queue = async (p) => {
        await service.advanceBacklogs(p.projectId);
        const item = (await read(p)).items.find((t) => t.status === 'running');
        if (!item?.runId)
          throw new Error(
            'No run ' + JSON.stringify(await read(p)).slice(0, 320),
          );
        await dispatch.startFeature(item.runId, p.projectId);
        return item.runId;
      };
      const wait = async (p, runId) => {
        for (let i = 0; i < (live ? 4200 : 300); i++) {
          if (state.errors.length) throw state.errors[0];
          const run = await repo.getRun(runId);
          if (run.status === 'succeeded') {
            const sha = run.output.publishedCommitSha;
            expect(git(p.path, 'rev-parse', run.output.publishedBranch)).toBe(
              sha,
            );
            console.log(
              p.name,
              runId,
              run.output.publishedBranch,
              sha,
              Date.now() - start + 'ms',
            );
            return sha;
          }
          if (run.status === 'failed')
            throw new Error(JSON.stringify(run.error).slice(0, 480));
          await delay(100);
        }
        throw new Error('task timeout');
      };
      const deliverFeedback = async (p, runId, parent, expected) => {
        await dispatch.startFeature(runId, p.projectId);
        let approval;
        for (let i = 0; i < 150; i++) {
          if (state.errors.length) throw state.errors[0];
          if ((await repo.getRun(runId)).status === 'waiting') {
            [approval] = await repo.listApprovals(runId, { status: 'pending' });
            if (approval) break;
          }
          await delay(100);
        }
        expect(approval?.scope).toBe('feature-spec-and-dod');
        await service.consumeApproval(
          approval.id,
          'approve',
          'approve-' + runId,
          approval.fingerprint,
        );
        const sha = await wait(p, runId);
        expect(git(p.path, 'rev-parse', sha + '^')).toBe(parent);
        const run = await service.getRun(runId);
        expect(await revisionHtml(repo, run, sha, root)).toContain(expected);
        await service.advanceBacklogs(p.projectId);
        return { run, sha };
      };
      const finish = async (p) => {
        const first = await queue(p);
        const sha = await wait(p, first);
        expect(git(p.path, 'show', sha + ':index.html')).toContain(
          p.name + ' counter',
        );
        const next = await queue(p);
        const final = await wait(p, next);
        expect(git(p.path, 'rev-parse', final + '^')).toBe(sha);
        expect(git(p.path, 'show', final + ':index.html')).toContain(
          'background:coral',
        );
        await service.advanceBacklogs(p.projectId);
        expect((await read(p)).status).toBe('completed');
        if (!live) {
          const projection = await service.getRun(next);
          expect(await revisionHtml(repo, projection, final, root)).toContain(
            'background:coral',
          );
          expect(projection.chain.baseCommitSha).toBe(sha);
          expect(
            projection.steps.some(
              (step) =>
                step.stepKey === 'verification' && step.status === 'succeeded',
            ),
          ).toBe(true);
          if (p === held) {
            const change = (text) =>
              requestChange(service, projection, final, text, 'review-once');
            const { queueId } = await change('Use a larger button.');
            expect((await change('Use a larger button.')).queueId).toBe(
              queueId,
            );
            await expect(
              change('A conflicting request.'),
            ).rejects.toMatchObject({ code: 'feedback_conflict' });
            await saveMemory(repo, p.projectId, 0, 'Large type.');
            await expect(
              saveMemory(repo, p.projectId, 0, 'Small type.'),
            ).rejects.toMatchObject({ code: 'stale_memory' });
            await service.setBacklogStatus(queueId, 'active');
            await service.advanceBacklogs(p.projectId);
            const review = (await service.listBacklogs(p.projectId)).find(
              (q) => q.id === queueId,
            );
            const feedback = await repo.getRun(review.items[0].runId);
            expect(feedback.input).toMatchObject({
              chain: { baseRunId: next, baseCommitSha: final },
              projectMemory: 'Large type.',
            });
            expect(feedback.input.delegation).toBeUndefined();
            const third = await deliverFeedback(
              p,
              feedback.id,
              final,
              'padding:32px',
            );
            const secondRequest = await requestChange(
              service,
              third.run,
              third.sha,
              'Use rounded button corners.',
              'review-twice',
            );
            const resume = async () => {
              await service.setBacklogStatus(secondRequest.queueId, 'active');
              await service.advanceBacklogs(p.projectId);
              return (await service.listBacklogs(p.projectId)).find(
                (q) => q.id === secondRequest.queueId,
              );
            };
            expect(await resume()).toMatchObject({
              status: 'paused',
              pausedReason: 'chain_too_deep',
            });
            expect(git(p.path, 'rev-parse', 'HEAD')).toBe(p.head);
            // Simulate the owner's merge in this disposable repository only.
            git(p.path, 'merge', '--ff-only', third.sha);
            const fourth = (await resume()).items[0];
            expect(fourth.status).toBe('running');
            await deliverFeedback(
              p,
              fourth.runId,
              third.sha,
              'border-radius:24px',
            );
            expect(git(p.path, 'rev-parse', 'HEAD')).toBe(third.sha);
          }
        }
        if (live || p !== held)
          expect(git(p.path, 'rev-parse', 'HEAD')).toBe(p.head);
        expect(git(p.path, 'status', '--porcelain')).toBe('');
        expect(
          git(p.path, 'branch', '--list', 'agentos/*').split('\n'),
        ).toHaveLength(!live && p === held ? 4 : 2);
      };
      if (!live && process.env.PASSERINE_SUPERVISION === '1') {
        const project = projects[1];
        for (const other of [held, projects[2]])
          await service.setBacklogStatus(other.q.id, 'paused');
        await finish(project);
        await dispatch.settled();
        const origin = await repo.getRun((await read(project)).items[1].runId);
        const { superviseTrial } = await import('./supervision.mjs');
        await superviseTrial({
          root,
          env,
          repo,
          project,
          origin,
          git,
          otherProject: held.projectId,
        });
        return;
      }
      await queue(held);
      await Promise.all(projects.slice(1).map(finish));
      expect(state.held).toBe(true);
      expect((await read(held)).items[1].status).toBe('pending');
      state.stopping = true;
      await dispatch.close();
      state.stopping = false;
      const resumed = Date.now();
      await repo.saveProjectDocument(
        held.projectId,
        'trial-decision',
        0,
        'continue',
      );
      dispatch = await newWorker();
      if (!live) {
        const failedRun = await queue(held);
        await dispatch.settled();
        expect((await repo.getRun(failedRun)).status).toBe('failed');
        expect(git(held.path, 'branch', '--list', 'agentos/*')).toBe('');
        await service.advanceBacklogs(held.projectId);
        const failed = await read(held);
        expect(failed.status).toBe('paused');
        await service.changeBacklog(
          failed.id,
          failed.items[0].id,
          failed.revision,
          { action: 'retry' },
        );
        const retry = await service.setBacklogStatus(failed.id, 'paused');
        await service.grantMilestone(retry.id, retry.revision, held.options);
        await service.setBacklogStatus(retry.id, 'active');
        writeFileSync(join(root, 'fixed'), 'retry');
      }
      await finish(held);
      expect((await read(held)).items[0].attempts).toHaveLength(live ? 1 : 2);
      await dispatch.settled();
      const usage = await Promise.all(
        (await repo.listRuns({ limit: 20 })).map((r) => repo.listUsage(r.id)),
      );
      expect(driver.calls).toBe(live ? 6 : 11);
      console.log(
        'Trial complete',
        JSON.stringify({
          mode: live ? 'subscription' : 'fixture',
          calls: driver.calls,
          seconds: (Date.now() - start) / 1000,
          heldSeconds: (resumed - start) / 1000,
          usage: usage.flat().map((r) => [r.inputTokens, r.outputTokens]),
        }),
      );
    } finally {
      await dispatch?.close();
      await client.end({ timeout: 2 });
    }
  },
  1200000,
);
