/**
 * The models a run can be pointed at, and the providers that serve them.
 *
 * Which model a run uses was previously reachable only by editing a project's
 * YAML and applying a new configuration revision. This catalog is the other
 * half of a global setting: the operator picks one entry, and every feature
 * role runs on it.
 *
 * Adding a provider is two edits -- an entry here, and a transport keyed by
 * the same provider id where the runtime builds them -- because everything
 * downstream routes on `provider` alone.
 */

/** A model endpoint, and the environment that credentials it. */
export interface ModelProvider {
  readonly id: string;
  readonly label: string;
  /** Absent or blank in the environment means "this provider is unavailable". */
  readonly apiKeyEnv: string;
  /** Overrides the endpoint; each provider's transport supplies a default. */
  readonly baseUrlEnv: string;
  /**
   * Where the provider answers, when its transport has no default of its own.
   * Every provider here speaks the Anthropic Messages API.
   */
  readonly defaultBaseUrl?: string;
}

export const MODEL_PROVIDERS: readonly ModelProvider[] = [
  {
    id: 'anthropic',
    label: 'Anthropic',
    apiKeyEnv: 'ANTHROPIC_API_KEY',
    baseUrlEnv: 'ANTHROPIC_BASE_URL',
    defaultBaseUrl: 'https://api.anthropic.com',
  },
  {
    id: 'kimi',
    label: 'Kimi',
    apiKeyEnv: 'KIMI_API_KEY',
    baseUrlEnv: 'KIMI_BASE_URL',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    apiKeyEnv: 'DEEPSEEK_API_KEY',
    baseUrlEnv: 'DEEPSEEK_BASE_URL',
    // Explicit, unlike Kimi's: the HTTP transport's own default is Moonshot's
    // endpoint, so a DeepSeek provider without a default here would quietly
    // send DeepSeek model names to another vendor.
    defaultBaseUrl: 'https://api.deepseek.com/anthropic',
  },
];

export function findModelProvider(id: string): ModelProvider | undefined {
  return MODEL_PROVIDERS.find((provider) => provider.id === id);
}

/**
 * One selectable model, carrying everything a run needs to bill it.
 *
 * The prices are the same per-million-token figures a project's YAML carries,
 * because a globally selected model is written into the run's model profile
 * and priced by the identical path.
 */
export interface SelectableModel {
  /** Stable across price changes and label edits: this is what is stored. */
  readonly id: string;
  readonly providerId: string;
  readonly label: string;
  /** The model identifier sent to the provider. */
  readonly model: string;
  readonly inputMicrodollarsPerMillionTokens: number;
  readonly outputMicrodollarsPerMillionTokens: number;
  readonly runtimeMicrodollarsPerMinute: number;
}

export const SELECTABLE_MODELS: readonly SelectableModel[] = [
  {
    id: 'anthropic/claude-sonnet-4-6',
    providerId: 'anthropic',
    label: 'Claude Sonnet 4.6',
    model: 'claude-sonnet-4-6',
    inputMicrodollarsPerMillionTokens: 3_000_000,
    outputMicrodollarsPerMillionTokens: 15_000_000,
    runtimeMicrodollarsPerMinute: 0,
  },
  {
    id: 'anthropic/claude-haiku-4-5',
    providerId: 'anthropic',
    label: 'Claude Haiku 4.5',
    model: 'claude-haiku-4-5-20251001',
    inputMicrodollarsPerMillionTokens: 1_000_000,
    outputMicrodollarsPerMillionTokens: 5_000_000,
    runtimeMicrodollarsPerMinute: 0,
  },
  {
    id: 'kimi/kimi-k2.7-code',
    providerId: 'kimi',
    label: 'Kimi K2.7 Code',
    model: 'kimi-k2.7-code',
    inputMicrodollarsPerMillionTokens: 600_000,
    outputMicrodollarsPerMillionTokens: 2_500_000,
    runtimeMicrodollarsPerMinute: 0,
  },
  // DeepSeek publishes a peak and an off-peak rate, the off-peak being half.
  // These are the peak ones: a budget that assumed the discount would let a
  // run cost twice what it was allowed to, and the ceiling is the number that
  // has to be true.
  {
    id: 'deepseek/deepseek-v4-pro',
    providerId: 'deepseek',
    label: 'DeepSeek V4 Pro',
    model: 'deepseek-v4-pro',
    inputMicrodollarsPerMillionTokens: 1_320_000,
    outputMicrodollarsPerMillionTokens: 3_960_000,
    runtimeMicrodollarsPerMinute: 0,
  },
  {
    id: 'deepseek/deepseek-v4-flash',
    providerId: 'deepseek',
    label: 'DeepSeek V4 Flash',
    model: 'deepseek-v4-flash',
    inputMicrodollarsPerMillionTokens: 440_000,
    outputMicrodollarsPerMillionTokens: 1_320_000,
    runtimeMicrodollarsPerMinute: 0,
  },
];

// A local worker uses the signed-in plan. It has no API key form or
// metered token prices. The CLI selects the account's default model.
export const CODEX_SUBSCRIPTION: SelectableModel = {
  id: 'codex/chatgpt',
  label: 'Codex · ChatGPT subscription',
  providerId: 'codex',
  model: 'codex-default',
  inputMicrodollarsPerMillionTokens: 0,
  outputMicrodollarsPerMillionTokens: 0,
  runtimeMicrodollarsPerMinute: 0,
};

export const CLAUDE_SUBSCRIPTION: SelectableModel = {
  id: 'claude-code/subscription',
  label: 'Claude Code · Claude subscription',
  providerId: 'claude-code',
  model: 'claude-default',
  inputMicrodollarsPerMillionTokens: 0,
  outputMicrodollarsPerMillionTokens: 0,
  runtimeMicrodollarsPerMinute: 0,
};

export const SUBSCRIPTION_MODELS = [
  CODEX_SUBSCRIPTION,
  CLAUDE_SUBSCRIPTION,
] as const;

export function isSubscriptionModel(id: string | undefined): boolean {
  return SUBSCRIPTION_MODELS.some((model) => model.id === id);
}

export function findSelectableModel(id: string): SelectableModel | undefined {
  return [...SUBSCRIPTION_MODELS, ...SELECTABLE_MODELS].find(
    (entry) => entry.id === id,
  );
}
