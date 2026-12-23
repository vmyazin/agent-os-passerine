'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { AlphaProgressState } from './alpha-progress-model';

const channel = 'passerine-alpha-change';
// Only signal invalidation. The authenticated page supplies all project data.
export function notifyAlphaChange() {
  if (typeof BroadcastChannel === 'undefined') return;
  const updates = new BroadcastChannel(channel);
  updates.postMessage('refresh');
  updates.close();
}

export function useProgressRefresh(active: boolean, home = false) {
  const router = useRouter();
  useEffect(() => {
    if (!home && !active) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') router.refresh();
    };
    const interval = window.setInterval(refresh, active ? 4000 : 30000);
    const events =
      home && typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel(channel)
        : null;
    // The first render may race a submission in another tab before the
    // channel is listening. Reconcile once after hydration, then use signals.
    let timer = home ? window.setTimeout(refresh, 1800) : undefined;
    let followUp: number | undefined;
    if (events)
      events.onmessage = () => {
        window.clearTimeout(timer);
        window.clearTimeout(followUp);
        timer = window.setTimeout(refresh, 450);
        // Reading a large repository can outlast the first refresh.
        if (!active) followUp = window.setTimeout(refresh, 3500);
      };
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(timer);
      window.clearTimeout(followUp);
      events?.close();
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [router, active, home]);
}

function Elapsed({ since }: { since: string }) {
  const [seconds, setSeconds] = useState<number | null>(null);
  useEffect(() => {
    const tick = () =>
      setSeconds(
        Math.max(0, Math.floor((Date.now() - Date.parse(since)) / 1000)),
      );
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [since]);
  if (seconds === null) return null;
  return (
    <span className="alpha-elapsed" role="timer">
      {Math.floor(seconds / 60)}m {String(seconds % 60).padStart(2, '0')}s
      elapsed
    </span>
  );
}

const stages = ['Describe', 'Discuss', 'Review', 'Build', 'Test', 'Accept'];
export function AlphaProgress({
  progress,
  project,
  stagesOnly = false,
}: {
  stagesOnly?: boolean;
  progress: AlphaProgressState;
  project?: { id: string; name: string };
}) {
  const { active, attention, stage, title, detail, since, runId } = progress;
  const steps = stage > 0 && <AlphaStages step={stage + 1} />;
  if (stagesOnly)
    return (
      <div className="alpha-progress alpha-question-progress">{steps}</div>
    );
  return (
    <div
      className="alpha-progress"
      data-state={active ? 'active' : attention ? 'attention' : 'idle'}
    >
      {project && (
        <a
          className="alpha-project"
          href={'/projects/' + encodeURIComponent(project.id) + '#alpha'}
        >
          {project.name} <span aria-hidden="true">↗</span>
        </a>
      )}
      <div className="alpha-progress-head">
        <div role="status" aria-atomic="true">
          <strong>
            {active && <span className="status-spinner" aria-hidden="true" />}
            {title}
          </strong>
          {progress.milestone && (
            <p>
              Milestone · {progress.milestone} · 0 of {progress.journeys}{' '}
              journeys verified until final checks
            </p>
          )}
          <p>{detail}</p>
        </div>
        {active && <Elapsed since={since} />}
      </div>
      {steps}
      {((stage > 0 && active) || runId) && (
        <div className="alpha-next">
          {active && <span>No input needed</span>}
          {runId && (
            <a href={'/runs/' + encodeURIComponent(runId)}>View run activity</a>
          )}
        </div>
      )}
    </div>
  );
}

export function AlphaStages({ step: stage }: { step: number }) {
  return (
    <ol className="alpha-stages" aria-label="Delivery stages">
      {stages.map((name, i) => (
        <li
          key={name}
          data-complete={i < stage}
          aria-current={i === stage ? 'step' : undefined}
        >
          {name}
        </li>
      ))}
    </ol>
  );
}
