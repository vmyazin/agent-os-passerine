import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { z } from 'zod';
import {
  alphaCheckSchema,
  alphaDiscoverySchema,
  alphaDiscoveryKey,
  alphaEvidenceSchema,
  alphaOutcome,
  evidenceKey,
  parseAgentOsConfig,
  parseAlphaPlan,
  persistenceId,
  type AlphaEvidence,
  type AlphaRecord,
  type DomainRepository,
  type ProjectId,
} from '@agentos/core';
import {
  alphaCheckout,
  runGit,
  assertContainedRepository,
} from '@agentos/adapters';
import { reviewRevision } from '../local-system/review';
import { assertDeliverablePage } from '../local-system/page-resources';
import { alphaChange, alphaConflict, readAlpha } from './alpha-plans';
import { settlePause } from './alpha-activation';
import { verifiedParent } from './alpha-source';
import { runLocalBaseline } from './local-baseline';
import {
  ServiceError,
  type ControlPlaneService,
} from './control-plane-service';

export async function readEvidence(
  repo: DomainRepository,
  id: ProjectId,
  record: AlphaRecord,
) {
  const { approvedId, finalSha, evidenceId, finalRunId } = record;
  if (!approvedId || !finalSha || !evidenceId) return null;
  const doc = await repo.getProjectDocument(
    id,
    evidenceKey(approvedId, finalSha, evidenceId),
  );
  const parsed = alphaEvidenceSchema.safeParse(doc?.data);
  if (
    doc?.revision !== 1 ||
    !parsed.success ||
    parsed.data.id !== evidenceId ||
    parsed.data.proposalId !== approvedId ||
    parsed.data.sha !== finalSha ||
    parsed.data.runId !== finalRunId
  )
    return null;
  return parsed.data;
}

async function currentDelivery(
  repo: DomainRepository,
  id: ProjectId,
  record: AlphaRecord,
) {
  const parent = await verifiedParent(repo, id, record);
  const cfg = await repo.getLatestConfigRevision(id);
  const root = process.env.AGENTOS_LOCAL_WORKSPACES_ROOT?.trim();
  if (
    !parent ||
    !root ||
    !cfg ||
    !record.source ||
    !record.plan ||
    !record.approvedId ||
    cfg.id !== record.source.configId
  )
    alphaConflict(
      'Review the pinned configuration and publication before continuing.',
    );
  const localPath = parseAgentOsConfig(cfg.config).project.localPath;
  if (
    !localPath ||
    (await assertContainedRepository(localPath, root)) !== localPath ||
    (await runGit(localPath, ['rev-parse', 'refs/heads/' + parent.branch])) !==
      parent.sha ||
    (await runGit(localPath, ['merge-base', record.source.sha, parent.sha])) !==
      record.source.sha ||
    (record.finalSha && record.finalSha !== parent.sha)
  )
    alphaConflict('The published branch no longer matches this alpha.');
  return { parent, root, localPath };
}

export function checkJourneys(
  html: string,
  journeys: NonNullable<AlphaRecord['plan']>['journeys'],
) {
  return new Promise<AlphaEvidence['checks']>((ok, fail) => {
    const child = execFile(
      process.execPath,
      [
        resolve(
          /* turbopackIgnore: true */ process.cwd(),
          '../../scripts/verify-alpha.mjs',
        ),
      ],
      {
        timeout: 45000,
        killSignal: 'SIGKILL',
        maxBuffer: 500000,
        env: {
          NODE_ENV: process.env.NODE_ENV,
          HOME: process.env.HOME,
          PATH: process.env.PATH,
          TMPDIR: process.env.TMPDIR,
          PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH,
        },
      },
      (err, out) => {
        if (err) return fail(err);
        try {
          ok(z.array(alphaCheckSchema).parse(JSON.parse(out)));
        } catch (error) {
          fail(error);
        }
      },
    );
    child.stdin?.on('error', fail);
    child.stdin?.end(JSON.stringify({ html, journeys }));
  });
}

async function attach(
  repo: DomainRepository,
  id: ProjectId,
  current: AlphaRecord,
  evidence: AlphaEvidence,
) {
  const { sha, runId, proposalId } = evidence;
  if (!current.plan || current.approvedId !== proposalId)
    alphaConflict('Proposal changed.');
  const status = alphaOutcome(
    evidence,
    proposalId,
    sha,
    current.plan.journeys.map((j) => j.id),
  );
  if (
    !(await repo.saveProjectDocument(
      id,
      evidenceKey(proposalId, sha, evidence.id),
      0,
      evidence,
    ))
  )
    alphaConflict('Duplicate evidence.');
  return {
    ...current,
    status,
    finalSha: sha,
    finalRunId: runId,
    evidenceId: evidence.id,
    message:
      status === 'failed'
        ? 'Required checks failed. Review the observations and request a change.'
        : null,
  };
}

const stages = {
  delivery:
    'The delivered branch or commit could not be read. Check that it still exists in the local repository.',
  baseline:
    'The approved test command could not run in the local sandbox. Check the local setup.',
  journeys:
    'The planned checks did not finish in sandboxed Chromium. Check the Playwright Chromium installation.',
  screenshots: 'The screenshots could not be captured or saved.',
  evidence: 'The results could not be saved.',
};
// These messages are written for the owner. Any other error can carry a path,
// command output or page content, so only its stage is reported.
const explained = new Set([
  'alpha_conflict',
  'page_needs_files',
  'static_preview_unavailable',
  'capture_failed',
  'capture_busy',
]);
export function verificationFailure(
  error: unknown,
  stage: keyof typeof stages,
) {
  const known = error instanceof ServiceError && explained.has(error.code);
  return [
    'Verification could not finish.',
    known ? error.message : stages[stage],
    known && error.code === 'page_needs_files'
      ? // A scope change would start from this same page and be refused.
        'Retrying this revision gives the same result. Start a fresh brief to build again from the default branch.'
      : 'Then retry verification.',
  ].join(' ');
}

let active = false;
export async function verifyAlpha(
  repo: DomainRepository,
  service: ControlPlaneService,
  id: ProjectId,
) {
  const current = await readAlpha(repo, id);
  if (!current) return;
  if (current.status === 'ready' || current.status === 'manual') {
    try {
      await currentDelivery(repo, id, current);
      if (!(await readEvidence(repo, id, current)))
        alphaConflict('Missing evidence.');
    } catch {
      await alphaChange(
        repo,
        id,
        'stale',
        { key: randomUUID(), revision: current.revision },
        () => ({
          ...current,
          status: 'failed',
          message:
            'The verified revision or its evidence is unavailable. Check the branch and configuration before retrying verification.',
        }),
      );
    }
    return;
  }
  if (current.status === 'paused') {
    await settlePause(repo, id, current);
    return;
  }
  if (
    !current.backlogId ||
    !current.plan ||
    !current.source ||
    !current.approvedId ||
    active
  )
    return;
  if (current.status === 'verifying') {
    if (Date.now() - Date.parse(current.updatedAt) < 180000) return;
  } else if (current.status !== 'running') return;
  const queue = await repo.getBacklog(
    persistenceId('backlog', current.backlogId),
  );
  if (!queue || queue.projectId !== id) return;
  if (queue.status === 'paused') {
    const failed = (await repo.listBacklogItems(queue.id, { limit: 100 })).find(
      (item) => item.status === 'failed',
    );
    const report = failed?.runId
      ? await repo.getProjectDocument(id, alphaDiscoveryKey(failed.runId))
      : null;
    const discovery =
      report?.revision === 1
        ? alphaDiscoverySchema.safeParse(report.data).data
        : undefined;
    const milestone = current.plan.milestones.find(
      (m) =>
        m.id === current.plan?.tasks[(failed?.ordinal ?? 0) - 1]?.milestoneId,
    );

    await alphaChange(
      repo,
      id,
      'held',
      { key: randomUUID(), revision: current.revision },
      () => ({
        ...current,
        status: 'paused',
        ...(discovery ? { discovery } : {}),
        message: discovery
          ? `Worker discovery · ${milestone?.title ?? failed?.title}. ${discovery.reason}`
          : queue.pausedReason === 'subscription_capacity'
            ? 'Daily capacity changed. No new attempt started. Request a smaller scope or replan after midnight UTC.'
            : queue.pausedReason === 'chain_too_deep'
              ? 'Merge the last delivery locally before requesting a new plan.'
              : queue.pausedReason === 'delegation_changed'
                ? 'The grant changed or expired. Review the completed work and request a fresh plan.'
                : 'Delivery paused. Review the last task and request a scope change to authorize another attempt.',
      }),
    );
    await settlePause(repo, id, current);
    return;
  }
  if (queue.status !== 'completed') return;
  const { plan, source, approvedId } = current;
  if (active) return;
  active = true;
  try {
    const { record } = await alphaChange(
      repo,
      id,
      'verify',
      { key: randomUUID(), revision: current.revision },
      () => ({ ...current, status: 'verifying' }),
    );
    let stage: keyof typeof stages = 'delivery';
    try {
      const items = await repo.listBacklogItems(queue.id, { limit: 100 });
      if (
        items.length !== plan.tasks.length ||
        items.some((i) => i.status !== 'succeeded' || !i.runId)
      )
        alphaConflict('Not every planned task has a published result.');
      const { parent, root, localPath } = await currentDelivery(
        repo,
        id,
        record,
      );
      const { files, html } = await alphaCheckout({
        projectId: id,
        root,
        localPath,
        branch: parent.branch,
        sha: parent.sha,
      });
      if (!html)
        alphaConflict('The delivered revision has no root index.html.');
      assertDeliverablePage(html);
      stage = 'baseline';
      const baseline = await runLocalBaseline(files, source.command);
      stage = 'journeys';
      const checks = await checkJourneys(
        html,
        parseAlphaPlan(plan, source.available).journeys,
      );
      stage = 'screenshots';
      const run = await service.getRun(parent.runId);
      await reviewRevision(
        repo,
        run,
        { runId: run.id, sha: parent.sha, actions: [] },
        root,
      );
      stage = 'delivery';
      const confirmed = await currentDelivery(repo, id, record);
      if (confirmed.parent.sha !== parent.sha)
        alphaConflict('The delivered revision changed during the checks.');
      stage = 'evidence';
      const evidence = {
        id: randomUUID(),
        proposalId: approvedId,
        previous: null,
        runId: parent.runId,
        sha: parent.sha,
        baseline,
        checks,
        recordedAt: new Date().toISOString(),
        operator: null,
      };
      await alphaChange(
        repo,
        id,
        'verified',
        { key: randomUUID(), revision: record.revision },
        () => attach(repo, id, record, evidence),
      );
    } catch (error) {
      await alphaChange(
        repo,
        id,
        'failed',
        { key: randomUUID(), revision: record.revision },
        () => ({
          ...record,
          status: 'failed',
          message: verificationFailure(error, stage),
        }),
      );
    }
  } finally {
    active = false;
  }
}
export async function reviewAlpha(
  repo: DomainRepository,
  id: ProjectId,
  input: {
    revision: number;
    key: string;
    action: 'accept' | 'recheck' | 'observe';
    sha?: string;
    journeyId?: string;
    passed?: boolean;
    observed?: string;
  },
  operator: string,
) {
  return alphaChange(repo, id, input.action, input, async (current) => {
    if (!current?.plan || !current.approvedId)
      alphaConflict('No approved plan.');
    if (input.action === 'recheck') {
      if (current.status !== 'failed')
        alphaConflict('Only failed verification can be repeated.');
      return {
        ...current,
        status: 'running',
        message: 'Awaiting verification.',
      };
    }
    if (input.sha !== current.finalSha)
      alphaConflict('Refresh the delivered revision.');
    await currentDelivery(repo, id, current);
    const evidence = await readEvidence(repo, id, current);
    if (!evidence) alphaConflict('No verification evidence.');
    if (input.action === 'accept') {
      if (
        current.status !== 'ready' ||
        alphaOutcome(
          evidence,
          current.approvedId,
          input.sha,
          current.plan.journeys.map((j) => j.id),
        ) !== 'ready'
      )
        alphaConflict('Unresolved checks prevent acceptance.');
      return {
        ...current,
        status: 'accepted',
        message:
          'Accepted by ' + operator + '. Merge and deployment remain separate.',
      };
    }
    const target = evidence.checks.find((c) => c.id === input.journeyId);
    if (
      current.status !== 'manual' ||
      target?.kind !== 'manual' ||
      target.passed !== null ||
      typeof input.passed !== 'boolean' ||
      !input.observed
    )
      alphaConflict('That check cannot be recorded manually.');
    return attach(repo, id, current, {
      ...evidence,
      id: randomUUID(),
      previous: evidence.id,
      operator,
      recordedAt: new Date().toISOString(),
      checks: evidence.checks.map((c) =>
        c === target
          ? { ...c, passed: input.passed!, observed: input.observed! }
          : c,
      ),
    });
  });
}
