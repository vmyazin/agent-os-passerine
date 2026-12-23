'use client';

import { useEffect, useRef, useState } from 'react';
import { Button, ButtonLink } from './button';
import { ExternalLinkIcon, PlayIcon } from './icons';

type Target = { feature?: true; projectId: string; runId: string; sha: string };
type Summary = { message: string; changes: string[] };
type App = { url: string; expiresAt: number };

async function requestApp(
  target: Target,
  action: 'start' | 'stop' | 'status',
): Promise<{ app: App | null; summary?: Summary }> {
  const response = await fetch('/api/alpha/app', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...target, action }),
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(result.error?.message ?? 'Could not reach the app server.');
  return result;
}

export function AlphaAppControl({
  projectId,
  runId,
  sha,
  inline = false,
  feature,
}: Target & { inline?: boolean }) {
  const [summary, setSummary] = useState<Summary>();
  const [app, setApp] = useState<App | null | undefined>(
    feature ? undefined : null,
  );
  const [pending, setPending] = useState<'start' | 'stop' | null>(null);
  const [error, setError] = useState('');
  const control = useRef<HTMLDivElement>(null);
  const generation = useRef(0);
  useEffect(() => {
    if (pending) return;
    const refresh = () => {
      const id = ++generation.current;
      void requestApp(
        { projectId, runId, sha, ...(feature ? { feature } : {}) },
        'status',
      )
        .then((value) => {
          if (id === generation.current) setApp(value.app);
        })
        .catch(() => {
          // Keep the explicit action available if the status request fails.
          if (id === generation.current) setApp((current) => current ?? null);
        });
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      generation.current++;
      window.removeEventListener('focus', refresh);
    };
  }, [projectId, runId, sha, pending, feature]);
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
      action === 'start' && !inline
        ? window.open('about:blank', '_blank')
        : null;
    if (tab) tab.opener = null;
    try {
      const { app: next, summary: details } = await requestApp(
        { projectId, runId, sha, ...(feature ? { feature } : {}) },
        action,
      );
      setSummary(details);
      setApp(next);
      if (next && inline)
        requestAnimationFrame(() =>
          control.current?.scrollIntoView({ block: 'start' }),
        );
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
  if (app === undefined) return <small role="status">Checking preview…</small>;
  if (summary)
    return (
      <div className="alpha-details" role="status">
        <strong>File changes</strong>
        <p>{summary.message}</p>
        <ul>
          {summary.changes.map((change, index) => (
            <li key={index}>{change}</li>
          ))}
        </ul>
        {summary.changes.length === 100 && (
          <small>Showing the first 100 changes.</small>
        )}
        <Button variant="secondary" onClick={() => setSummary(undefined)}>
          Close changes
        </Button>
      </div>
    );
  return (
    <div className="alpha-app-control" ref={control}>
      <div className="project-actions">
        {app ? (
          <>
            <ButtonLink
              variant={inline ? 'secondary' : 'primary'}
              icon={ExternalLinkIcon}
              href={app.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={feature ? 'Open preview' : 'Open app'}
            >
              {feature ? 'Open preview' : 'Open app'}
            </ButtonLink>
            <span role="status">Running on port {new URL(app.url).port}</span>
            <Button
              variant="secondary"
              disabled={!!pending}
              onClick={() => void change('stop')}
            >
              {pending ? 'Stopping…' : feature ? 'Stop preview' : 'Stop app'}
            </Button>
          </>
        ) : (
          <Button
            icon={PlayIcon}
            disabled={!!pending}
            onClick={() => void change('start')}
          >
            {pending ? 'Starting…' : feature ? 'Preview feature' : 'Run app'}
          </Button>
        )}
      </div>
      {inline && app && (
        <iframe
          title={feature ? 'Feature preview' : 'Local app'}
          src={app.url}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
        />
      )}
      <small>
        {app
          ? 'The private local server stops after 30 minutes. Use sample data only.'
          : inline
            ? 'Try this revision here on a private local port. Use sample data only.'
            : 'Open this revision in a new tab on a private local port. Use sample data only.'}
      </small>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
