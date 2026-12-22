import { describe, expect, it } from 'vitest';
import { canonicalConfigJson, loadAgentOsConfig } from '@agentos/core';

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
      workflowMicrodollars: 100000,
      dailyMicrodollars: 200000,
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
    expect(
      Object.values(config.models)[0]?.outputMicrodollarsPerMillionTokens,
    ).toBe(15000000);
    expect(() =>
      buildLocalSetupConfig({ ...options, modelId: 'unknown' }),
    ).toThrow();
  });
});
