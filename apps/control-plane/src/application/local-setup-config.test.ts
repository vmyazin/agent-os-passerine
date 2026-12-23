import { describe, expect, it } from 'vitest';
import { canonicalConfigJson, loadAgentOsConfig } from '@agentos/core';

import { localSetupRequest } from './local-setup';
import { buildLocalSetupConfig } from './local-setup-config';

const options = {
  name: 'demo: instructions',
  localPath: '/tmp/demo: folder',
  defaultBranch: 'trunk',
  modelId: 'codex/chatgpt',
  command: 'node --test',
  workflowMicrodollars: 100000,
  dailyMicrodollars: 200000,
};

describe('local project defaults', () => {
  it('binds the exact workspace, chosen test evidence, model and spend limits in a canonical configuration', () => {
    const config = buildLocalSetupConfig(options);
    expect(loadAgentOsConfig(canonicalConfigJson(config))).toEqual(config);
    expect(config.project).toEqual({
      name: options.name,
      localPath: options.localPath,
      defaultBranch: 'trunk',
    });
    expect(config.verification?.trustedTestCommands).toEqual(['node --test']);
    expect(config.budgets).toMatchObject({
      workflowMicrodollars: 0,
      dailyMicrodollars: 0,
      subscription: {
        tasksPerDay: 10,
        attemptsPerTask: 2,
        minutesPerAttempt: 15,
      },
    });
    expect(config.agents.implementer?.prompt).toContain(
      '"command":"node --test"',
    );
    expect(config.agents.implementer?.prompt).not.toContain('pnpm test');
    for (const agent of Object.values(config.agents))
      expect(config.models[agent.model]).toMatchObject({
        provider: 'codex',
        model: 'codex-default',
        inputMicrodollarsPerMillionTokens: 0,
      });
  });
  it('selects the process runtime, approved specification and a sealed verifier without optional paid roles', () => {
    const config = buildLocalSetupConfig(options);
    expect(config.runtime.provider).toBe('process');
    expect(config.pipelines.feature?.steps.map((step) => step.id)).toEqual([
      'specification',
      'implementation',
      'verification',
    ]);
    expect(config.agents.implementer?.prompt).not.toContain(
      'planning-plan.json',
    );
    for (const step of config.pipelines.feature!.steps) {
      const agent = config.agents[step.agent]!;
      expect(config.environments[agent.environment!]!.mcps).toEqual(
        step.id === 'verification' ? [] : ['artifacts'],
      );
    }
  });
  it('uses catalog rates and refuses unknown models', () => {
    const config = buildLocalSetupConfig({
      ...options,
      modelId: 'anthropic/claude-sonnet-4-6',
    });
    expect(config.budgets).toMatchObject({
      workflowMicrodollars: options.workflowMicrodollars,
      dailyMicrodollars: options.dailyMicrodollars,
      minutesPerAttempt: 60,
    });
    expect(config.budgets.subscription).toBeUndefined();
    expect(
      Object.values(config.models)[0]?.outputMicrodollarsPerMillionTokens,
    ).toBe(15000000);
    expect(() =>
      buildLocalSetupConfig({ ...options, modelId: 'unknown' }),
    ).toThrow();
  });
});

const limits = { tasksPerDay: 3, attemptsPerTask: 2, minutesPerAttempt: 7 };
it.each(['codex/chatgpt', 'claude-code/subscription'])(
  'requires work limits instead of currency for %s',
  (modelId) => {
    const base = {
      action: 'configure',
      projectId: 'test',
      allowExecution: true,
      revision: 'a'.repeat(40),
      localPath: options.localPath,
      defaultBranch: 'main',
      command: 'node --test',
      modelId,
    };
    const configured = { ...base, subscription: limits };
    expect(localSetupRequest.safeParse(configured).success).toBe(true);
    expect(
      localSetupRequest.safeParse({ ...configured, workflowMicrodollars: 5 })
        .success,
    ).toBe(false);
    expect(
      localSetupRequest.safeParse({
        ...configured,
        subscription: { ...limits, attemptsPerTask: 0 },
      }).success,
    ).toBe(false);
    expect(
      localSetupRequest.safeParse({
        ...configured,
        modelId: 'kimi/kimi-k2.7-code',
      }).success,
    ).toBe(false);
    expect(
      buildLocalSetupConfig({ ...configured, name: 'demo' }).budgets,
    ).toMatchObject({
      subscription: limits,
      workflowMicrodollars: 0,
      dailyMicrodollars: 0,
    });
  },
);
