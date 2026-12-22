import {
  defaultSubscriptionLimits,
  isSubscriptionModel,
  type SubscriptionLimits,
  findSelectableModel,
  loadAgentOsConfig,
  parseAgentOsConfig,
  type AgentOsConfig,
} from '@agentos/core';

import { SETUP_CONFIG_TEMPLATE_LOCAL } from '../ui/setup-template-local';

export interface LocalSetupOptions {
  readonly name: string;
  readonly localPath: string;
  readonly defaultBranch: string;
  readonly modelId: string;
  readonly command: string;
  readonly workflowMicrodollars?: number | undefined;
  readonly dailyMicrodollars?: number | undefined;
  readonly minutesPerAttempt?: number | undefined;
  readonly subscription?: SubscriptionLimits | undefined;
}

/** Parse only the checked-in template. A repository path or branch is data,
 * never YAML, and the implementer must submit exactly the approved test key. */
export function buildLocalSetupConfig(
  options: LocalSetupOptions,
): AgentOsConfig {
  const model = findSelectableModel(options.modelId);
  if (model === undefined) throw new Error('Unknown agent');
  const template = loadAgentOsConfig(SETUP_CONFIG_TEMPLATE_LOCAL);
  const {
    name,
    localPath,
    defaultBranch,
    command,
    workflowMicrodollars,
    dailyMicrodollars,
  } = options;
  const subscription = isSubscriptionModel(options.modelId);
  if (
    !subscription &&
    (!workflowMicrodollars ||
      !dailyMicrodollars ||
      workflowMicrodollars > dailyMicrodollars ||
      options.subscription)
  )
    throw new Error('Invalid metered budgets');
  return parseAgentOsConfig({
    ...template,
    project: { name, localPath, defaultBranch },
    runtime: { provider: 'process', routing: {} },
    pipelines: {
      feature: {
        steps: template.pipelines.feature!.steps.filter(
          (step) => step.id !== 'planning' && step.id !== 'review',
        ),
      },
    },
    models: {
      selected: {
        provider: model.providerId,
        model: model.model,
        inputMicrodollarsPerMillionTokens:
          model.inputMicrodollarsPerMillionTokens,
        outputMicrodollarsPerMillionTokens:
          model.outputMicrodollarsPerMillionTokens,
        runtimeMicrodollarsPerMinute: model.runtimeMicrodollarsPerMinute,
      },
    },
    agents: Object.fromEntries(
      Object.entries(template.agents).map(([name, agent]) => [
        name,
        {
          ...agent,
          model: 'selected',
          prompt: agent.prompt
            ?.replaceAll('pnpm test', () => command)
            .replaceAll('/mnt/session/uploads/workspace/inputs/', 'inputs/')
            .replace(
              'the plan (and on fix rounds the prior change set and review)',
              'the approved specification and Definition of Done',
            )
            .replace(
              'planning-plan.json',
              'specification-specification.json and specification-dod.json',
            )
            .replace(
              'Implement the planned change',
              'Implement the approved change',
            ),
        },
      ]),
    ),
    budgets: {
      ...template.budgets,
      ...(subscription
        ? {
            workflowMicrodollars: 0,
            dailyMicrodollars: 0,
            subscription: options.subscription ?? defaultSubscriptionLimits,
          }
        : {
            workflowMicrodollars,
            dailyMicrodollars,
            minutesPerAttempt: options.minutesPerAttempt ?? 60,
          }),
    },
    verification: { trustedTestCommands: [command], registryHosts: [] },
  });
}
