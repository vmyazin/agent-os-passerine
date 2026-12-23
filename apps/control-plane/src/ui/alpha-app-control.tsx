'use client';

import { useEffect, useRef, useState } from 'react';
import { Button, ButtonLink } from './button';
import { ExternalLinkIcon, PlayIcon } from './icons';

type Target = { projectId: string; runId: string; sha: string };
type App = { url: string; expiresAt: number };

async function requestApp(
  target: Target,
  action: 'start' | 'stop' | 'status',
): Promise<App | null> {
  const response = await fetch('/api/alpha/app', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...target, action }),
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(result.error?.message ?? 'Could not reach the app server.');
  return result.app;
}

export function AlphaAppControl({ projectId, runId, sha }: Target) {
  const [app, setApp] = useState<App | null>(null);
  const [pending, setPending] = useState<'start' | 'stop' | null>(null);
  const [error, setError] = useState('');
  const generation = useRef(0);
  useEffect(() => {
    if (pending) return;
    const refresh = () => {
      const id = ++generation.current;
      void requestApp({ projectId, runId, sha }, 'status')
        .then((value) => {
          if (id === generation.current) setApp(value);
        })
        .catch(() => {
          /* The explicit action reports connection errors. */
        });
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      generation.current++;
      window.removeEventListener('focus', refresh);
    };
  }, [projectId, runId, sha, pending]);
  useEffect(() => {
    if (!app) return;
    const timer = setTimeout(
      () => setApp(null),
      Math.max(0, app.expiresAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [app]);

  async function change(action: 'start' | 'stop') {
    if (pending) return;
    generation.current++;
    setPending(action);
    setError('');
    // Reserve the tab during the user gesture. Browsers that block popups
    // can still follow the Open app link once the listener is ready.
    const tab =
      action === 'start' ? window.open('about:blank', '_blank') : null;
    if (tab) tab.opener = null;
    try {
      const next = await requestApp({ projectId, runId, sha }, action);
      setApp(next);
      if (next && tab) tab.location.replace(next.url);
    } catch (e) {
      tab?.close();
      setError(
        e instanceof Error ? e.message : 'Could not update the local app.',
      );
    } finally {
      setPending(null);
    }
  }
  return (
    <div className="alpha-app-control">
      <div className="project-actions">
        {app ? (
          <>
            <ButtonLink
              icon={ExternalLinkIcon}
              href={app.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open app"
            >
              Open app
            </ButtonLink>
            <span role="status">Running on port {new URL(app.url).port}</span>
            <Button
              variant="secondary"
              disabled={!!pending}
              onClick={() => void change('stop')}
            >
              {pending ? 'Stopping…' : 'Stop app'}
            </Button>
          </>
        ) : (
          <Button
            icon={PlayIcon}
            disabled={!!pending}
            onClick={() => void change('start')}
          >
            {pending ? 'Starting…' : 'Run app'}
          </Button>
        )}
      </div>
      <small>
        {app
          ? 'Local server stops after 30 minutes. Close the app tab to end your session.'
          : 'Open this revision in a new tab on a private local port. Use sample data only.'}
      </small>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
