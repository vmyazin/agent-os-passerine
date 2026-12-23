import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { execute, type CodexStatus } from './client.js';

// Usage credits are an account setting. The CLI does not expose a per-call
// override. Require the local owner to confirm these are off before enabling it.
export function claudeSubscriptionBin(
  env: Readonly<Record<string, string | undefined>>,
) {
  return env.AGENTOS_CLAUDE_USAGE_CREDITS_DISABLED === 'true'
    ? env.AGENTOS_CLAUDE_BIN?.trim()
    : undefined;
}

const account = z.object({
  loggedIn: z.literal(true),
  authMethod: z.literal('claude.ai'),
  apiProvider: z.literal('firstParty'),
  subscriptionType: z.enum(['pro', 'max', 'ultra']),
  apiKeySource: z.null().optional(),
});

const isolated = ['--safe-mode', '--setting-sources', ''];

export async function claudeStatus(
  bin: string,
  signal?: AbortSignal,
): Promise<CodexStatus> {
  if (!isAbsolute(bin)) return 'missing';
  try {
    const status = await execute(
      bin,
      // Claude only accepts global isolation flags before the subcommand.
      [...isolated, 'auth', 'status'],
      tmpdir(),
      5000,
      signal,
      undefined,
      'Claude Code',
    );
    return account.safeParse(JSON.parse(status)).success
      ? 'ready'
      : 'login_required';
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof Error && error.message === 'Claude Code CLI missing')
      return 'missing';
    return error instanceof Error && error.message.includes('sign-in')
      ? 'login_required'
      : 'unavailable';
  }
}

const envelope = z.object({
  type: z.literal('result'),
  subtype: z.literal('success'),
  is_error: z.literal(false),
  result: z.string().max(1024 * 1024),
  usage: z.object({
    input_tokens: z.int().nonnegative(),
    output_tokens: z.int().nonnegative(),
  }),
});

export async function invokeClaude(
  bin: string,
  request: {
    prompt: string;
    signal: AbortSignal;
    timeoutMs: number;
  },
) {
  const status = await claudeStatus(bin, request.signal);
  if (status !== 'ready')
    throw new Error(
      status === 'login_required'
        ? 'Claude Code requires a personal Claude subscription sign-in on the worker.'
        : 'Claude Code unavailable. Check AGENTOS_CLAUDE_BIN and sign-in on the worker.',
    );
  const scratch = await mkdtemp(join(tmpdir(), 'passerine-claude-'));
  try {
    const output = await execute(
      bin,
      [
        '--print',
        ...isolated,
        '--restricted',
        '--tools',
        '',
        '--strict-mcp-config',
        '--disallowedTools',
        'mcp__*',
        '--disable-slash-commands',
        '--permission-mode',
        'dontAsk',
        '--no-session-persistence',
        '--max-turns',
        '1',
        '--output-format',
        'json',
      ],
      scratch,
      request.timeoutMs,
      request.signal,
      request.prompt,
      'Claude Code',
    );
    try {
      const { result, usage } = envelope.parse(JSON.parse(output));
      return {
        data: JSON.parse(result) as unknown,
        usage: {
          inputTokens: usage.input_tokens,
          outputTokens: usage.output_tokens,
        },
      };
    } catch {
      throw new Error(
        'Claude Code returned an invalid role response. Check CLI compatibility.',
      );
    }
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
