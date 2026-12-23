import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { claudeStatus, claudeSubscriptionBin } from '@agentos/adapters';

type Environment = Readonly<Record<string, string | undefined>>;

// The launcher opts in on a single-owner development server. A request Host
// header cannot turn on client discovery or authorize billing confirmation.
export function localSubscriptionsEnabled(env: Environment): boolean {
  return (
    env.NODE_ENV === 'development' &&
    env.AGENTOS_LOCAL_SUBSCRIPTIONS === '1' &&
    /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\/?$/.test(
      env.AGENTOS_PUBLIC_URL ?? '',
    )
  );
}

function client(env: Environment, name: 'claude' | 'codex') {
  const configured =
    env[name === 'codex' ? 'AGENTOS_CODEX_BIN' : 'AGENTOS_CLAUDE_BIN']?.trim();
  if (configured) return configured;
  // npm prepends project-controlled node_modules/.bin to PATH. Never search it.
  const dirs = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'];
  if (env.HOME && isAbsolute(env.HOME))
    dirs.unshift(join(env.HOME, '.local/bin'));
  for (const dir of dirs) {
    try {
      const path = realpathSync(join(dir, name));
      accessSync(path, constants.X_OK);
      if (statSync(path).isFile()) return path;
    } catch {
      // A missing installation or broken symlink is normal.
    }
  }
  return undefined;
}

// Next evaluates pages and routes in separate module graphs. Keep consent
// local to this server process and client. Never write secrets or .env files.
const confirmation = Symbol.for('agentos.localClaudeConfirmation');
const state = globalThis as typeof globalThis & { [confirmation]?: string };

export function subscriptionEnvironment(env: Environment): Environment {
  if (!localSubscriptionsEnabled(env)) return env;
  // Resolve on demand so installation and confirmation work even after the
  // service and the local dispatcher have already been constructed.
  return {
    ...env,
    get AGENTOS_CODEX_BIN() {
      return client(env, 'codex');
    },
    get AGENTOS_CLAUDE_BIN() {
      return client(env, 'claude');
    },
    get AGENTOS_CLAUDE_USAGE_CREDITS_DISABLED() {
      return (
        env.AGENTOS_CLAUDE_USAGE_CREDITS_DISABLED ||
        (state[confirmation] && state[confirmation] === client(env, 'claude')
          ? 'true'
          : undefined)
      );
    },
  };
}

export async function claudeConnectionStatus(env: Environment) {
  const bin = env.AGENTOS_CLAUDE_BIN?.trim();
  if (!bin) return 'missing';
  if (claudeSubscriptionBin(env)) return claudeStatus(bin);
  // A local status probe is read-only. The worker still requires consent.
  if (localSubscriptionsEnabled(env)) {
    const status = await claudeStatus(bin);
    if (status !== 'ready') return status;
  }
  return 'credit_check_required';
}

export async function confirmLocalClaudeCredits(env: Environment) {
  if (
    !localSubscriptionsEnabled(env) ||
    env.AGENTOS_CLAUDE_USAGE_CREDITS_DISABLED
  )
    return false;
  const bin = client(env, 'claude');
  if (!bin || (await claudeStatus(bin)) !== 'ready') return false;
  state[confirmation] = bin;
  return true;
}
