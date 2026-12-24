// src/application/local-reconciliation-loop.ts
import { runConfiguredWorkflowReconciliation } from './workflow-reconciliation-runtime';

/**
 * Production reconciles the workflow outbox from the Vercel cron declared in
 * vercel.json. Nothing plays that role on localhost, so runs whose worker
 * vanished stayed 'running' or 'waiting' forever instead of failing at their
 * deadline, and their approvals stayed 'pending' long past expiry. Local
 * development then behaved unlike production in the one way that matters
 * most: it never told the truth about work that had stopped.
 */

// A sweep dispatches the next task and verifies the final delivery. Keep
// private socket builds moving without increasing traffic to a remote database.
function sweepInterval() {
  return process.env.PASSERINE_DEV_SOCKET ? 10_000 : 60_000;
}

/** Let the server finish starting before the first (uncached) sweep. */
const FIRST_SWEEP_DELAY_MS = 10_000;

export interface LocalReconciliationLoop {
  readonly stop: () => void;
}

/**
 * Schedules reconciliation sweeps. Never throws and never awaits a sweep:
 * this is called from `register()`, which blocks the server from serving
 * requests until it returns.
 */
export function startLocalReconciliationLoop({
  run = runConfiguredWorkflowReconciliation,
  label = 'workflow reconciliation',
  log = (message: string) => console.info(message),
  intervalMs = sweepInterval(),
  firstDelayMs = FIRST_SWEEP_DELAY_MS,
  setTimer = setInterval,
  clearTimer = clearInterval,
  setDelay = setTimeout,
  clearDelay = clearTimeout,
}: {
  readonly run?: () => Promise<unknown>;
  /** Names this sweep in the one-time failure message. */
  readonly label?: string;
  readonly log?: (message: string) => void;
  readonly intervalMs?: number;
  readonly firstDelayMs?: number;
  readonly setTimer?: typeof setInterval;
  readonly clearTimer?: typeof clearInterval;
  readonly setDelay?: typeof setTimeout;
  readonly clearDelay?: typeof clearTimeout;
} = {}): LocalReconciliationLoop {
  // A sweep walks every project and can outlast the interval on a busy
  // database. Overlapping sweeps would fight over the same cursor rows, so a
  // late one simply skips its turn.
  let sweeping = false;
  let reported = false;

  const sweep = async () => {
    if (sweeping) return;
    sweeping = true;
    try {
      await run();
    } catch (error) {
      // One-shot: an unconfigured or unreachable dispatch fails every single
      // sweep, and a message every minute would bury the dev server's output.
      if (!reported) {
        reported = true;
        log(
          `[agentos] local ${label} is not running: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    } finally {
      sweeping = false;
    }
  };

  const timers: {
    delay?: ReturnType<typeof setTimeout>;
    interval?: ReturnType<typeof setInterval>;
  } = {};
  timers.delay = setDelay(() => {
    void sweep();
    timers.interval = setTimer(() => void sweep(), intervalMs);
    timers.interval.unref?.();
  }, firstDelayMs);
  timers.delay.unref?.();

  return {
    stop: () => {
      if (timers.delay !== undefined) clearDelay(timers.delay);
      if (timers.interval !== undefined) clearTimer(timers.interval);
    },
  };
}
