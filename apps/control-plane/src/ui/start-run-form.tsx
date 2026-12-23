// src/ui/start-run-form.tsx
'use client';

import type { FeatureRevision } from '../application/feature-history';
import { type ReactNode, useState } from 'react';

import { Button, ButtonLink } from './button';

/**
 * Starting work from the project that will own it.
 *
 * The form sends the feature title and description. It
 * does not send provenance: the server fills that from the applied
 * revision, because the alternative is asking an operator to copy five
 * digests and a SHA out of another page.
 */
export function StartRunForm({
  projectId,
  configured,
  workflowBudgetMicrodollars,
  dailyBudgetMicrodollars,
  drift,
  baseRunId,
  revisions,
  label = 'Add a feature',
  alternative,
}: {
  readonly projectId: string;
  readonly configured: boolean;
  readonly workflowBudgetMicrodollars?: number;
  readonly dailyBudgetMicrodollars?: number;
  readonly drift?: { readonly appliedSha: string; readonly headSha: string };
  readonly baseRunId?: string;
  readonly revisions?: readonly FeatureRevision[];
  readonly label?: string;
  readonly alternative?: ReactNode;
}) {
  const [selected, setSelected] = useState<string>();
  const base = selected ?? baseRunId;
  const revision = revisions?.find((r) => r.id === base);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);

  if (!configured)
    return (
      <div className="project-actions">
        <ButtonLink href={`/setup?projectId=${encodeURIComponent(projectId)}`}>
          Configure local execution
        </ButtonLink>
        {alternative}
      </div>
    );

  const submit = async () => {
    if (pending) return;
    setPending(true);
    setMessage('Starting…');
    try {
      const response = await fetch(`/api/projects/${projectId}/runs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          pipeline: 'feature',
          ...(base ? { baseRunId: base } : {}),
        }),
      });
      if (response.ok) {
        const run = (await response.json()) as { id?: string };
        // Straight to the run: what the operator wants next is to watch it.
        if (typeof run.id === 'string') location.href = `/runs/${run.id}`;
        else location.reload();
        return;
      }
      // Prefer the server's sentence: these refusals are specific (a stale
      // chain, an unconfigured project, a command outside the allowlist) and
      // "try again" would be wrong for every one of them.
      const body = (await response.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      setMessage(
        typeof body.error?.message === 'string'
          ? `Could not start: ${body.error.message}.`
          : 'Could not start this run.',
      );
    } finally {
      setPending(false);
    }
  };

  const money = (value: number | undefined) =>
    value === undefined ? undefined : `$${(value / 1_000_000).toFixed(2)}`;
  const workflowCap = money(workflowBudgetMicrodollars);
  const dailyCap = money(dailyBudgetMicrodollars);
  const ready =
    !revision?.blocker && title.trim() !== '' && description.trim() !== '';

  if (!open)
    return (
      <div className="project-actions">
        <Button onClick={() => setOpen(true)}>{label}</Button>
        {alternative}
      </div>
    );

  return (
    <div className="start-run-form">
      {!!revisions?.length && (
        <label>
          Start from
          <select
            value={base ?? ''}
            disabled={pending}
            onChange={(event) => setSelected(event.target.value)}
          >
            {revisions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title} · {r.sha.slice(0, 10)}
                {r.id === baseRunId ? ' · Latest working revision' : ''}
              </option>
            ))}
            <option value="">
              Configured branch · excludes unmerged changes
            </option>
          </select>
          {revision && (
            <small>
              {base === baseRunId
                ? 'Latest working revision'
                : 'Selected revision'}{' '}
              · {revision.sha.slice(0, 10)}
            </small>
          )}
        </label>
      )}
      {revision?.blocker && (
        <p className="start-run-drift" role="status">
          {revision.blocker}{' '}
          <a href={'/runs/' + encodeURIComponent(revision.id)}>
            View delivery branch
          </a>
        </p>
      )}
      {base || drift === undefined ? null : (
        <p className="start-run-drift">
          This run will build on <code>{drift.appliedSha.slice(0, 12)}</code>,
          the commit your configuration was applied against. The branch is now
          at <code>{drift.headSha.slice(0, 12)}</code> —{' '}
          <a
            href={`/projects/${encodeURIComponent(projectId)}/settings?edit=1#advanced`}
          >
            re-apply configuration
          </a>{' '}
          to build on the newer code.
        </p>
      )}
      <label>
        Title
        <input
          maxLength={200}
          onChange={(event) => setTitle(event.target.value)}
          value={title}
        />
      </label>
      <label>
        What should it build?
        <textarea
          maxLength={10_000}
          onChange={(event) => setDescription(event.target.value)}
          rows={4}
          value={description}
        />
      </label>
      {workflowCap === undefined ? null : (
        <p className="start-run-cost">
          This run may spend up to {workflowCap}
          {dailyCap === undefined
            ? ''
            : `, against ${dailyCap} for this project per day`}
          .
        </p>
      )}
      <div className="button-row">
        <Button disabled={pending || !ready} onClick={() => void submit()}>
          {pending ? 'Starting…' : 'Start run'}
        </Button>
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() => setOpen(false)}
        >
          Cancel
        </Button>
      </div>
      <p aria-live="polite">{message}</p>
    </div>
  );
}
