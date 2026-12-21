import { AsyncLocalStorage } from 'node:async_hooks';

interface LocalExecution {
  readonly signal: AbortSignal;
  park<T>(wait: () => Promise<T>): Promise<T>;
}

// The shared workflow invokes its approval waiter deep inside the handler.
// Keep scheduling state local to this invocation and out of durable payloads.
const current = new AsyncLocalStorage<LocalExecution>();

export function waitForLocalApproval<T>(
  wait: (signal?: AbortSignal) => Promise<T>,
): Promise<T> {
  const execution = current.getStore();
  if (!execution) return wait();
  return execution.park(() => wait(execution.signal));
}

interface Request {
  readonly projectId: string;
  readonly resuming: boolean;
  grant(): void;
}

export function createProjectScheduler(limit: number) {
  if (!Number.isSafeInteger(limit) || limit < 1)
    throw new Error('local concurrency must be a positive integer');

  const reserved = new Set<string>();
  const queue = new Set<Request>();
  let active = 0;

  // Oldest eligible request wins. Only the owner of a reserved project
  // can resume it, so another task cannot overtake an outstanding decision.
  function drain() {
    for (const request of queue) {
      if (active >= limit) break;
      if (!request.resuming && reserved.has(request.projectId)) continue;
      queue.delete(request);
      reserved.add(request.projectId);
      active++;
      request.grant();
    }
  }

  function acquire(projectId: string, signal: AbortSignal, resuming: boolean) {
    return new Promise<void>((resolve, reject) => {
      const request = {
        projectId,
        resuming,
        grant() {
          signal.removeEventListener('abort', cancel);
          resolve();
        },
      };
      function cancel() {
        queue.delete(request);
        reject(
          new Error(
            resuming
              ? 'local-direct execution cancelled during approval'
              : 'local-direct execution cancelled before it started',
          ),
        );
      }
      if (signal.aborted) return cancel();
      signal.addEventListener('abort', cancel, { once: true });
      queue.add(request);
      drain();
    });
  }

  return async function schedule(
    projectId: string,
    signal: AbortSignal,
    run: () => Promise<void>,
  ) {
    await acquire(projectId, signal, false);
    let hasSlot = true;
    const execution: LocalExecution = {
      signal,
      async park(wait) {
        if (!hasSlot) throw new Error('local execution already waiting');
        hasSlot = false;
        active--;
        drain();
        try {
          return await wait();
        } finally {
          // Even an errored wait must regain capacity before a retry.
          await acquire(projectId, signal, true);
          hasSlot = true;
          signal.throwIfAborted();
        }
      },
    };
    try {
      await current.run(execution, run);
    } finally {
      if (hasSlot) active--;
      reserved.delete(projectId);
      drain();
    }
  };
}
