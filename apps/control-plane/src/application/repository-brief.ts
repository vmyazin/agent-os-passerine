import { randomUUID } from 'node:crypto';
import { draftRepositoryBrief, planningFailure } from '@agentos/adapters';
import {
  isSubscriptionModel,
  parseAgentOsConfig,
  type DomainRepository,
  type ProjectId,
  type ProjectSource,
} from '@agentos/core';
import { planningOptions, planningProfile } from './alpha-agent';
import {
  alphaChange,
  alphaConflict,
  awaitingBrief,
  emptyAlpha,
  readAlpha,
  type AlphaDraft,
} from './alpha-plans';
import type { RunModelSettingsProjection } from './control-plane-service';
import { subscriptionEnvironment } from './local-subscriptions';
import { assertDeliverablePage } from '../local-system/page-resources';

export function briefAgents(
  models: RunModelSettingsProjection,
  profile = planningProfile(),
) {
  return planningOptions(models, profile, 0)
    .agents.filter((a) => a.available)
    .map(({ label, request }) => ({
      label,
      modelId: request.modelId,
      billing: request.billing,
    }));
}

export async function extractRepositoryBrief(
  repo: DomainRepository,
  id: ProjectId,
  input: {
    key: string;
    revision: number;
    modelId: string;
    billing: 'subscription' | 'metered';
    branch: string;
    expectedSha?: string | undefined;
  },
  models: RunModelSettingsProjection,
  read: (
    source: ProjectSource,
    expectedSha?: string,
  ) => Promise<{
    headSha: string;
    files: { path: string; text: string }[];
    page?: string | null;
  }>,
  draft = draftRepositoryBrief,
) {
  const [source, current, config] = await Promise.all([
    repo.getProjectSource(id),
    readAlpha(repo, id),
    repo.getLatestConfigRevision(id),
  ]);
  if (!source || source.defaultBranch !== input.branch)
    alphaConflict(
      'The imported branch changed. Refresh the project before drafting.',
    );
  if (current?.status === 'drafting' && !awaitingBrief(current))
    alphaConflict(
      'An agent is already drafting this brief. Refresh to see the result.',
    );
  if (!awaitingBrief(current) || (current?.revision ?? 0) !== input.revision)
    alphaConflict('This project already has a brief. Refresh to review it.');
  const agent = briefAgents(
    models,
    planningProfile(config && parseAgentOsConfig(config.config)),
  ).find((a) => a.modelId === input.modelId && a.billing === input.billing);
  if (!agent)
    alphaConflict(
      'The selected agent is unavailable or changed. Check Settings before drafting.',
    );
  const { headSha, files, page } = await read(source, input.expectedSha).catch(
    () =>
      alphaConflict(
        'Could not read the selected revision. Check the branch and try again or enter your own brief.',
      ),
  );
  assertDeliverablePage(page ?? null);
  if (!files.length)
    alphaConflict(
      'No suitable committed documentation or source files were found. Enter your own brief.',
    );
  // Reserve the revision before spending a request. Every tab then sees the
  // same pending draft, and a replay or a second click cannot send another.
  const { record, changed } = await alphaChange(
    repo,
    id,
    'extract',
    input,
    (previous) => ({
      ...emptyAlpha(''),
      status: 'drafting',
      plannerModelId: agent.modelId,
      calls: (previous?.status === 'drafting' ? previous.calls : 0) + 1,
    }),
  );
  if (!changed) return;
  let result: AlphaDraft;
  try {
    const { brief, usage } = await draft(
      {
        modelId: agent.modelId,
        environment: subscriptionEnvironment(process.env),
        repository: repo,
      },
      files,
      AbortSignal.timeout(125000),
    );
    // Keep file contents out of storage.
    result = {
      ...record,
      status: 'draft',
      brief,
      briefOrigin: {
        sha: headSha,
        paths: files.map((file) => file.path),
        modelId: agent.modelId,
        edited: false,
      },
      usage,
    };
  } catch (error) {
    result = {
      ...record,
      message:
        planningFailure(error, agent.label.split(' · ')[0]!) +
        (isSubscriptionModel(agent.modelId)
          ? ' Drafting again uses another subscription request.'
          : ' Drafting again may incur another charge.'),
    };
  }
  // A manual brief saved while the agent was working wins this revision.
  await alphaChange(
    repo,
    id,
    'extracted',
    { key: randomUUID(), revision: record.revision },
    () => result,
  );
}
