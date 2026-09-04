import { describe, expect, it } from 'vitest';

import {
  MODEL_PROVIDERS,
  SELECTABLE_MODELS,
  findModelProvider,
  findSelectableModel,
} from './model-catalog.js';

describe('model catalog', () => {
  it('gives every provider but Kimi an explicit endpoint', () => {
    // The HTTP transport's own default is Moonshot's endpoint, so a provider
    // that declares none inherits it: DeepSeek model names would be sent to
    // Kimi's API, with a key that is not for it. Kimi is the one provider for
    // which that default is the right answer.
    for (const provider of MODEL_PROVIDERS) {
      if (provider.id === 'kimi') {
        expect(provider.defaultBaseUrl).toBeUndefined();
        continue;
      }
      expect(
        provider.defaultBaseUrl,
        `${provider.id} must name its own endpoint`,
      ).toMatch(/^https:\/\//);
    }
    expect(findModelProvider('deepseek')?.defaultBaseUrl).toBe(
      'https://api.deepseek.com/anthropic',
    );
  });

  it('credentials every provider under a distinct pair of variables', () => {
    const keys = MODEL_PROVIDERS.map((provider) => provider.apiKeyEnv);
    const urls = MODEL_PROVIDERS.map((provider) => provider.baseUrlEnv);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(urls).size).toBe(urls.length);
    expect(findModelProvider('deepseek')).toMatchObject({
      apiKeyEnv: 'DEEPSEEK_API_KEY',
      baseUrlEnv: 'DEEPSEEK_BASE_URL',
    });
  });

  it('keeps every selectable model addressable and priced', () => {
    for (const model of SELECTABLE_MODELS) {
      expect(
        findModelProvider(model.providerId),
        `${model.id} names an uncatalogued provider`,
      ).toBeDefined();
      // The id is what gets stored against a run, so it is namespaced by the
      // provider and outlives the model name it points at -- Haiku's id drops
      // the dated suffix on purpose, so this checks the prefix, not equality.
      expect(model.id.startsWith(`${model.providerId}/`)).toBe(true);
      expect(findSelectableModel(model.id)).toBe(model);
      for (const price of [
        model.inputMicrodollarsPerMillionTokens,
        model.outputMicrodollarsPerMillionTokens,
        model.runtimeMicrodollarsPerMinute,
      ]) {
        expect(Number.isSafeInteger(price)).toBe(true);
        expect(price).toBeGreaterThanOrEqual(0);
      }
      expect(model.outputMicrodollarsPerMillionTokens).toBeGreaterThan(0);
    }
    expect(new Set(SELECTABLE_MODELS.map((model) => model.id)).size).toBe(
      SELECTABLE_MODELS.length,
    );
  });

  it('prices DeepSeek at its peak rate, not its off-peak one', () => {
    // DeepSeek halves these outside peak hours. Budgets are ceilings, so the
    // catalog carries the rate that is always true rather than the one that
    // is true at night.
    expect(findSelectableModel('deepseek/deepseek-v4-pro')).toMatchObject({
      model: 'deepseek-v4-pro',
      inputMicrodollarsPerMillionTokens: 1_320_000,
      outputMicrodollarsPerMillionTokens: 3_960_000,
    });
    expect(findSelectableModel('deepseek/deepseek-v4-flash')).toMatchObject({
      model: 'deepseek-v4-flash',
      inputMicrodollarsPerMillionTokens: 440_000,
      outputMicrodollarsPerMillionTokens: 1_320_000,
    });
  });
});
