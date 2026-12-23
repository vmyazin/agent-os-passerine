import { draftRepositoryBrief, planningFailure } from '@agentos/adapters';
import {
  parseAgentOsConfig,
  type DomainRepository,
  type ProjectId,
  type ProjectSource,
} from '@agentos/core';
import { planningOptions, planningProfile } from './alpha-agent';
import {
  alphaChange,
  alphaConflict,
  emptyAlpha,
  readAlpha,
} from './alpha-plans';
import type { RunModelSettingsProjection } from './control-plane-service';
import { subscriptionEnvironment } from './local-subscriptions';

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
  ) => Promise<{ headSha: string; files: { path: string; text: string }[] }>,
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
  if (
    (current && current.status !== 'discarded') ||
    (current?.revision ?? 0) !== input.revision
  )
    alphaConflict('This project already has a brief. Refresh to review it.');
  const agent = briefAgents(
    models,
    planningProfile(config && parseAgentOsConfig(config.config)),
  ).find((a) => a.modelId === input.modelId && a.billing === input.billing);
  if (!agent)
    alphaConflict(
      'The selected agent is unavailable or changed. Check Settings before drafting.',
    );
  const { headSha, files } = await read(source, input.expectedSha).catch(() =>
    alphaConflict(
      'Could not read the selected revision. Check the branch and try again or enter your own brief.',
    ),
  );
  if (!files.length)
    alphaConflict(
      'No suitable committed documentation or source files were found. Enter your own brief.',
    );
  // A replay must not spend another request. Keep file contents out of storage.
  const first = await repo.saveProjectDocument(
    id,
    'brief:request:' + input.key,
    0,
    { modelId: agent.modelId, sha: headSha },
  );
  if (!first)
    alphaConflict('Drafting was already requested. Refresh to see the result.');
  const { brief, usage } = await draft(
    {
      modelId: agent.modelId,
      environment: subscriptionEnvironment(process.env),
      repository: repo,
    },
    files,
    AbortSignal.timeout(125000),
  ).catch((error) =>
    alphaConflict(planningFailure(error, agent.label.split(' · ')[0]!)),
  );
  // A manual draft saved while the agent was working wins this revision.
  await alphaChange(repo, id, 'extract', input, () => ({
    ...emptyAlpha(brief),
    briefOrigin: {
      sha: headSha,
      paths: files.map((file) => file.path),
      modelId: agent.modelId,
    },
    plannerModelId: agent.modelId,
    usage,
    calls: 1,
  }));
}
