import { isSubscriptionModel, type AgentOsConfig } from '@agentos/core';
import type { RunModelSettingsProjection } from './control-plane-service';
import { localExecutionReadiness } from './setup-readiness';
import { alphaConflict } from './alpha-plans';

export function planningProfile(config?: AgentOsConfig) {
  const selected = config?.models.selected;
  return {
    selected: selected && {
      provider: selected.provider,
      model: selected.model,
    },
    local: !!(
      config?.project.localPath &&
      config.runtime?.provider === 'process' &&
      config.verification?.trustedTestCommands?.length
    ),
  };
}

export type PlanningRequest = {
  modelId: string;
  billing: 'subscription' | 'metered';
  mode: 'brief' | 'project';
  memoryRevision: number;
};

// The page and the API resolve the same selection. A stale tab cannot
// silently switch providers, start paying, or grant access to more context.
export function planningOptions(
  models: RunModelSettingsProjection,
  profile: ReturnType<typeof planningProfile>,
  memoryRevision: number,
  env: Readonly<Record<string, string | undefined>> = process.env,
) {
  const projectAgent = models.options.find(
    (m) =>
      m.provider === profile.selected?.provider &&
      m.model === profile.selected.model,
  );
  const selected = models.selectedId ?? projectAgent?.id;
  const choose = !models.selectedId && !profile.selected;
  const readiness = localExecutionReadiness(env);
  const verifiedSetup =
    profile.local &&
    !!env.AGENTOS_LOCAL_WORKSPACES_ROOT?.trim() &&
    !readiness.preview &&
    !readiness.missingExecutorRequirements.length;
  const agents = models.options
    .filter((m) => (choose ? m.available : m.id === selected))
    .map((m) => {
      const subscription = isSubscriptionModel(m.id);
      const request: PlanningRequest = {
        modelId: m.id,
        billing: subscription ? 'subscription' : 'metered',
        mode: verifiedSetup && subscription && !choose ? 'project' : 'brief',
        memoryRevision,
      };
      return {
        request,
        name: m.label.split(' · ')[0]!,
        label: m.label,
        available: m.available,
      };
    });
  return { choose, agents, preview: readiness.preview };
}
export type PlanningOptions = ReturnType<typeof planningOptions>;

export function checkPlanningRequest(
  options: PlanningOptions,
  request?: PlanningRequest,
) {
  const agent = options.agents.find(({ request: r }) =>
    request
      ? r.modelId === request.modelId &&
        r.billing === request.billing &&
        r.mode === request.mode &&
        r.memoryRevision === request.memoryRevision
      : !options.choose && r.mode === 'project',
  );
  if (!agent?.available)
    alphaConflict(
      'The agent or project changed. Refresh and check your selection before continuing.',
    );
  return agent.request;
}
